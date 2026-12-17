import type {
  HardwareProfile,
  LocalModelEntry,
  LocalProviderConfig,
  LocalRuntimeKind,
} from "../types.ts";

export interface ServerRuntimeInfo {
  desktopEmbedded: boolean;
  platform: string;
  serverLocalLlmConfigured: boolean;
}

export interface ScannedRuntimeResult {
  providerId: string;
  runtime: LocalRuntimeKind;
  baseUrl: string;
  ok: boolean;
  latencyMs: number;
  models: LocalModelEntry[];
  error?: string;
}

export interface DiscoveryResult {
  ok: boolean;
  models: LocalModelEntry[];
  latencyMs: number;
  error?: string;
  hint?: string;
}

export interface PullProgress {
  status: string;
  percent?: number;
}

export interface StreamCallbacks {
  onChunk: (delta: string) => void;
  onThinkingChunk?: (delta: string) => void;
  onMetrics?: (metrics: { tokensPerSec: number; elapsedMs: number }) => void;
  onDone: (finalText: string, finalThinking: string, elapsedMs: number, tokensPerSec: number) => void;
  onError: (message: string, hint?: string) => void;
}

export function isWindowsClient(): boolean {
  if (typeof navigator === "undefined") return false;
  return /windows|win32|win64/i.test(navigator.userAgent);
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

function getCorsHint(runtime: LocalRuntimeKind, baseUrl: string): string {
  const isWin = isWindowsClient();
  if (runtime === "ollama") {
    return isWin
      ? `Make sure Ollama is running on Windows (${baseUrl}). In the Windows desktop app, switch Connection Routing to "Via local desktop proxy" for zero-CORS access, or run in PowerShell: $env:OLLAMA_ORIGINS="*"; ollama serve`
      : `Make sure Ollama is running locally with browser CORS enabled: OLLAMA_ORIGINS="*" ollama serve (expected at ${baseUrl}).`;
  }
  if (runtime === "lmstudio") {
    return `In LM Studio, open Developer → Local Server → Start Server on ${baseUrl} (enable CORS if using the web preview).`;
  }
  if (runtime === "llamacpp") {
    return isWin
      ? `Start llama-server.exe on Windows, e.g. llama-server.exe -m model.gguf --port 8080 --host 127.0.0.1`
      : `Start llama-server with CORS enabled, e.g. llama-server -m model.gguf --port 8080 --host 127.0.0.1`;
  }
  return `Ensure the endpoint at ${baseUrl} is reachable and allows requests (or switch Connection Routing to 'Via server proxy').`;
}

export async function fetchServerRuntimeInfo(): Promise<ServerRuntimeInfo> {
  try {
    const res = await fetch("/api/health", { signal: AbortSignal.timeout(4_000) });
    if (!res.ok) {
      return { desktopEmbedded: false, platform: "web", serverLocalLlmConfigured: false };
    }
    const data = (await res.json()) as Record<string, unknown>;
    return {
      desktopEmbedded: data.desktopEmbedded === true,
      platform: typeof data.platform === "string" ? data.platform : "web",
      serverLocalLlmConfigured: data.serverLocalLlmConfigured === true,
    };
  } catch {
    return { desktopEmbedded: false, platform: "web", serverLocalLlmConfigured: false };
  }
}

export async function detectDesktopHardwareFromServer(): Promise<{
  supported: boolean;
  profile?: HardwareProfile;
  source?: string;
}> {
  try {
    const res = await fetch("/api/desktop/hardware", { signal: AbortSignal.timeout(6_000) });
    if (!res.ok) return { supported: false };
    const data = (await res.json()) as {
      supported?: boolean;
      hardware?: HardwareProfile & { source?: string };
    };
    if (!data.supported || !data.hardware) return { supported: false };
    return {
      supported: true,
      source: data.hardware.source,
      profile: {
        gpuName: data.hardware.gpuName,
        backend: data.hardware.backend,
        vramGb: data.hardware.vramGb,
        ramGb: data.hardware.ramGb,
        cpuThreads: data.hardware.cpuThreads,
        unifiedMemory: data.hardware.unifiedMemory,
        detectedAutomatically: true,
      },
    };
  } catch {
    return { supported: false };
  }
}

function parseDiscoveredModels(runtime: LocalRuntimeKind, data: Record<string, unknown>): LocalModelEntry[] {
  if (runtime === "ollama" && Array.isArray(data.models)) {
    return data.models
      .map((raw): LocalModelEntry | null => {
        if (typeof raw !== "object" || raw === null) return null;
        const m = raw as Record<string, unknown>;
        const id = typeof m.name === "string" ? m.name : typeof m.model === "string" ? m.model : "";
        if (!id) return null;
        const details = (typeof m.details === "object" && m.details !== null
          ? m.details
          : {}) as Record<string, unknown>;
        return {
          id,
          name: id,
          contextWindow: 32768,
          parameterSize: typeof details.parameter_size === "string" ? details.parameter_size : undefined,
          quantization: typeof details.quantization_level === "string" ? details.quantization_level : undefined,
          family: typeof details.family === "string" ? details.family : undefined,
          sizeBytes: typeof m.size === "number" ? m.size : undefined,
          discovered: true,
        };
      })
      .filter((x): x is LocalModelEntry => x !== null);
  }

  const list = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : [];
  return list
    .map((raw): LocalModelEntry | null => {
      if (typeof raw !== "object" || raw === null) return null;
      const m = raw as Record<string, unknown>;
      const id = typeof m.id === "string" ? m.id : typeof m.name === "string" ? m.name : "";
      if (!id) return null;
      const ctx =
        typeof m.context_length === "number"
          ? m.context_length
          : typeof m.max_model_len === "number"
            ? m.max_model_len
            : 32768;
      return {
        id,
        name: id,
        contextWindow: ctx,
        family: typeof m.owned_by === "string" ? m.owned_by : undefined,
        discovered: true,
      };
    })
    .filter((x): x is LocalModelEntry => x !== null);
}

export async function discoverLocalModels(
  provider: LocalProviderConfig,
  apiKey?: string,
): Promise<DiscoveryResult> {
  const start = performance.now();
  const baseUrl = normalizeBaseUrl(provider.baseUrl);

  try {
    if (provider.connectionMode === "server-proxy") {
      const response = await fetch("/api/local-models/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl,
          runtime: provider.runtime,
          apiKey: apiKey?.trim() || undefined,
        }),
      });
      const json = (await response.json()) as Record<string, unknown>;
      const latencyMs = Math.round(performance.now() - start);
      if (!response.ok) {
        return {
          ok: false,
          models: [],
          latencyMs,
          error: typeof json.error === "string" ? json.error : `HTTP ${response.status}`,
          hint: getCorsHint(provider.runtime, baseUrl),
        };
      }
      const models = parseDiscoveredModels(
        provider.runtime,
        (json.data ?? {}) as Record<string, unknown>,
      );
      return { ok: true, models, latencyMs };
    }

    const url =
      provider.runtime === "ollama"
        ? `${baseUrl.replace(/\/v1$/, "")}/api/tags`
        : `${baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`}/models`;

    const headers: Record<string, string> = { Accept: "application/json" };
    if (apiKey?.trim()) {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }

    const response = await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(8_000),
    });

    const latencyMs = Math.round(performance.now() - start);
    if (!response.ok) {
      return {
        ok: false,
        models: [],
        latencyMs,
        error: `Endpoint returned HTTP ${response.status}`,
        hint: getCorsHint(provider.runtime, baseUrl),
      };
    }

    const data = (await response.json()) as Record<string, unknown>;
    const models = parseDiscoveredModels(provider.runtime, data);
    return { ok: true, models, latencyMs };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    const rawMsg = err instanceof Error ? err.message : "Network error";
    const isMixedContent =
      typeof window !== "undefined" &&
      window.location.protocol === "https:" &&
      baseUrl.startsWith("http://") &&
      !baseUrl.includes("localhost") &&
      !baseUrl.includes("127.0.0.1");

    return {
      ok: false,
      models: [],
      latencyMs,
      error: isMixedContent
        ? "Blocked by browser mixed-content rules (HTTPS page calling non-localhost HTTP)."
        : `Could not reach ${baseUrl} (${rawMsg})`,
      hint: getCorsHint(provider.runtime, baseUrl),
    };
  }
}

export async function scanLocalRuntimes(
  providers: LocalProviderConfig[],
  apiKeysByProvider: Record<string, string>,
  desktopEmbedded: boolean,
): Promise<ScannedRuntimeResult[]> {
  if (desktopEmbedded) {
    try {
      const res = await fetch("/api/local-models/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          results?: Array<{
            id: string;
            runtime: LocalRuntimeKind;
            baseUrl: string;
            ok: boolean;
            latencyMs: number;
            data?: Record<string, unknown>;
            error?: string;
          }>;
        };
        if (Array.isArray(json.results) && json.results.length > 0) {
          return json.results.map((item) => ({
            providerId: item.id,
            runtime: item.runtime,
            baseUrl: item.baseUrl,
            ok: item.ok,
            latencyMs: item.latencyMs,
            models: item.ok && item.data ? parseDiscoveredModels(item.runtime, item.data) : [],
            error: item.error,
          }));
        }
      }
    } catch {
      // Fall through to individual provider checks
    }
  }

  const localTargets = providers.filter(
    (p) =>
      p.runtime === "ollama" ||
      p.runtime === "lmstudio" ||
      p.runtime === "llamacpp",
  );
  const results = await Promise.all(
    localTargets.map(async (provider) => {
      const result = await discoverLocalModels(provider, apiKeysByProvider[provider.id]);
      return {
        providerId: provider.id,
        runtime: provider.runtime,
        baseUrl: provider.baseUrl,
        ok: result.ok,
        latencyMs: result.latencyMs,
        models: result.models,
        error: result.error,
      };
    }),
  );
  return results;
}

export async function pullOllamaModel(params: {
  provider: LocalProviderConfig;
  modelName: string;
  apiKey?: string;
  signal?: AbortSignal;
  onProgress: (progress: PullProgress) => void;
}): Promise<{ ok: boolean; error?: string }> {
  const { provider, modelName, apiKey, signal, onProgress } = params;
  const baseUrl = normalizeBaseUrl(provider.baseUrl);
  const cleanModel = modelName.trim();
  if (!cleanModel) return { ok: false, error: "Enter a model tag to pull (e.g. qwen2.5-coder:14b)." };

  try {
    let response: Response;
    if (provider.connectionMode === "server-proxy") {
      response = await fetch("/api/local-models/pull", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl,
          name: cleanModel,
          apiKey: apiKey?.trim() || undefined,
        }),
        signal,
      });
    } else {
      const root = baseUrl.replace(/\/v1$/, "");
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (apiKey?.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;
      response = await fetch(`${root}/api/pull`, {
        method: "POST",
        headers,
        body: JSON.stringify({ name: cleanModel, stream: true }),
        signal,
      });
    }

    if (!response.ok || !response.body) {
      const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      return {
        ok: false,
        error: typeof json.error === "string" ? json.error : `Pull failed (HTTP ${response.status})`,
      };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const evt = JSON.parse(line) as {
              status?: string;
              error?: string;
              total?: number;
              completed?: number;
            };
            if (evt.error) {
              return { ok: false, error: evt.error };
            }
            const percent =
              typeof evt.total === "number" && evt.total > 0 && typeof evt.completed === "number"
                ? Math.min(100, Math.round((evt.completed / evt.total) * 100))
                : undefined;
            onProgress({
              status: evt.status || "Downloading...",
              percent,
            });
          } catch {
            // Ignore partial JSON lines
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    return { ok: true };
  } catch (err) {
    if (signal?.aborted) return { ok: false, error: "Pull canceled" };
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not reach Ollama to pull model",
    };
  }
}

export async function streamLocalModelChat(params: {
  provider: LocalProviderConfig;
  modelId: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  apiKey?: string;
  signal: AbortSignal;
  callbacks: StreamCallbacks;
}): Promise<void> {
  const { provider, modelId, messages, apiKey, signal, callbacks } = params;
  const baseUrl = normalizeBaseUrl(provider.baseUrl);
  const startTime = performance.now();

  try {
    let response: Response;

    if (provider.connectionMode === "server-proxy") {
      response = await fetch("/api/local-models/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl,
          runtime: provider.runtime,
          model: modelId,
          messages,
          temperature: provider.temperature,
          maxTokens: provider.maxTokens,
          contextWindow: provider.contextWindow,
          gpuLayers: provider.gpuLayers,
          cpuThreads: provider.cpuThreads,
          apiKey: apiKey?.trim() || undefined,
        }),
        signal,
      });
    } else {
      const url =
        provider.runtime === "ollama"
          ? `${baseUrl.replace(/\/v1$/, "")}/api/chat`
          : `${baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`}/chat/completions`;

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (apiKey?.trim()) {
        headers.Authorization = `Bearer ${apiKey.trim()}`;
      }

      const ollamaOptions: Record<string, number> = {
        temperature: provider.temperature,
        num_predict: provider.maxTokens,
      };
      if (provider.contextWindow && provider.contextWindow >= 1024) {
        ollamaOptions.num_ctx = provider.contextWindow;
      }
      if (typeof provider.gpuLayers === "number" && provider.gpuLayers >= 0) {
        ollamaOptions.num_gpu = provider.gpuLayers;
      }
      if (typeof provider.cpuThreads === "number" && provider.cpuThreads >= 1) {
        ollamaOptions.num_thread = provider.cpuThreads;
      }

      const payload =
        provider.runtime === "ollama"
          ? {
              model: modelId,
              messages,
              stream: true,
              options: ollamaOptions,
            }
          : {
              model: modelId,
              messages,
              temperature: provider.temperature,
              max_tokens: provider.maxTokens,
              stream: true,
            };

      response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal,
      });
    }

    if (!response.ok || !response.body) {
      let errMessage = `Endpoint returned HTTP ${response.status}`;
      try {
        const json = (await response.json()) as Record<string, unknown>;
        if (typeof json.error === "string") errMessage = json.error;
        else if (typeof json.error === "object" && json.error !== null) {
          const nested = (json.error as Record<string, unknown>).message;
          if (typeof nested === "string") errMessage = nested;
        }
      } catch {
        // Keep HTTP error status
      }
      callbacks.onError(errMessage, getCorsHint(provider.runtime, baseUrl));
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullContent = "";
    let fullThinking = "";
    let inThinkTag = false;
    let approxTokens = 0;

    const emitContentOrThink = (piece: string) => {
      if (!piece) return;
      approxTokens += Math.max(1, Math.round(piece.length / 4));

      // Parse inline <think>...</think> blocks emitted by local reasoning models (DeepSeek-R1, QwQ)
      let remaining = piece;
      while (remaining.length > 0) {
        if (!inThinkTag) {
          const openIdx = remaining.indexOf("<think>");
          if (openIdx === -1) {
            fullContent += remaining;
            callbacks.onChunk(remaining);
            remaining = "";
          } else {
            const before = remaining.slice(0, openIdx);
            if (before) {
              fullContent += before;
              callbacks.onChunk(before);
            }
            inThinkTag = true;
            remaining = remaining.slice(openIdx + 7);
          }
        } else {
          const closeIdx = remaining.indexOf("</think>");
          if (closeIdx === -1) {
            fullThinking += remaining;
            callbacks.onThinkingChunk?.(remaining);
            remaining = "";
          } else {
            const thought = remaining.slice(0, closeIdx);
            if (thought) {
              fullThinking += thought;
              callbacks.onThinkingChunk?.(thought);
            }
            inThinkTag = false;
            remaining = remaining.slice(closeIdx + 8);
          }
        }
      }

      const elapsedMs = Math.max(1, performance.now() - startTime);
      callbacks.onMetrics?.({
        tokensPerSec: Number(((approxTokens / elapsedMs) * 1000).toFixed(1)),
        elapsedMs,
      });
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;

          if (provider.runtime === "ollama") {
            try {
              const parsed = JSON.parse(line) as {
                message?: { content?: string; thinking?: string };
                done?: boolean;
              };
              if (parsed.message?.thinking) {
                fullThinking += parsed.message.thinking;
                callbacks.onThinkingChunk?.(parsed.message.thinking);
              }
              if (parsed.message?.content) {
                emitContentOrThink(parsed.message.content);
              }
            } catch {
              // Ignore partial NDJSON line
            }
          } else {
            if (!line.startsWith("data:")) continue;
            const dataStr = line.slice(5).trim();
            if (dataStr === "[DONE]") continue;
            try {
              const parsed = JSON.parse(dataStr) as {
                choices?: Array<{
                  delta?: { content?: string; reasoning_content?: string };
                }>;
              };
              const delta = parsed.choices?.[0]?.delta;
              if (delta?.reasoning_content) {
                fullThinking += delta.reasoning_content;
                callbacks.onThinkingChunk?.(delta.reasoning_content);
              }
              if (delta?.content) {
                emitContentOrThink(delta.content);
              }
            } catch {
              // Ignore partial SSE chunk
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    const elapsedMs = Math.max(1, performance.now() - startTime);
    const tps = Number(((approxTokens / elapsedMs) * 1000).toFixed(1));
    callbacks.onDone(fullContent, fullThinking, elapsedMs, tps);
  } catch (err) {
    if (signal.aborted) {
      const elapsedMs = Math.max(1, performance.now() - startTime);
      callbacks.onDone("", "", elapsedMs, 0);
      return;
    }
    const msg = err instanceof Error ? err.message : "Connection failed";
    callbacks.onError(
      `Could not reach local provider "${provider.name}" at ${baseUrl} (${msg}).`,
      getCorsHint(provider.runtime, baseUrl),
    );
  }
}

export async function streamReplayTurn(params: {
  prompt: string;
  modelLabel: string;
  signal: AbortSignal;
  callbacks: StreamCallbacks;
}): Promise<void> {
  const { prompt, modelLabel, signal, callbacks } = params;
  const startTime = performance.now();

  const thinkingText = `Inspecting workspace context for "${prompt.slice(0, 72)}". Routing through ${modelLabel} local replay scenario to verify streaming tokens, markdown rendering, and code-block formatting without requiring an active GPU daemon.`;

  const responseText = `Here is a structured local-agent plan for **${prompt.trim() || "your task"}**:

- **Local execution verified.** Streaming directly through \`${modelLabel}\` with zero cloud round-trips.
- **Suggested implementation.** Keep provider config normalized behind \`LocalProviderConfig\` so Ollama (\`/api/chat\`) and OpenAI-compatible runtimes (\`/v1/chat/completions\`) share one streaming parser.

\`\`\`ts
export async function probeLocalEndpoint(baseUrl: string, runtime: "ollama" | "lmstudio") {
  const endpoint = runtime === "ollama" ? "/api/tags" : "/v1/models";
  const res = await fetch(\`\${baseUrl.replace(/\\/+$/, "")}\${endpoint}\`);
  if (!res.ok) throw new Error(\`Local server responded with \${res.status}\`);
  return res.json();
}
\`\`\`

To run against your own GPU instead of Replay mode, start Ollama with \`OLLAMA_ORIGINS="*" ollama serve\` (or enable CORS in LM Studio) and pick your local model from the selector below.`;

  let accThink = "";
  for (const word of thinkingText.split(" ")) {
    if (signal.aborted) return;
    const chunk = (accThink ? " " : "") + word;
    accThink += chunk;
    callbacks.onThinkingChunk?.(chunk);
    await new Promise((r) => setTimeout(r, 18));
  }

  let accText = "";
  let tokens = 0;
  const parts = responseText.split(/(\s+)/);
  for (const part of parts) {
    if (signal.aborted) return;
    accText += part;
    tokens += 1;
    callbacks.onChunk(part);
    const elapsedMs = Math.max(1, performance.now() - startTime);
    callbacks.onMetrics?.({
      tokensPerSec: Number(((tokens / elapsedMs) * 1000).toFixed(1)),
      elapsedMs,
    });
    await new Promise((r) => setTimeout(r, 16));
  }

  const elapsedMs = Math.max(1, performance.now() - startTime);
  callbacks.onDone(accText, accThink, elapsedMs, Number(((tokens / elapsedMs) * 1000).toFixed(1)));
}
