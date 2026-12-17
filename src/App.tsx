import {
  AlertTriangle,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  FileCode2,
  FileDiff,
  FolderGit2,
  PanelRight,
  Paperclip,
  Server,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DiffModal } from "./components/DiffModal.tsx";
import { InspectorPanel } from "./components/InspectorPanel.tsx";
import { LocalModelsModal } from "./components/LocalModelsModal.tsx";
import { MarkdownRenderer } from "./components/MarkdownRenderer.tsx";
import { ModelPicker } from "./components/ModelPicker.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import {
  DEFAULT_ACTIVE_MODEL,
  INITIAL_LOCAL_PROVIDERS,
  INITIAL_THREADS,
} from "./data/initialData.ts";
import {
  detectDesktopHardwareFromServer,
  fetchServerRuntimeInfo,
  scanLocalRuntimes,
  streamLocalModelChat,
  streamReplayTurn,
} from "./services/localModelClient.ts";
import { DEFAULT_HARDWARE_PROFILE, detectBrowserHardware } from "./services/modelAdvisor.ts";
import type {
  ActiveModelSelection,
  HardwareProfile,
  KvCacheQuant,
  LocalProviderConfig,
  ThreadMessage,
  WorkspaceThread,
} from "./types.ts";

const STORAGE_THREADS_KEY = "t3code.threads.v1";
const STORAGE_PROVIDERS_KEY = "t3code.localProviders.v1";
const STORAGE_ACTIVE_MODEL_KEY = "t3code.activeModel.v1";
const STORAGE_HARDWARE_KEY = "t3code.hardwareProfile.v1";

function loadStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatDuration(ms: number): string {
  const sec = Math.max(1, Math.round(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}m ${rem}s`;
}

export function App() {
  const [threads, setThreads] = useState<WorkspaceThread[]>(() =>
    loadStoredJson(STORAGE_THREADS_KEY, INITIAL_THREADS),
  );
  const [activeThreadId, setActiveThreadId] = useState<string>(
    () => loadStoredJson(STORAGE_THREADS_KEY, INITIAL_THREADS)[0]?.id ?? INITIAL_THREADS[0].id,
  );
  const [providers, setProviders] = useState<LocalProviderConfig[]>(() =>
    loadStoredJson(STORAGE_PROVIDERS_KEY, INITIAL_LOCAL_PROVIDERS),
  );
  // API keys stay strictly in React memory — never written to localStorage
  const [apiKeysByProvider, setApiKeysByProvider] = useState<Record<string, string>>({});
  const [activeModel, setActiveModel] = useState<ActiveModelSelection>(() =>
    loadStoredJson(STORAGE_ACTIVE_MODEL_KEY, DEFAULT_ACTIVE_MODEL),
  );
  const [hardwareProfile, setHardwareProfile] = useState<HardwareProfile>(() => {
    const stored = loadStoredJson<HardwareProfile | null>(STORAGE_HARDWARE_KEY, null);
    if (stored) return stored;
    try {
      return detectBrowserHardware();
    } catch {
      return DEFAULT_HARDWARE_PROFILE;
    }
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "approval" | "local">("all");
  const [composerText, setComposerText] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<string[]>([]);
  const [showInspector, setShowInspector] = useState(true);
  const [localModalState, setLocalModalState] = useState<{
    open: boolean;
    tab: "endpoints" | "hardware";
  }>({ open: false, tab: "endpoints" });
  const [diffModalState, setDiffModalState] = useState<{ open: boolean; filePath?: string }>({
    open: false,
  });
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [desktopEmbedded, setDesktopEmbedded] = useState(false);
  const [isScanningLocal, setIsScanningLocal] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const providersRef = useRef(providers);
  providersRef.current = providers;
  const apiKeysRef = useRef(apiKeysByProvider);
  apiKeysRef.current = apiKeysByProvider;

  const handleScanLocalRuntimes = async (embeddedOverride?: boolean) => {
    const useDesktop = embeddedOverride ?? desktopEmbedded;
    setIsScanningLocal(true);
    try {
      const scanned = await scanLocalRuntimes(
        providersRef.current,
        apiKeysRef.current,
        useDesktop,
      );
      if (scanned.length === 0) return;

      const checkedAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setProviders((prev) =>
        prev.map((provider) => {
          const hit = scanned.find((r) => r.providerId === provider.id);
          if (!hit) return provider;
          if (hit.ok) {
            const existingCustom = provider.models.filter(
              (m) => !m.discovered && !hit.models.some((d) => d.id === m.id),
            );
            const merged = [...hit.models, ...existingCustom];
            return {
              ...provider,
              enabled: true,
              status: "connected",
              lastCheckedAt: checkedAt,
              lastLatencyMs: hit.latencyMs,
              lastError: undefined,
              models: merged.length > 0 ? merged : provider.models,
            };
          }
          return {
            ...provider,
            status: provider.status === "connected" ? "error" : "idle",
            lastCheckedAt: checkedAt,
            lastLatencyMs: hit.latencyMs,
          };
        }),
      );
    } finally {
      setIsScanningLocal(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const info = await fetchServerRuntimeInfo();
      if (cancelled || !info.desktopEmbedded) return;

      setDesktopEmbedded(true);

      // In Windows Desktop mode, route local providers through the embedded 127.0.0.1 proxy
      // so Ollama, LM Studio, and llama.cpp work out of the box with zero CORS configuration.
      setProviders((prev) =>
        prev.map((p) => {
          const isLocalPreset =
            p.id === "ollama-local" ||
            p.id === "lmstudio-local" ||
            p.id === "llamacpp-local" ||
            /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(p.baseUrl);
          if (!isLocalPreset) return p;
          return {
            ...p,
            connectionMode: "server-proxy",
          };
        }),
      );

      // Auto-detect native Windows GPU / VRAM / RAM if no custom profile is saved yet
      const storedHw = loadStoredJson<HardwareProfile | null>(STORAGE_HARDWARE_KEY, null);
      if (!storedHw || storedHw.detectedAutomatically) {
        const nativeHw = await detectDesktopHardwareFromServer();
        if (!cancelled && nativeHw.supported && nativeHw.profile) {
          setHardwareProfile(nativeHw.profile);
        }
      }

      if (!cancelled) {
        await handleScanLocalRuntimes(true);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_THREADS_KEY, JSON.stringify(threads));
    } catch {
      // Ignore quota errors
    }
  }, [threads]);

  useEffect(() => {
    try {
      const sanitized = providers.map((p) => ({
        ...p,
        status: p.status === "checking" ? "idle" : p.status,
      }));
      localStorage.setItem(STORAGE_PROVIDERS_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore quota errors
    }
  }, [providers]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ACTIVE_MODEL_KEY, JSON.stringify(activeModel));
    } catch {
      // Ignore quota errors
    }
  }, [activeModel]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HARDWARE_KEY, JSON.stringify(hardwareProfile));
    } catch {
      // Ignore quota errors
    }
  }, [hardwareProfile]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? threads[0],
    [threads, activeThreadId],
  );

  const activeProvider = useMemo(
    () =>
      activeModel.kind === "local"
        ? providers.find((p) => p.id === activeModel.providerId)
        : undefined,
    [activeModel, providers],
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeThread?.messages.length, isStreaming]);

  const updateThread = (threadId: string, updater: (t: WorkspaceThread) => WorkspaceThread) => {
    setThreads((prev) => prev.map((t) => (t.id === threadId ? updater(t) : t)));
  };

  const handleNewThread = () => {
    const id = `thread-${Date.now()}`;
    const newThread: WorkspaceThread = {
      id,
      projectCode: "HR",
      projectName: "harbor",
      projectAccent: "#38bdf8",
      title: "New local session",
      branch: `feat/session-${String(threads.length + 1).padStart(2, "0")}`,
      environmentName: activeModel.kind === "local" ? activeModel.providerName : "Replay Runtime",
      status: "active",
      updatedAtLabel: "now",
      providerBadge: activeModel.kind,
      messages: [],
      changedFiles: [],
      scripts: [{ id: `s-${Date.now()}`, name: "Typecheck", command: "npm run lint", status: "idle" }],
    };
    setThreads((prev) => [newThread, ...prev]);
    setActiveThreadId(id);
  };

  const handleStopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  };

  const runPrompt = async (promptText: string, overrideReplay = false) => {
    if (!activeThread || !promptText.trim() || isStreaming) return;

    const trimmed = promptText.trim();

    // Quick slash commands
    if (trimmed === "/local" || trimmed === "/models") {
      setLocalModalState({ open: true, tab: "endpoints" });
      setComposerText("");
      return;
    }
    if (trimmed === "/tune" || trimmed === "/specs") {
      setLocalModalState({ open: true, tab: "hardware" });
      setComposerText("");
      return;
    }
    if (trimmed === "/diff" && activeThread.changedFiles.length > 0) {
      setDiffModalState({ open: true });
      setComposerText("");
      return;
    }

    const threadId = activeThread.id;
    const timestamp = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const fullUserPrompt =
      attachedFiles.length > 0
        ? `${trimmed}\n\nAttached context: ${attachedFiles.map((f) => `\`${f}\``).join(", ")}`
        : trimmed;

    const userMsg: ThreadMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: fullUserPrompt,
      timestamp,
    };

    const assistantMsgId = `a-${Date.now() + 1}`;
    const useReplay = overrideReplay || activeModel.kind === "replay" || !activeProvider;

    const assistantPlaceholder: ThreadMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      thinkingText: "",
      timestamp,
      modelLabel: useReplay ? "Replay · showcase" : activeModel.modelLabel,
      providerKind: useReplay ? "replay" : "local",
      isStreaming: true,
    };

    const historyForModel = [
      ...(activeProvider?.systemPrompt
        ? [{ role: "system" as const, content: activeProvider.systemPrompt }]
        : []),
      ...activeThread.messages
        .filter((m) => !m.errorBanner)
        .map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content: fullUserPrompt },
    ];

    updateThread(threadId, (t) => ({
      ...t,
      title: t.messages.length === 0 ? trimmed.slice(0, 56) : t.title,
      updatedAtLabel: "now",
      providerBadge: useReplay ? "replay" : "local",
      messages: [...t.messages, userMsg, assistantPlaceholder],
    }));

    setComposerText("");
    setAttachedFiles([]);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    const patchAssistant = (updater: (m: ThreadMessage) => ThreadMessage) => {
      updateThread(threadId, (t) => ({
        ...t,
        messages: t.messages.map((m) => (m.id === assistantMsgId ? updater(m) : m)),
      }));
    };

    const callbacks = {
      onChunk: (delta: string) => {
        patchAssistant((m) => ({ ...m, content: m.content + delta }));
      },
      onThinkingChunk: (delta: string) => {
        patchAssistant((m) => ({ ...m, thinkingText: (m.thinkingText ?? "") + delta }));
      },
      onMetrics: ({ tokensPerSec }: { tokensPerSec: number; elapsedMs: number }) => {
        patchAssistant((m) => ({ ...m, tokensPerSec }));
      },
      onDone: (_finalText: string, _finalThinking: string, elapsedMs: number, tokensPerSec: number) => {
        patchAssistant((m) => ({
          ...m,
          isStreaming: false,
          workedFor: formatDuration(elapsedMs),
          tokensPerSec: tokensPerSec > 0 ? tokensPerSec : m.tokensPerSec,
        }));
        if (!useReplay && activeProvider) {
          setProviders((prev) =>
            prev.map((p) =>
              p.id === activeProvider.id ? { ...p, status: "connected", lastError: undefined } : p,
            ),
          );
        }
        setIsStreaming(false);
        abortRef.current = null;
      },
      onError: (message: string, hint?: string) => {
        patchAssistant((m) => ({
          ...m,
          isStreaming: false,
          errorBanner: {
            message,
            hint,
            canRetryReplay: true,
          },
        }));
        if (!useReplay && activeProvider) {
          setProviders((prev) =>
            prev.map((p) =>
              p.id === activeProvider.id ? { ...p, status: "error", lastError: message } : p,
            ),
          );
        }
        setIsStreaming(false);
        abortRef.current = null;
      },
    };

    if (useReplay) {
      await streamReplayTurn({
        prompt: trimmed,
        modelLabel: "Replay · showcase",
        signal: controller.signal,
        callbacks,
      });
    } else if (activeProvider) {
      await streamLocalModelChat({
        provider: activeProvider,
        modelId: activeModel.modelId,
        messages: historyForModel,
        apiKey: apiKeysByProvider[activeProvider.id],
        signal: controller.signal,
        callbacks,
      });
    }
  };

  const handleApprovalDecision = (
    messageId: string,
    decision: "allowed-once" | "allowed-session" | "declined",
  ) => {
    if (!activeThread) return;
    const threadId = activeThread.id;
    updateThread(threadId, (t) => ({
      ...t,
      status: decision === "declined" ? "active" : "done",
      messages: t.messages.map((m) => {
        if (m.id !== messageId || !m.approval) return m;
        return {
          ...m,
          approval: { ...m.approval, status: decision },
          checks:
            decision === "declined"
              ? m.checks
              : [
                  { check: "Migration 0042", result: "Applied", ok: true },
                  { check: "Rate limit tests", result: "8 passed", ok: true },
                ],
        };
      }),
    }));
  };

  const handleRunScript = (scriptId: string) => {
    if (!activeThread) return;
    const threadId = activeThread.id;
    updateThread(threadId, (t) => ({
      ...t,
      scripts: t.scripts.map((s) => (s.id === scriptId ? { ...s, status: "running", lastOutput: "Running…" } : s)),
    }));
    setTimeout(() => {
      updateThread(threadId, (t) => ({
        ...t,
        scripts: t.scripts.map((s) =>
          s.id === scriptId
            ? { ...s, status: "passed", lastOutput: `Passed at ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` }
            : s,
        ),
      }));
    }, 650);
  };

  const handleAddScript = (name: string, command: string) => {
    if (!activeThread) return;
    updateThread(activeThread.id, (t) => ({
      ...t,
      scripts: [...t.scripts, { id: `s-${Date.now()}`, name, command, status: "idle" }],
    }));
  };

  const handleCreatePr = () => {
    if (!activeThread) return;
    updateThread(activeThread.id, (t) => ({
      ...t,
      status: "done",
    }));
  };

  const handleUpdateProvider = (id: string, patch: Partial<LocalProviderConfig>) => {
    setProviders((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const handleApplyRecommendedSettings = (
    providerId: string,
    modelId: string,
    settings: {
      temperature: number;
      maxTokens: number;
      contextWindow: number;
      gpuLayers: number;
      cpuThreads: number;
      kvCacheQuant: KvCacheQuant;
    },
  ) => {
    setProviders((prev) =>
      prev.map((p) => {
        if (p.id !== providerId) return p;
        return {
          ...p,
          temperature: settings.temperature,
          maxTokens: settings.maxTokens,
          contextWindow: settings.contextWindow,
          gpuLayers: settings.gpuLayers,
          cpuThreads: settings.cpuThreads,
          kvCacheQuant: settings.kvCacheQuant,
          models: p.models.map((m) =>
            m.id === modelId ? { ...m, contextWindow: settings.contextWindow } : m,
          ),
        };
      }),
    );
  };

  const handleAttachContextFile = () => {
    const candidates = ["src/sync/queue.ts", "src/middleware/rateLimit.ts", "src/providers/localAdapter.ts"];
    const next = candidates.find((c) => !attachedFiles.includes(c));
    if (next) setAttachedFiles((prev) => [...prev, next]);
  };

  const handleCopyMessage = (msgId: string, content: string) => {
    void navigator.clipboard.writeText(content);
    setCopiedMsgId(msgId);
    setTimeout(() => setCopiedMsgId(null), 1600);
  };

  const totalAdditions = activeThread.changedFiles.reduce((a, f) => a + f.additions, 0);
  const totalDeletions = activeThread.changedFiles.reduce((a, f) => a + f.deletions, 0);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#09090b] text-[#ececf0]">
      {/* Left Sidebar */}
      <Sidebar
        threads={threads}
        activeThreadId={activeThread.id}
        searchQuery={searchQuery}
        filter={filter}
        providers={providers}
        onSelectThread={setActiveThreadId}
        onSearchChange={setSearchQuery}
        onFilterChange={setFilter}
        onNewThread={handleNewThread}
        onOpenLocalModels={() => setLocalModalState({ open: true, tab: "endpoints" })}
      />

      {/* Main Thread Viewport */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#09090b]">
        {/* Top Context Header Bar */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[#1b1b21] px-5">
          <div className="flex min-w-0 items-center gap-2 text-[13.5px]">
            <span
              className="font-mono text-[11px] font-semibold"
              style={{ color: activeThread.projectAccent }}
            >
              {activeThread.projectCode}
            </span>
            <span className="text-[#8e8e9a] whitespace-nowrap">{activeThread.projectName}</span>
            <span className="text-[#4a4a55]">/</span>
            <h1 className="truncate font-medium text-[#f2f2f6]">{activeThread.title}</h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLocalModalState({ open: true, tab: "hardware" })}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#24242e] bg-[#121217] px-2.5 py-1.5 text-xs font-medium text-[#d4d4dc] hover:border-[#343444] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Cpu className="h-3.5 w-3.5 text-[#60a5fa]" />
              <span>PC Tuning</span>
            </button>

            <button
              type="button"
              onClick={() => setLocalModalState({ open: true, tab: "endpoints" })}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#24242e] bg-[#121217] px-2.5 py-1.5 text-xs font-medium text-[#d4d4dc] hover:border-[#343444] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Server className="h-3.5 w-3.5 text-[#60a5fa]" />
              <span>Local Models</span>
            </button>

            {activeThread.changedFiles.length > 0 && (
              <button
                type="button"
                onClick={() => setDiffModalState({ open: true })}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-[#a4a4b2] hover:bg-[#17171d] hover:text-[#f4f4f6] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Open diff viewer"
              >
                <FileDiff className="h-3.5 w-3.5" />
                <span className="font-mono tabular-nums">
                  <span className="text-emerald-400">+{totalAdditions}</span>{" "}
                  <span className="text-rose-400">-{totalDeletions}</span>
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowInspector((prev) => !prev)}
              className={`hidden xl:inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                showInspector
                  ? "bg-[#181820] text-[#ececf2]"
                  : "text-[#8a8a96] hover:bg-[#16161c] hover:text-[#ececf2]"
              }`}
              title="Toggle inspector panel"
              aria-label="Toggle inspector panel"
            >
              <PanelRight className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Thread Conversation Feed */}
        <main className="flex-1 overflow-y-auto px-5 py-6">
          <div className="mx-auto max-w-[780px] space-y-6">
            {activeThread.messages.length === 0 ? (
              <div className="py-16 space-y-6">
                <div className="space-y-2">
                  <h2 className="text-2xl font-semibold tracking-tight text-[#f4f4f6]">
                    Start coding with a local model
                  </h2>
                  <p className="max-w-xl text-[14.5px] leading-relaxed text-[#8d8d9b]">
                    Send prompts directly to Ollama, LM Studio, llama.cpp, or any OpenAI-compatible
                    local server—or switch to Replay mode for an instant streaming preview.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {[
                    {
                      title: "Write an offline IndexedDB sync queue",
                      prompt:
                        "Design a TypeScript IndexedDB offline write queue that drains oldest-first on reconnect and handles conflict resolution.",
                    },
                    {
                      title: "Add sliding-window API rate limiting",
                      prompt:
                        "Write an Express middleware implementing a sliding-window rate limiter of 60 requests per minute per API key with Retry-After headers.",
                    },
                    {
                      title: "Benchmark local Qwen vs DeepSeek prompts",
                      prompt:
                        "Give me a concise checklist for optimizing context window size, KV cache quantization, and temperature when running qwen2.5-coder locally.",
                    },
                    {
                      title: "Configure local Ollama & LM Studio",
                      prompt: "/local",
                    },
                  ].map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => void runPrompt(item.prompt)}
                      className="rounded-xl border border-[#1f1f27] bg-[#101014] p-4 text-left hover:border-[#323242] hover:bg-[#14141a] transition-colors cursor-pointer"
                    >
                      <p className="text-[13.5px] font-medium text-[#ececf2]">{item.title}</p>
                      <p className="mt-1 line-clamp-2 text-xs text-[#7c7c8a]">
                        {item.prompt === "/local"
                          ? "Open local model endpoint configuration & discovery"
                          : item.prompt}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              activeThread.messages.map((msg) => {
                if (msg.role === "user") {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[82%] rounded-xl border border-[#24242d] bg-[#16161b] px-4 py-3 text-[14.5px] leading-relaxed text-[#f0f0f5]">
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      </div>
                    </div>
                  );
                }

                const hasTrace = Boolean(msg.thinkingText || (msg.toolTrace && msg.toolTrace.length > 0));
                const isTraceOpen = Boolean(expandedTraces[msg.id]);

                return (
                  <article key={msg.id} className="space-y-3.5">
                    {/* Turn Meta / Trace Toggle */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#7c7c8a]">
                      <div className="flex items-center gap-2">
                        {hasTrace ? (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTraces((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                            }
                            className="inline-flex items-center gap-1 text-[#8d8d9b] hover:text-[#ececf2] transition-colors cursor-pointer"
                          >
                            {isTraceOpen ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {msg.isStreaming
                                ? "Thinking…"
                                : msg.workedFor
                                  ? `Worked for ${msg.workedFor}`
                                  : "Reasoning & trace"}
                            </span>
                          </button>
                        ) : (
                          <span>
                            {msg.isStreaming
                              ? "Generating…"
                              : msg.workedFor
                                ? `Worked for ${msg.workedFor}`
                                : msg.timestamp}
                          </span>
                        )}

                        {msg.modelLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-mono text-[11.5px] text-[#8a8a98]">
                              {msg.providerKind === "local" ? (
                                <Cpu className="h-3 w-3 text-[#60a5fa]" />
                              ) : (
                                <Sparkles className="h-3 w-3 text-amber-400" />
                              )}
                              {msg.modelLabel}
                            </span>
                          </>
                        )}

                        {msg.tokensPerSec !== undefined && msg.tokensPerSec > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[11.5px] tabular-nums text-[#747482]">
                              {msg.tokensPerSec} tok/s
                            </span>
                          </>
                        )}
                      </div>

                      {!msg.isStreaming && msg.content && (
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 text-[#787886] hover:text-[#ececf2] cursor-pointer"
                          title="Copy response"
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    {/* Collapsible Thinking / Tool Trace */}
                    {hasTrace && (isTraceOpen || (msg.isStreaming && !msg.content && msg.thinkingText)) && (
                      <div className="rounded-lg border border-[#1f1f27] bg-[#0e0e13] px-4 py-3 space-y-2.5 text-xs text-[#9b9ba8]">
                        {msg.thinkingText && (
                          <p className="leading-relaxed whitespace-pre-wrap text-[#9595a4]">
                            {msg.thinkingText}
                          </p>
                        )}
                        {msg.toolTrace && msg.toolTrace.length > 0 && (
                          <div className="space-y-1.5 border-t border-[#1c1c23] pt-2">
                            {msg.toolTrace.map((item) => (
                              <div key={item.id} className="flex items-center justify-between font-mono text-[11.5px]">
                                <span className="text-[#b4b4c2]">{item.label}</span>
                                {item.detail && <span className="text-emerald-400">{item.detail}</span>}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Main Response Markdown */}
                    {msg.content && <MarkdownRenderer content={msg.content} />}

                    {/* Error Banner when Local Daemon Unreachable */}
                    {msg.errorBanner && (
                      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-3">
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                          <div className="space-y-1 text-xs">
                            <p className="font-medium text-amber-100">{msg.errorBanner.message}</p>
                            {msg.errorBanner.hint && (
                              <p className="leading-relaxed text-amber-200/80">
                                {msg.errorBanner.hint}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => setLocalModalState({ open: true, tab: "endpoints" })}
                            className="rounded-md border border-[#343444] bg-[#14141b] px-3 py-1.5 text-xs font-medium text-[#ececf2] hover:bg-[#1c1c26] cursor-pointer"
                          >
                            Configure local endpoint
                          </button>
                          {msg.errorBanner.canRetryReplay && (
                            <button
                              type="button"
                              onClick={() => {
                                const prevUser = [...activeThread.messages]
                                  .reverse()
                                  .find((m) => m.role === "user");
                                if (prevUser) {
                                  void runPrompt(prevUser.content, true);
                                }
                              }}
                              className="rounded-md bg-[#2563eb] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3b82f6] cursor-pointer"
                            >
                              Run with Replay simulator
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Check Results Table (matches T3 Code hero.webp) */}
                    {msg.checks && msg.checks.length > 0 && (
                      <div className="overflow-hidden border-t border-b border-[#1d1d24]">
                        <table className="w-full text-left text-[13px]">
                          <thead>
                            <tr className="border-b border-[#1d1d24] text-[#8a8a96]">
                              <th className="py-2.5 pr-4 font-medium">Check</th>
                              <th className="py-2.5 font-medium">Result</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#18181f]">
                            {msg.checks.map((row) => (
                              <tr key={row.check}>
                                <td className="py-2.5 pr-4 text-[#d4d4dc]">{row.check}</td>
                                <td className="py-2.5 font-mono tabular-nums text-[#ececf2]">
                                  {row.result}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Interactive Command Approval Card (matches T3 Code hero.webp) */}
                    {msg.approval && (
                      <div className="rounded-xl border border-[#262630] bg-[#111116] p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            <span>Approval needed</span>
                          </div>
                          {msg.approval.status !== "pending" && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {msg.approval.status === "declined"
                                ? "Declined"
                                : msg.approval.status === "allowed-session"
                                  ? "Allowed for session"
                                  : "Allowed once"}
                            </span>
                          )}
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center gap-2 rounded-lg border border-[#22222c] bg-[#0b0b0f] px-3 py-2 font-mono text-[12.5px] text-[#ececf2]">
                            <Terminal className="h-3.5 w-3.5 shrink-0 text-[#7c7c8a]" />
                            <span>{msg.approval.command}</span>
                          </div>
                          {msg.approval.description && (
                            <p className="text-xs text-[#848492]">{msg.approval.description}</p>
                          )}
                        </div>

                        {msg.approval.status === "pending" && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => handleApprovalDecision(msg.id, "allowed-once")}
                              className="rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-medium text-white hover:bg-[#3b82f6] transition-colors cursor-pointer"
                            >
                              Allow once
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApprovalDecision(msg.id, "allowed-session")}
                              className="rounded-lg border border-[#2c2c38] bg-[#181821] px-4 py-2 text-xs font-medium text-[#e4e4ec] hover:bg-[#22222e] transition-colors cursor-pointer"
                            >
                              Allow session
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApprovalDecision(msg.id, "declined")}
                              className="rounded-lg border border-rose-500/30 bg-rose-500/15 px-4 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/25 transition-colors cursor-pointer"
                            >
                              Decline
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Changed Files Inline Bar (matches T3 Code hero.webp) */}
                    {msg.changedFiles && msg.changedFiles.length > 0 && (
                      <div className="rounded-xl border border-[#202028] bg-[#0f0f13] px-4 py-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2.5">
                            <span className="font-medium text-[#d8d8e0]">
                              {msg.changedFiles.length} changed files
                            </span>
                            <span className="font-mono tabular-nums">
                              <span className="text-emerald-400">
                                +{msg.changedFiles.reduce((s, f) => s + f.additions, 0)}
                              </span>{" "}
                              <span className="text-rose-400">
                                -{msg.changedFiles.reduce((s, f) => s + f.deletions, 0)}
                              </span>
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setDiffModalState({ open: true })}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#b4b4c2] hover:text-white cursor-pointer"
                          >
                            <FileDiff className="h-3.5 w-3.5" />
                            <span>Open diff</span>
                          </button>
                        </div>

                        <div className="border-t border-[#1a1a22] pt-2 space-y-1">
                          {msg.changedFiles.map((f) => (
                            <button
                              key={f.path}
                              type="button"
                              onClick={() => setDiffModalState({ open: true, filePath: f.path })}
                              className="flex w-full items-center justify-between rounded px-1.5 py-1 text-left font-mono text-[12px] text-[#a8a8b6] hover:bg-[#17171f] hover:text-[#ececf2] transition-colors cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-1.5 truncate">
                                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#6e6e7a]" />
                                <span className="truncate">{f.path}</span>
                              </span>
                              <span className="shrink-0 tabular-nums text-[11.5px]">
                                <span className="text-emerald-400">+{f.additions}</span>
                                {f.deletions > 0 && (
                                  <span className="ml-1 text-rose-400">-{f.deletions}</span>
                                )}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>
        </main>

        {/* Bottom Composer */}
        <div className="shrink-0 px-5 pb-5 pt-2">
          <div className="mx-auto max-w-[780px] rounded-2xl border border-[#24242e] bg-[#121216] focus-within:border-[#383848] transition-colors">
            {attachedFiles.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-b border-[#1c1c24] px-4 py-2 text-xs text-[#9b9ba8]">
                <FolderGit2 className="h-3.5 w-3.5 text-[#6c6c7a]" />
                {attachedFiles.map((file) => (
                  <button
                    key={file}
                    type="button"
                    onClick={() => setAttachedFiles((prev) => prev.filter((f) => f !== file))}
                    className="font-mono text-[11.5px] text-[#93c5fd] hover:text-rose-300 cursor-pointer"
                    title="Click to remove context file"
                  >
                    @{file} ×
                  </button>
                ))}
              </div>
            )}

            <textarea
              rows={2}
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void runPrompt(composerText);
                }
              }}
              placeholder="Ask anything. Type /local to configure Ollama or LM Studio, or /diff to inspect patches"
              className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[14px] leading-relaxed text-[#f2f2f6] placeholder-[#686876] outline-none"
            />

            <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleAttachContextFile}
                  title="Attach workspace file to prompt"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#8a8a98] hover:bg-[#1d1d25] hover:text-[#ececf2] transition-colors cursor-pointer"
                >
                  <Paperclip className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <ModelPicker
                  providers={providers}
                  activeModel={activeModel}
                  onSelectModel={setActiveModel}
                  onChangeEffort={(effort) => setActiveModel((prev) => ({ ...prev, effort }))}
                  onOpenLocalModels={() => setLocalModalState({ open: true, tab: "endpoints" })}
                />

                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStopStreaming}
                    title="Stop generation"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 transition-colors cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void runPrompt(composerText)}
                    disabled={!composerText.trim()}
                    title="Send prompt"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#2a2a34] text-[#f4f4f6] hover:bg-[#3b82f6] disabled:opacity-40 disabled:hover:bg-[#2a2a34] transition-colors cursor-pointer"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Inspector Panel */}
      {showInspector && (
        <InspectorPanel
          thread={activeThread}
          activeModel={activeModel}
          activeProvider={activeProvider}
          hardware={hardwareProfile}
          onOpenDiff={(filePath) => setDiffModalState({ open: true, filePath })}
          onOpenLocalModels={() => setLocalModalState({ open: true, tab: "endpoints" })}
          onOpenHardwareTuning={() => setLocalModalState({ open: true, tab: "hardware" })}
          onRunScript={handleRunScript}
          onAddScript={handleAddScript}
          onCreatePr={handleCreatePr}
        />
      )}

      {/* Local Models Settings Modal */}
      {localModalState.open && (
        <LocalModelsModal
          providers={providers}
          apiKeysByProvider={apiKeysByProvider}
          activeModel={activeModel}
          hardware={hardwareProfile}
          desktopEmbedded={desktopEmbedded}
          isScanningLocal={isScanningLocal}
          initialTab={localModalState.tab}
          onScanLocalRuntimes={() => handleScanLocalRuntimes()}
          onChangeHardware={setHardwareProfile}
          onApplyRecommendedSettings={handleApplyRecommendedSettings}
          onUpdateProvider={handleUpdateProvider}
          onAddProvider={(p) => setProviders((prev) => [...prev, p])}
          onDeleteProvider={(id) => setProviders((prev) => prev.filter((p) => p.id !== id))}
          onChangeApiKey={(providerId, key) =>
            setApiKeysByProvider((prev) => ({ ...prev, [providerId]: key }))
          }
          onSelectModel={setActiveModel}
          onClose={() => setLocalModalState((prev) => ({ ...prev, open: false }))}
        />
      )}

      {/* Unified Diff Viewer Modal */}
      {diffModalState.open && (
        <DiffModal
          branch={activeThread.branch}
          files={activeThread.changedFiles}
          initialFilePath={diffModalState.filePath}
          onClose={() => setDiffModalState({ open: false })}
        />
      )}
    </div>
  );
}
export default App;
