import { execFile } from "node:child_process";
import dns from "node:dns/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import express, { type Request, type Response } from "express";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

type LocalRuntimeKind = "ollama" | "lmstudio" | "llamacpp" | "openai-compatible";

interface ChatMessageInput {
  role: "system" | "user" | "assistant";
  content: string;
}

interface DetectedDesktopHardware {
  gpuName: string;
  backend: "cuda" | "metal" | "rocm" | "cpu";
  vramGb: number;
  ramGb: number;
  cpuThreads: number;
  unifiedMemory: boolean;
  platform: string;
  source: string;
}

function isMetadataIp(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^::ffff:/, "");
  if (net.isIPv4(normalized)) {
    const parts = normalized.split(".").map(Number);
    return parts.length === 4 && parts[0] === 169 && parts[1] === 254;
  }
  return normalized.startsWith("fe80:") || normalized.startsWith("fd00:ec2:");
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^::ffff:/, "");

  if (net.isIPv4(normalized)) {
    const parts = normalized.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0) return true;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === "::1" || normalized === "::") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
    if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) {
      return true;
    }
    return false;
  }

  return true;
}

async function validateProxyTargetUrl(
  rawUrl: string,
  allowLocalNetwork: boolean,
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Invalid endpoint URL. Expected a valid http:// or https:// URL." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Only http:// and https:// endpoints are supported." };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "Credentials embedded in the URL are not allowed." };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "metadata.google.internal" || host === "metadata") {
    return { ok: false, error: "Cloud metadata hostnames are not allowed." };
  }

  if (allowLocalNetwork) {
    if (net.isIP(host) && isMetadataIp(host)) {
      return { ok: false, error: "Link-local metadata addresses are not allowed." };
    }
    return { ok: true, url: parsed };
  }

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "host.docker.internal"
  ) {
    return {
      ok: false,
      error:
        "Localhost endpoints run on your machine rather than the cloud preview server. Switch Connection Mode to 'Direct from browser' for localhost URLs.",
    };
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      return {
        ok: false,
        error:
          "Private and loopback IP addresses cannot be reached from the cloud proxy. Switch Connection Mode to 'Direct from browser' for local network endpoints.",
      };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0) {
      return { ok: false, error: "Could not resolve the target host." };
    }
    for (const record of records) {
      if (isPrivateOrBlockedIp(record.address)) {
        return {
          ok: false,
          error:
            "Target host resolves to a private or loopback IP address. Use 'Direct from browser' mode for local network endpoints.",
        };
      }
    }
  } catch {
    return { ok: false, error: "Unable to resolve target host DNS." };
  }

  return { ok: true, url: parsed };
}

function resolveUpstreamEndpoint(
  baseUrl: string,
  runtime: LocalRuntimeKind,
  endpointType: "models" | "chat" | "pull",
): string {
  const clean = baseUrl.replace(/\/+$/, "");
  if (runtime === "ollama") {
    const root = clean.replace(/\/v1$/, "");
    if (endpointType === "models") return `${root}/api/tags`;
    if (endpointType === "pull") return `${root}/api/pull`;
    return `${root}/api/chat`;
  }
  const hasV1 = clean.endsWith("/v1");
  const prefix = hasV1 ? clean : `${clean}/v1`;
  return endpointType === "models" ? `${prefix}/models` : `${prefix}/chat/completions`;
}

function validateMessages(raw: unknown): ChatMessageInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 100) return null;
  const result: ChatMessageInput[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) return null;
    const role = (item as Record<string, unknown>).role;
    const content = (item as Record<string, unknown>).content;
    if (role !== "system" && role !== "user" && role !== "assistant") return null;
    if (typeof content !== "string" || content.length > 100_000) return null;
    result.push({ role, content });
  }
  return result;
}

function isValidRuntime(value: unknown): value is LocalRuntimeKind {
  return value === "ollama" || value === "lmstudio" || value === "llamacpp" || value === "openai-compatible";
}

function inferVramFromGpuName(name: string): number {
  const lower = name.toLowerCase();
  if (/5090/.test(lower)) return 32;
  if (/4090|3090|7900\s*xtx|a5000|a6000/.test(lower)) return 24;
  if (/7900\s*xt/.test(lower)) return 20;
  if (/5080|4080|4070\s*ti\s*super|4060\s*ti\s*16|7900\s*gre|7800\s*xt|6900|6800|9070/.test(lower)) return 16;
  if (/4070|5070|3080\s*ti|3060(?!\s*ti)|7700|6700|6750/.test(lower)) return 12;
  if (/3080/.test(lower)) return 10;
  if (/4060|3070|3060\s*ti|2080|2070|7600|6600/.test(lower)) return 8;
  if (/3050|2060|1660/.test(lower)) return 6;
  return 8;
}

async function detectDesktopHardware(): Promise<DetectedDesktopHardware> {
  const cpuThreads = Math.max(2, os.cpus().length || 8);
  const ramGb = Math.max(4, Math.round(os.totalmem() / (1024 ** 3)));
  const platform = process.platform;

  // 1. Try nvidia-smi first (accurate VRAM even > 4 GB on Windows where WMI AdapterRAM overflows 32-bit uint)
  try {
    const { stdout } = await execFileAsync(
      "nvidia-smi",
      ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
      { timeout: 4000, windowsHide: true },
    );
    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length > 0) {
      let bestName = "";
      let bestVramGb = 0;
      for (const line of lines) {
        const [rawName, rawMemMb] = line.split(",").map((part) => part.trim());
        const memMb = Number(rawMemMb);
        const vramGb = Number.isFinite(memMb) && memMb > 0 ? Math.max(1, Math.round(memMb / 1024)) : inferVramFromGpuName(rawName || "");
        if (vramGb >= bestVramGb) {
          bestVramGb = vramGb;
          bestName = rawName || "NVIDIA GPU";
        }
      }
      if (bestName) {
        return {
          gpuName: bestName,
          backend: "cuda",
          vramGb: bestVramGb,
          ramGb,
          cpuThreads,
          unifiedMemory: false,
          platform,
          source: "nvidia-smi",
        };
      }
    }
  } catch {
    // nvidia-smi not available; fall through
  }

  // 2. Windows fallback via PowerShell CIM query for AMD / Intel / NVIDIA GPUs
  if (platform === "win32") {
    try {
      const { stdout } = await execFileAsync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress",
        ],
        { timeout: 5000, windowsHide: true },
      );
      const parsed = JSON.parse(stdout.trim() || "[]") as
        | { Name?: string; AdapterRAM?: number }
        | Array<{ Name?: string; AdapterRAM?: number }>;
      const gpus = Array.isArray(parsed) ? parsed : [parsed];
      const discrete = gpus.find((g) => /nvidia|geforce|rtx|gtx|radeon|rx\s*\d/i.test(g.Name ?? ""));
      const chosen = discrete ?? gpus.find((g) => Boolean(g.Name));
      if (chosen?.Name) {
        const name = chosen.Name.trim();
        const lower = name.toLowerCase();
        const isNvidia = /nvidia|geforce|rtx|gtx/.test(lower);
        const isAmd = /amd|radeon/.test(lower);
        const rawBytes = typeof chosen.AdapterRAM === "number" ? chosen.AdapterRAM : 0;
        const reportedGb = rawBytes > 0 ? Math.round(rawBytes / (1024 ** 3)) : 0;
        // Win32_VideoController.AdapterRAM is uint32 and caps at ~4 GB for >4 GB GPUs
        const vramGb =
          isNvidia || isAmd
            ? reportedGb >= 4
              ? Math.max(reportedGb, inferVramFromGpuName(name))
              : reportedGb > 0
                ? reportedGb
                : inferVramFromGpuName(name)
            : 0;
        return {
          gpuName: name,
          backend: isNvidia ? "cuda" : isAmd ? "rocm" : "cpu",
          vramGb,
          ramGb,
          cpuThreads,
          unifiedMemory: false,
          platform,
          source: "windows-cim",
        };
      }
    } catch {
      // Ignore PowerShell fallback failure
    }
  }

  return {
    gpuName: "Integrated / CPU Only",
    backend: "cpu",
    vramGb: 0,
    ramGb,
    cpuThreads,
    unifiedMemory: false,
    platform,
    source: "os-fallback",
  };
}

function createApp(allowLocalNetwork: boolean) {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({
      ok: true,
      desktopEmbedded: allowLocalNetwork,
      platform: process.platform,
      serverLocalLlmConfigured: Boolean(process.env.LOCAL_LLM_BASE_URL?.trim()),
    });
  });

  app.get("/api/desktop/hardware", async (_req: Request, res: Response) => {
    if (!allowLocalNetwork) {
      res.json({ supported: false });
      return;
    }
    try {
      const hardware = await detectDesktopHardware();
      res.json({ supported: true, hardware });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Hardware detection failed";
      res.status(500).json({ supported: false, error: message });
    }
  });

  app.post("/api/local-models/scan", async (_req: Request, res: Response) => {
    if (!allowLocalNetwork) {
      res.json({ ok: true, desktopEmbedded: false, results: [] });
      return;
    }

    const targets: Array<{ id: string; name: string; runtime: LocalRuntimeKind; baseUrl: string }> = [
      { id: "ollama-local", name: "Ollama", runtime: "ollama", baseUrl: "http://127.0.0.1:11434" },
      { id: "lmstudio-local", name: "LM Studio", runtime: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1" },
      { id: "llamacpp-local", name: "llama.cpp Server", runtime: "llamacpp", baseUrl: "http://127.0.0.1:8080/v1" },
    ];

    const results = await Promise.all(
      targets.map(async (target) => {
        const started = Date.now();
        const url = resolveUpstreamEndpoint(target.baseUrl, target.runtime, "models");
        try {
          const upstream = await fetch(url, {
            method: "GET",
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(2_500),
          });
          const latencyMs = Math.max(1, Date.now() - started);
          if (!upstream.ok) {
            return {
              ...target,
              ok: false,
              latencyMs,
              error: `HTTP ${upstream.status}`,
            };
          }
          const data = (await upstream.json()) as Record<string, unknown>;
          return {
            ...target,
            ok: true,
            latencyMs,
            data,
          };
        } catch {
          return {
            ...target,
            ok: false,
            latencyMs: Math.max(1, Date.now() - started),
            error: "Not running",
          };
        }
      }),
    );

    res.json({ ok: true, desktopEmbedded: true, results });
  });

  app.post("/api/local-models/discover", async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const runtime: LocalRuntimeKind = isValidRuntime(body?.runtime) ? body.runtime : "openai-compatible";
    const useServerDefault = body?.useServerDefault === true;
    const rawBaseUrl = useServerDefault
      ? (process.env.LOCAL_LLM_BASE_URL ?? "").trim()
      : typeof body?.baseUrl === "string"
        ? body.baseUrl.trim()
        : "";

    if (!rawBaseUrl) {
      res.status(400).json({ error: "Missing baseUrl for model discovery." });
      return;
    }

    if (!useServerDefault) {
      const check = await validateProxyTargetUrl(rawBaseUrl, allowLocalNetwork);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
    }

    const upstreamUrl = resolveUpstreamEndpoint(rawBaseUrl, runtime, "models");
    const apiKey = useServerDefault
      ? (process.env.LOCAL_LLM_API_KEY ?? "").trim()
      : typeof body?.apiKey === "string"
        ? body.apiKey.trim()
        : "";

    const headers: Record<string, string> = { Accept: "application/json" };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    try {
      const upstream = await fetch(upstreamUrl, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(12_000),
      });

      if (!upstream.ok) {
        const text = await upstream.text().catch(() => "");
        res.status(502).json({
          error: `Upstream endpoint returned HTTP ${upstream.status}${text ? `: ${text.slice(0, 200)}` : ""}`,
        });
        return;
      }

      const data = (await upstream.json()) as Record<string, unknown>;
      res.json({ ok: true, runtime, data });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to reach endpoint";
      res.status(502).json({ error: `Could not connect to endpoint: ${message}` });
    }
  });

  app.post("/api/local-models/chat", async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const runtime: LocalRuntimeKind = isValidRuntime(body?.runtime) ? body.runtime : "openai-compatible";
    const useServerDefault = body?.useServerDefault === true;
    const rawBaseUrl = useServerDefault
      ? (process.env.LOCAL_LLM_BASE_URL ?? "").trim()
      : typeof body?.baseUrl === "string"
        ? body.baseUrl.trim()
        : "";
    const model = typeof body?.model === "string" ? body.model.trim() : "";
    const messages = validateMessages(body?.messages);
    const temperature =
      typeof body?.temperature === "number" && body.temperature >= 0 && body.temperature <= 2
        ? body.temperature
        : 0.3;
    const maxTokens =
      typeof body?.maxTokens === "number" && body.maxTokens >= 16 && body.maxTokens <= 32768
        ? Math.floor(body.maxTokens)
        : 2048;
    const contextWindow =
      typeof body?.contextWindow === "number" && body.contextWindow >= 1024 && body.contextWindow <= 262144
        ? Math.floor(body.contextWindow)
        : undefined;
    const gpuLayers =
      typeof body?.gpuLayers === "number" && body.gpuLayers >= 0 && body.gpuLayers <= 512
        ? Math.floor(body.gpuLayers)
        : undefined;
    const cpuThreads =
      typeof body?.cpuThreads === "number" && body.cpuThreads >= 1 && body.cpuThreads <= 256
        ? Math.floor(body.cpuThreads)
        : undefined;

    if (!rawBaseUrl) {
      res.status(400).json({ error: "Missing endpoint URL." });
      return;
    }
    if (!model || model.length > 200) {
      res.status(400).json({ error: "Invalid or missing model ID." });
      return;
    }
    if (!messages) {
      res.status(400).json({ error: "Invalid messages payload." });
      return;
    }

    if (!useServerDefault) {
      const check = await validateProxyTargetUrl(rawBaseUrl, allowLocalNetwork);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
    }

    const upstreamUrl = resolveUpstreamEndpoint(rawBaseUrl, runtime, "chat");
    const apiKey = useServerDefault
      ? (process.env.LOCAL_LLM_API_KEY ?? "").trim()
      : typeof body?.apiKey === "string"
        ? body.apiKey.trim()
        : "";

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const ollamaOptions: Record<string, number> = {
      temperature,
      num_predict: maxTokens,
    };
    if (contextWindow !== undefined) ollamaOptions.num_ctx = contextWindow;
    if (gpuLayers !== undefined) ollamaOptions.num_gpu = gpuLayers;
    if (cpuThreads !== undefined) ollamaOptions.num_thread = cpuThreads;

    const payload =
      runtime === "ollama"
        ? {
            model,
            messages,
            stream: true,
            options: ollamaOptions,
          }
        : {
            model,
            messages,
            temperature,
            max_tokens: maxTokens,
            stream: true,
          };

    const controller = new AbortController();
    req.on("close", () => controller.abort());

    try {
      const upstream = await fetch(upstreamUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!upstream.ok || !upstream.body) {
        const text = await upstream.text().catch(() => "");
        res.status(502).json({
          error: `Model endpoint returned HTTP ${upstream.status}${text ? `: ${text.slice(0, 240)}` : ""}`,
        });
        return;
      }

      res.setHeader("Content-Type", upstream.headers.get("content-type") || "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            res.write(Buffer.from(value));
          }
        }
      } finally {
        reader.releaseLock();
        res.end();
      }
    } catch (err) {
      if (controller.signal.aborted) {
        res.end();
        return;
      }
      const message = err instanceof Error ? err.message : "Stream failed";
      if (!res.headersSent) {
        res.status(502).json({ error: `Model request failed: ${message}` });
      } else {
        res.end();
      }
    }
  });

  app.post("/api/local-models/pull", async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rawBaseUrl = typeof body?.baseUrl === "string" ? body.baseUrl.trim() : "";
    const modelName = typeof body?.name === "string" ? body.name.trim() : "";
    const apiKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : "";

    if (!rawBaseUrl) {
      res.status(400).json({ error: "Missing Ollama endpoint URL." });
      return;
    }
    if (!modelName || modelName.length > 200 || /[\s;&|<>]/.test(modelName)) {
      res.status(400).json({ error: "Invalid Ollama model name." });
      return;
    }

    const check = await validateProxyTargetUrl(rawBaseUrl, allowLocalNetwork);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const upstreamUrl = resolveUpstreamEndpoint(rawBaseUrl, "ollama", "pull");
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const controller = new AbortController();
    req.on("close", () => controller.abort());

    try {
      const upstream = await fetch(upstreamUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ name: modelName, stream: true }),
        signal: controller.signal,
      });

      if (!upstream.ok || !upstream.body) {
        const text = await upstream.text().catch(() => "");
        res.status(502).json({
          error: `Ollama pull failed with HTTP ${upstream.status}${text ? `: ${text.slice(0, 200)}` : ""}`,
        });
        return;
      }

      res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/x-ndjson");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) res.write(Buffer.from(value));
        }
      } finally {
        reader.releaseLock();
        res.end();
      }
    } catch (err) {
      if (controller.signal.aborted) {
        res.end();
        return;
      }
      const message = err instanceof Error ? err.message : "Pull failed";
      if (!res.headersSent) {
        res.status(502).json({ error: `Ollama pull failed: ${message}` });
      } else {
        res.end();
      }
    }
  });

  return app;
}

export interface StartServerOptions {
  port?: number;
  host?: string;
  distDir?: string;
  production?: boolean;
  allowLocalNetwork?: boolean;
}

export async function startServer(options: StartServerOptions = {}) {
  const allowLocalNetwork =
    options.allowLocalNetwork ?? process.env.T3_ELECTRON_EMBEDDED === "1";
  const app = createApp(allowLocalNetwork);
  const useProd = options.production ?? IS_PROD;
  const listenPort = options.port ?? PORT;
  const listenHost = options.host ?? "0.0.0.0";
  const staticDistDir = options.distDir ?? path.resolve(__dirname, "dist");

  if (!useProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(staticDistDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(staticDistDir, "index.html"));
    });
  }

  return new Promise<{ server: import("node:http").Server; port: number; close: () => Promise<void> }>(
    (resolve, reject) => {
      const server = app.listen(listenPort, listenHost, () => {
        const addr = server.address();
        const actualPort = typeof addr === "object" && addr ? addr.port : listenPort;
        console.log(`T3 Code server listening on http://${listenHost}:${actualPort}`);
        resolve({
          server,
          port: actualPort,
          close: () =>
            new Promise<void>((resClose, rejClose) => {
              server.close((err) => (err ? rejClose(err) : resClose()));
            }),
        });
      });
      server.on("error", reject);
    },
  );
}

if (process.env.T3_ELECTRON_EMBEDDED !== "1") {
  startServer().catch((err) => {
    console.error("Failed to start T3 Code server:", err);
    process.exit(1);
  });
}
