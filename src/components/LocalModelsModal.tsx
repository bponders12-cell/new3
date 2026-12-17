import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  Gauge,
  Globe,
  Laptop,
  Loader2,
  Plus,
  Radar,
  RefreshCw,
  Server,
  Trash2,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import { DEFAULT_CODING_SYSTEM_PROMPT } from "../data/initialData.ts";
import {
  discoverLocalModels,
  isWindowsClient,
  pullOllamaModel,
} from "../services/localModelClient.ts";
import { getModelRecommendation } from "../services/modelAdvisor.ts";
import type {
  ActiveModelSelection,
  ConnectionMode,
  HardwareProfile,
  KvCacheQuant,
  LocalProviderConfig,
  LocalRuntimeKind,
} from "../types.ts";
import { HardwareAdvisorSection } from "./HardwareAdvisorSection.tsx";

interface LocalModelsModalProps {
  providers: LocalProviderConfig[];
  apiKeysByProvider: Record<string, string>;
  activeModel: ActiveModelSelection;
  hardware: HardwareProfile;
  desktopEmbedded?: boolean;
  isScanningLocal?: boolean;
  initialTab?: "endpoints" | "hardware";
  onScanLocalRuntimes?: () => Promise<void>;
  onChangeHardware: (next: HardwareProfile) => void;
  onApplyRecommendedSettings: (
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
  ) => void;
  onUpdateProvider: (id: string, patch: Partial<LocalProviderConfig>) => void;
  onAddProvider: (provider: LocalProviderConfig) => void;
  onDeleteProvider: (id: string) => void;
  onChangeApiKey: (providerId: string, key: string) => void;
  onSelectModel: (selection: ActiveModelSelection) => void;
  onClose: () => void;
}

function getRuntimePreset(
  runtime: LocalRuntimeKind,
  isWindows: boolean,
  desktopEmbedded: boolean,
): { label: string; defaultUrl: string; cliHint: string } {
  switch (runtime) {
    case "ollama":
      return {
        label: "Ollama",
        defaultUrl: "http://127.0.0.1:11434",
        cliHint: desktopEmbedded
          ? "ollama serve  (no CORS flags needed in Windows Desktop mode)"
          : isWindows
            ? '$env:OLLAMA_ORIGINS="*"; ollama serve'
            : 'OLLAMA_ORIGINS="*" ollama serve',
      };
    case "lmstudio":
      return {
        label: "LM Studio",
        defaultUrl: "http://127.0.0.1:1234/v1",
        cliHint: desktopEmbedded
          ? "LM Studio → Developer → Local Server → Start Server"
          : "LM Studio → Developer → Local Server → Enable CORS & Start",
      };
    case "llamacpp":
      return {
        label: "llama.cpp Server",
        defaultUrl: "http://127.0.0.1:8080/v1",
        cliHint: isWindows
          ? "llama-server.exe -m qwen2.5-coder.gguf --port 8080 --host 127.0.0.1"
          : "llama-server -m qwen2.5-coder.gguf --port 8080 --host 127.0.0.1",
      };
    case "openai-compatible":
      return {
        label: "OpenAI-Compatible (vLLM / LiteLLM)",
        defaultUrl: "https://your-host.example.com/v1",
        cliHint: "vllm serve Qwen/Qwen2.5-Coder-32B-Instruct --port 8000",
      };
  }
}

const RUNTIME_KEYS: LocalRuntimeKind[] = [
  "ollama",
  "lmstudio",
  "llamacpp",
  "openai-compatible",
];

function formatBytes(bytes?: number): string | undefined {
  if (!bytes || bytes <= 0) return undefined;
  const gb = bytes / (1024 * 1024 * 1024);
  return `${gb.toFixed(1)} GB`;
}

export function LocalModelsModal({
  providers,
  apiKeysByProvider,
  activeModel,
  hardware,
  desktopEmbedded = false,
  isScanningLocal = false,
  initialTab = "endpoints",
  onScanLocalRuntimes,
  onChangeHardware,
  onApplyRecommendedSettings,
  onUpdateProvider,
  onAddProvider,
  onDeleteProvider,
  onChangeApiKey,
  onSelectModel,
  onClose,
}: LocalModelsModalProps) {
  const isWindows = isWindowsClient();
  const [activeTab, setActiveTab] = useState<"endpoints" | "hardware">(initialTab);
  const [selectedId, setSelectedId] = useState(
    activeModel.kind === "local" ? activeModel.providerId : providers[0]?.id ?? "",
  );
  const [newModelId, setNewModelId] = useState("");
  const [newModelCtx, setNewModelCtx] = useState("32768");
  const [pullModelTag, setPullModelTag] = useState("");
  const [pullState, setPullState] = useState<{
    running: boolean;
    status?: string;
    percent?: number;
    error?: string;
  }>({ running: false });
  const pullAbortRef = useRef<AbortController | null>(null);
  const [copiedHint, setCopiedHint] = useState(false);

  const selected = providers.find((p) => p.id === selectedId) ?? providers[0];
  const selectedPreset = selected
    ? getRuntimePreset(selected.runtime, isWindows, desktopEmbedded)
    : null;

  const handleDiscover = async (provider: LocalProviderConfig) => {
    onUpdateProvider(provider.id, { status: "checking", lastError: undefined });
    const result = await discoverLocalModels(provider, apiKeysByProvider[provider.id]);
    if (result.ok) {
      const existingCustom = provider.models.filter(
        (m) => !m.discovered && !result.models.some((d) => d.id === m.id),
      );
      const merged = [...result.models, ...existingCustom];
      onUpdateProvider(provider.id, {
        status: "connected",
        lastCheckedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        lastLatencyMs: result.latencyMs,
        lastError: undefined,
        models: merged.length > 0 ? merged : provider.models,
      });
    } else {
      onUpdateProvider(provider.id, {
        status: "error",
        lastCheckedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        lastLatencyMs: result.latencyMs,
        lastError: result.error,
      });
    }
  };

  const handlePullOllamaModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || selected.runtime !== "ollama" || !pullModelTag.trim() || pullState.running) {
      return;
    }
    const targetTag = pullModelTag.trim();
    const controller = new AbortController();
    pullAbortRef.current = controller;
    setPullState({ running: true, status: `Pulling ${targetTag}...`, percent: undefined });

    const res = await pullOllamaModel({
      provider: selected,
      modelName: targetTag,
      apiKey: apiKeysByProvider[selected.id],
      signal: controller.signal,
      onProgress: (progress) => {
        setPullState({
          running: true,
          status: progress.status,
          percent: progress.percent,
        });
      },
    });

    pullAbortRef.current = null;
    if (res.ok) {
      setPullState({ running: false, status: `Installed ${targetTag}` });
      setPullModelTag("");
      await handleDiscover(selected);
    } else {
      setPullState({ running: false, error: res.error || "Failed to pull model" });
    }
  };

  const handleCreateEndpoint = () => {
    const id = `custom-${Date.now()}`;
    const created: LocalProviderConfig = {
      id,
      name: "Custom Local Server",
      runtime: "openai-compatible",
      baseUrl: "http://127.0.0.1:8000/v1",
      connectionMode: desktopEmbedded ? "server-proxy" : "browser-direct",
      enabled: true,
      temperature: 0.25,
      maxTokens: 4096,
      systemPrompt: DEFAULT_CODING_SYSTEM_PROMPT,
      models: [
        {
          id: "qwen2.5-coder-32b",
          name: "qwen2.5-coder-32b",
          contextWindow: 32768,
        },
      ],
      status: "idle",
    };
    onAddProvider(created);
    setSelectedId(id);
  };

  const handleAddModel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !newModelId.trim()) return;
    const cleanId = newModelId.trim();
    if (selected.models.some((m) => m.id === cleanId)) {
      setNewModelId("");
      return;
    }
    const ctx = Math.max(2048, Number(newModelCtx) || 32768);
    onUpdateProvider(selected.id, {
      models: [
        {
          id: cleanId,
          name: cleanId,
          contextWindow: ctx,
          discovered: false,
        },
        ...selected.models,
      ],
    });
    setNewModelId("");
  };

  const handleRemoveModel = (modelId: string) => {
    if (!selected) return;
    onUpdateProvider(selected.id, {
      models: selected.models.filter((m) => m.id !== modelId),
    });
  };

  const handleCopyCliHint = () => {
    if (!selectedPreset) return;
    void navigator.clipboard.writeText(selectedPreset.cliHint);
    setCopiedHint(true);
    setTimeout(() => setCopiedHint(false), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="flex h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#272732] bg-[#0e0e12]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1f1f27] px-5 py-3.5">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2.5">
              <Server className="h-4 w-4 text-[#60a5fa]" />
              <h2 className="text-[15px] font-semibold text-[#f4f4f6] whitespace-nowrap">
                Local Models
              </h2>
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-[#22222c] bg-[#0a0a0e] p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab("endpoints")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "endpoints"
                    ? "bg-[#1d1d26] text-[#f4f4f6]"
                    : "text-[#848494] hover:text-[#d4d4dc]"
                }`}
              >
                <Server className="h-3.5 w-3.5" />
                <span>Endpoints & Models</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("hardware")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "hardware"
                    ? "bg-[#1d1d26] text-[#f4f4f6]"
                    : "text-[#848494] hover:text-[#d4d4dc]"
                }`}
              >
                <Gauge className="h-3.5 w-3.5 text-[#60a5fa]" />
                <span>PC Specs & Tuning</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#8a8a96] hover:bg-[#1a1a22] hover:text-[#f4f4f6] cursor-pointer"
            aria-label="Close local models settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {activeTab === "hardware" ? (
          <HardwareAdvisorSection
            hardware={hardware}
            providers={providers}
            activeModel={activeModel}
            desktopEmbedded={desktopEmbedded}
            onChangeHardware={onChangeHardware}
            onApplyRecommendedSettings={onApplyRecommendedSettings}
          />
        ) : (
        <div className="flex min-h-0 flex-1">
          {/* Left Provider Rail */}
          <div className="flex w-64 shrink-0 flex-col border-r border-[#1f1f27] bg-[#0b0b0e]">
            <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
              {providers.map((provider) => {
                const isSelected = provider.id === selected?.id;
                return (
                  <button
                    key={provider.id}
                    type="button"
                    onClick={() => setSelectedId(provider.id)}
                    className={`flex w-full flex-col gap-1 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-[#1a1a22] text-[#f4f4f6]"
                        : "text-[#a4a4b2] hover:bg-[#131319] hover:text-[#ececf0]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium">{provider.name}</span>
                      <span className="text-[11px] font-mono text-[#7c7c88] whitespace-nowrap shrink-0">
                        {provider.status === "connected" ? (
                          <span className="text-emerald-400">Online</span>
                        ) : provider.status === "error" ? (
                          <span className="text-amber-400">Offline</span>
                        ) : provider.enabled ? (
                          "Ready"
                        ) : (
                          "Disabled"
                        )}
                      </span>
                    </div>
                    <span className="truncate font-mono text-[11px] text-[#6d6d7a]">
                      {provider.baseUrl}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-[#1f1f27] p-2.5 space-y-2">
              {onScanLocalRuntimes && (
                <button
                  type="button"
                  onClick={() => void onScanLocalRuntimes()}
                  disabled={isScanningLocal}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#2a3754] bg-[#131926] py-2 text-xs font-medium text-[#93c5fd] hover:bg-[#192338] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {isScanningLocal ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Radar className="h-3.5 w-3.5" />
                  )}
                  <span>{isScanningLocal ? "Scanning PC..." : "Scan local runtimes"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleCreateEndpoint}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#262632] bg-[#131319] py-2 text-xs font-medium text-[#d4d4dc] hover:bg-[#1a1a23] transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add local endpoint</span>
              </button>
            </div>
          </div>

          {/* Right Configuration Area */}
          {selected && selectedPreset && (
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Top row: Name + Enable + Test */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1c1c23] pb-4">
                <div>
                  <h3 className="text-[16px] font-semibold text-[#f4f4f6]">{selected.name}</h3>
                  <p className="mt-0.5 text-xs text-[#848492]">
                    {selectedPreset.label} ·{" "}
                    {selected.connectionMode === "browser-direct"
                      ? "Direct from your browser"
                      : desktopEmbedded
                        ? "Via Windows desktop local proxy (zero-CORS)"
                        : "Routed via server proxy"}
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <label className="inline-flex items-center gap-2 text-xs text-[#b8b8c4] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selected.enabled}
                      onChange={(e) => onUpdateProvider(selected.id, { enabled: e.target.checked })}
                      className="h-3.5 w-3.5 accent-blue-500 cursor-pointer"
                    />
                    <span>Enabled in picker</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleDiscover(selected)}
                    disabled={selected.status === "checking"}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#3b82f6] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {selected.status === "checking" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>Test & Discover Models</span>
                  </button>

                  {providers.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const remaining = providers.filter((p) => p.id !== selected.id);
                        onDeleteProvider(selected.id);
                        if (remaining[0]) setSelectedId(remaining[0].id);
                      }}
                      title="Delete endpoint"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#282832] text-[#8a8a96] hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Connection status banner */}
              {selected.status === "connected" && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span>
                      Connected to {selected.name} — {selected.models.length} models available
                    </span>
                  </div>
                  {selected.lastLatencyMs !== undefined && (
                    <span className="font-mono tabular-nums text-emerald-300">
                      {selected.lastLatencyMs} ms
                    </span>
                  )}
                </div>
              )}

              {selected.status === "error" && selected.lastError && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div className="space-y-1">
                      <p className="font-medium text-amber-200">{selected.lastError}</p>
                      <p className="text-amber-200/80">
                        {desktopEmbedded
                          ? "Start your local model runtime on Windows, then test again:"
                          : isWindows
                            ? "Start your local daemon in Windows PowerShell with CORS enabled, then test again:"
                            : "Start your local daemon with browser CORS enabled, then test again:"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded bg-[#0c0c10] px-3 py-2 font-mono text-[11.5px] text-[#e4e4ec] border border-[#272732]">
                    <span className="truncate">{selectedPreset.cliHint}</span>
                    <button
                      type="button"
                      onClick={handleCopyCliHint}
                      className="inline-flex items-center gap-1 text-[#60a5fa] hover:text-[#93c5fd] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedHint ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedHint ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Endpoint Form */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#b8b8c4]">Display name</span>
                  <input
                    type="text"
                    value={selected.name}
                    onChange={(e) => onUpdateProvider(selected.id, { name: e.target.value })}
                    className="w-full rounded-lg border border-[#262630] bg-[#121217] px-3 py-2 text-[13px] text-[#ececf2] outline-none focus:border-[#3b82f6]"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#b8b8c4]">Runtime protocol</span>
                  <select
                    value={selected.runtime}
                    onChange={(e) => {
                      const nextRuntime = e.target.value as LocalRuntimeKind;
                      onUpdateProvider(selected.id, {
                        runtime: nextRuntime,
                        baseUrl: getRuntimePreset(nextRuntime, isWindows, desktopEmbedded).defaultUrl,
                      });
                    }}
                    className="w-full rounded-lg border border-[#262630] bg-[#121217] px-3 py-2 text-[13px] text-[#ececf2] outline-none focus:border-[#3b82f6]"
                  >
                    {RUNTIME_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {getRuntimePreset(key, isWindows, desktopEmbedded).label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5 sm:col-span-2">
                  <span className="block text-xs font-medium text-[#b8b8c4]">Endpoint base URL</span>
                  <input
                    type="url"
                    value={selected.baseUrl}
                    onChange={(e) => onUpdateProvider(selected.id, { baseUrl: e.target.value })}
                    placeholder="http://127.0.0.1:11434"
                    className="w-full rounded-lg border border-[#262630] bg-[#121217] px-3 py-2 font-mono text-[13px] text-[#ececf2] outline-none focus:border-[#3b82f6]"
                  />
                </label>

                {/* Connection mode */}
                <div className="space-y-1.5 sm:col-span-2">
                  <span className="block text-xs font-medium text-[#b8b8c4]">Connection routing</span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {(
                      [
                        {
                          mode: "server-proxy" as ConnectionMode,
                          icon: Globe,
                          title: desktopEmbedded ? "Via local desktop proxy" : "Via server proxy",
                          desc: desktopEmbedded
                            ? "Recommended on Windows — connects to localhost/LAN with zero CORS setup"
                            : "Best for remote HTTPS endpoints (Tailscale / Cloudflare Tunnel)",
                        },
                        {
                          mode: "browser-direct" as ConnectionMode,
                          icon: Laptop,
                          title: "Direct from browser",
                          desc: desktopEmbedded
                            ? "Direct Chromium fetch (requires CORS headers on the model server)"
                            : "Best for localhost / 127.0.0.1 running on your computer",
                        },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = selected.connectionMode === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          onClick={() => onUpdateProvider(selected.id, { connectionMode: opt.mode })}
                          className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                            active
                              ? "border-[#3b82f6]/70 bg-[#141a29]"
                              : "border-[#24242e] bg-[#121217] hover:border-[#323240]"
                          }`}
                        >
                          <Icon
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              active ? "text-[#60a5fa]" : "text-[#7a7a88]"
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[#ececf2]">{opt.title}</p>
                            <p className="mt-0.5 text-[11px] leading-snug text-[#848492]">
                              {opt.desc}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="space-y-1.5 sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#b8b8c4]">
                      Optional Bearer token (memory only)
                    </span>
                    <span className="text-[11px] text-[#747482]">
                      Not required for local Ollama / LM Studio
                    </span>
                  </div>
                  <input
                    type="password"
                    value={apiKeysByProvider[selected.id] ?? ""}
                    onChange={(e) => onChangeApiKey(selected.id, e.target.value)}
                    placeholder="Optional token for protected remote GPU servers"
                    className="w-full rounded-lg border border-[#262630] bg-[#121217] px-3 py-2 font-mono text-[13px] text-[#ececf2] placeholder-[#5e5e6c] outline-none focus:border-[#3b82f6]"
                  />
                </label>

                <label className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#b8b8c4]">Temperature</span>
                    <span className="font-mono tabular-nums text-[#8a8a96]">
                      {selected.temperature.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.05"
                    value={selected.temperature}
                    onChange={(e) =>
                      onUpdateProvider(selected.id, { temperature: Number(e.target.value) })
                    }
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#b8b8c4]">Max output tokens</span>
                  <input
                    type="number"
                    min={128}
                    max={32768}
                    step={256}
                    value={selected.maxTokens}
                    onChange={(e) =>
                      onUpdateProvider(selected.id, {
                        maxTokens: Math.max(128, Number(e.target.value) || 2048),
                      })
                    }
                    className="w-full rounded-lg border border-[#262630] bg-[#121217] px-3 py-2 font-mono text-[13px] tabular-nums text-[#ececf2] outline-none focus:border-[#3b82f6]"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#b8b8c4]">
                    Context window (num_ctx)
                  </span>
                  <input
                    type="number"
                    min={2048}
                    max={131072}
                    step={2048}
                    value={selected.contextWindow ?? 16384}
                    onChange={(e) =>
                      onUpdateProvider(selected.id, {
                        contextWindow: Math.max(2048, Number(e.target.value) || 16384),
                      })
                    }
                    className="w-full rounded-lg border border-[#262630] bg-[#121217] px-3 py-2 font-mono text-[13px] tabular-nums text-[#ececf2] outline-none focus:border-[#3b82f6]"
                  />
                </label>

                <label className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#b8b8c4]">CPU threads</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab("hardware")}
                      className="text-[11px] font-medium text-[#60a5fa] hover:text-[#93c5fd] cursor-pointer"
                    >
                      Get PC suggestions →
                    </button>
                  </div>
                  <input
                    type="number"
                    min={1}
                    max={128}
                    value={selected.cpuThreads ?? Math.max(4, Math.round(hardware.cpuThreads * 0.5))}
                    onChange={(e) =>
                      onUpdateProvider(selected.id, {
                        cpuThreads: Math.max(1, Number(e.target.value) || 6),
                      })
                    }
                    className="w-full rounded-lg border border-[#262630] bg-[#121217] px-3 py-2 font-mono text-[13px] tabular-nums text-[#ececf2] outline-none focus:border-[#3b82f6]"
                  />
                </label>
              </div>

              {/* Models List */}
              <div className="space-y-3 border-t border-[#1c1c23] pt-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-[13.5px] font-semibold text-[#ececf2]">
                      Models on this endpoint
                    </h4>
                    <p className="text-xs text-[#7c7c88]">
                      Click any model to activate it in the thread composer
                    </p>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-[#7c7c88]">
                    {selected.models.length} total
                  </span>
                </div>

                <form onSubmit={handleAddModel} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={newModelId}
                    onChange={(e) => setNewModelId(e.target.value)}
                    placeholder="Add model ID (e.g. qwen2.5-coder:14b or deepseek-r1:32b)"
                    className="min-w-[220px] flex-1 rounded-lg border border-[#262630] bg-[#121217] px-3 py-2 font-mono text-xs text-[#ececf2] placeholder-[#626270] outline-none focus:border-[#3b82f6]"
                  />
                  <input
                    type="number"
                    value={newModelCtx}
                    onChange={(e) => setNewModelCtx(e.target.value)}
                    placeholder="Context"
                    title="Context window size"
                    className="w-28 rounded-lg border border-[#262630] bg-[#121217] px-3 py-2 font-mono text-xs tabular-nums text-[#ececf2] outline-none focus:border-[#3b82f6]"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border border-[#2a2a36] bg-[#181820] px-3.5 py-2 text-xs font-medium text-[#ececf2] hover:bg-[#22222c] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Add model
                  </button>
                </form>

                {selected.runtime === "ollama" && (
                  <div className="rounded-lg border border-[#22222c] bg-[#111116] p-3 space-y-2">
                    <form onSubmit={(e) => void handlePullOllamaModel(e)} className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={pullModelTag}
                        onChange={(e) => setPullModelTag(e.target.value)}
                        placeholder="Pull directly into Ollama (e.g. qwen2.5-coder:14b)"
                        disabled={pullState.running}
                        className="min-w-[220px] flex-1 rounded-lg border border-[#262630] bg-[#0c0c10] px-3 py-1.5 font-mono text-xs text-[#ececf2] placeholder-[#626270] outline-none focus:border-[#3b82f6] disabled:opacity-60"
                      />
                      {pullState.running ? (
                        <button
                          type="button"
                          onClick={() => pullAbortRef.current?.abort()}
                          className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Cancel pull
                        </button>
                      ) : (
                        <button
                          type="submit"
                          disabled={!pullModelTag.trim()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a3754] bg-[#141c2d] px-3 py-1.5 text-xs font-medium text-[#93c5fd] hover:bg-[#1a2640] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Pull model</span>
                        </button>
                      )}
                    </form>
                    {(pullState.status || pullState.error) && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-mono">
                          <span className={pullState.error ? "text-amber-300" : "text-[#93c5fd]"}>
                            {pullState.error ?? pullState.status}
                          </span>
                          {pullState.percent !== undefined && (
                            <span className="tabular-nums text-[#8a8a98]">{pullState.percent}%</span>
                          )}
                        </div>
                        {pullState.running && pullState.percent !== undefined && (
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1c1c24]">
                            <div
                              className="h-full bg-[#3b82f6] transition-all"
                              style={{ width: `${pullState.percent}%` }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="divide-y divide-[#1b1b22] rounded-lg border border-[#22222b] bg-[#111116]">
                  {selected.models.map((model) => {
                    const isCurrent =
                      activeModel.kind === "local" &&
                      activeModel.providerId === selected.id &&
                      activeModel.modelId === model.id;
                    const rec = getModelRecommendation(hardware, model, selected.runtime);
                    const meta = [
                      model.parameterSize,
                      model.quantization ?? rec.recommendedQuant,
                      formatBytes(model.sizeBytes) ?? `~${rec.estimatedTotalGb} GB`,
                      `${Math.round(model.contextWindow / 1024)}k ctx`,
                      rec.fitLabel,
                      rec.estimatedTokPerSec,
                    ].filter(Boolean);

                    return (
                      <div
                        key={model.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-[#17171f] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateProvider(selected.id, { enabled: true });
                            onSelectModel({
                              kind: "local",
                              providerId: selected.id,
                              providerName: selected.name,
                              runtime: selected.runtime,
                              modelId: model.id,
                              modelLabel: model.name,
                              effort: activeModel.effort,
                            });
                            onClose();
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                        >
                          <Cpu
                            className={`h-4 w-4 shrink-0 ${
                              isCurrent ? "text-[#60a5fa]" : "text-[#6c6c78]"
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="truncate font-mono text-[12.5px] font-medium text-[#ececf2]">
                              {model.name}
                            </p>
                            <p className="font-mono text-[11px] tabular-nums text-[#767684] truncate">
                              {meta.join(" · ")}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onApplyRecommendedSettings(selected.id, model.id, {
                                temperature: rec.recommendedTemperature,
                                maxTokens: rec.recommendedMaxTokens,
                                contextWindow: rec.recommendedContextWindow,
                                gpuLayers: rec.recommendedGpuLayers,
                                cpuThreads: rec.recommendedCpuThreads,
                                kvCacheQuant: rec.recommendedKvCacheQuant,
                              });
                            }}
                            title={`Apply recommended settings for ${hardware.gpuName}`}
                            className="rounded-md px-2 py-1 text-[11px] font-medium text-[#60a5fa] hover:bg-[#1d2232] cursor-pointer whitespace-nowrap"
                          >
                            Apply PC tune
                          </button>
                          {isCurrent ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#60a5fa] whitespace-nowrap">
                              <Check className="h-3.5 w-3.5" />
                              Active
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateProvider(selected.id, { enabled: true });
                                onSelectModel({
                                  kind: "local",
                                  providerId: selected.id,
                                  providerName: selected.name,
                                  runtime: selected.runtime,
                                  modelId: model.id,
                                  modelLabel: model.name,
                                  effort: activeModel.effort,
                                });
                                onClose();
                              }}
                              className="rounded-md border border-[#2a2a36] bg-[#181820] px-2.5 py-1 text-xs font-medium text-[#d4d4dc] hover:bg-[#23232e] cursor-pointer whitespace-nowrap"
                            >
                              Use model
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveModel(model.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-[#6c6c78] hover:bg-[#22222c] hover:text-rose-400 cursor-pointer"
                            title="Remove model"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* System Prompt */}
              <div className="space-y-1.5 border-t border-[#1c1c23] pt-5">
                <span className="block text-xs font-medium text-[#b8b8c4]">
                  Coding agent system prompt
                </span>
                <textarea
                  rows={3}
                  value={selected.systemPrompt}
                  onChange={(e) => onUpdateProvider(selected.id, { systemPrompt: e.target.value })}
                  className="w-full rounded-lg border border-[#262630] bg-[#121217] px-3 py-2 text-xs leading-relaxed text-[#d4d4dc] outline-none focus:border-[#3b82f6]"
                />
              </div>
            </div>
          )}
        </div>
        )}
      </div>
    </div>
  );
}
