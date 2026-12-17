import type { ActiveModelSelection, LocalProviderConfig, WorkspaceThread } from "../types.ts";

export const DEFAULT_CODING_SYSTEM_PROMPT =
  "You are T3 Code, a concise, pragmatic software engineering agent running on a local model. Give direct answers, concrete TypeScript/code changes, and clear verification steps. Use markdown code blocks with filenames when proposing edits.";

export const INITIAL_LOCAL_PROVIDERS: LocalProviderConfig[] = [
  {
    id: "ollama-local",
    name: "Ollama",
    runtime: "ollama",
    baseUrl: "http://localhost:11434",
    connectionMode: "browser-direct",
    enabled: true,
    temperature: 0.25,
    maxTokens: 4096,
    systemPrompt: DEFAULT_CODING_SYSTEM_PROMPT,
    status: "idle",
    models: [
      {
        id: "qwen2.5-coder:32b",
        name: "qwen2.5-coder:32b",
        contextWindow: 32768,
        parameterSize: "32.8B",
        quantization: "Q4_K_M",
        family: "qwen2",
      },
      {
        id: "deepseek-r1:14b",
        name: "deepseek-r1:14b",
        contextWindow: 65536,
        parameterSize: "14.8B",
        quantization: "Q4_K_M",
        family: "deepseek",
      },
      {
        id: "llama3.3:8b",
        name: "llama3.3:8b",
        contextWindow: 131072,
        parameterSize: "8.0B",
        quantization: "Q8_0",
        family: "llama",
      },
      {
        id: "codestral:22b",
        name: "codestral:22b",
        contextWindow: 32768,
        parameterSize: "22.2B",
        quantization: "Q4_K_M",
        family: "mistral",
      },
    ],
  },
  {
    id: "lmstudio-local",
    name: "LM Studio",
    runtime: "lmstudio",
    baseUrl: "http://localhost:1234/v1",
    connectionMode: "browser-direct",
    enabled: true,
    temperature: 0.25,
    maxTokens: 4096,
    systemPrompt: DEFAULT_CODING_SYSTEM_PROMPT,
    status: "idle",
    models: [
      {
        id: "qwen2.5-coder-14b-instruct",
        name: "qwen2.5-coder-14b-instruct",
        contextWindow: 32768,
        parameterSize: "14B",
        quantization: "MLX 4-bit",
        family: "qwen2",
      },
      {
        id: "gemma-3-27b-it",
        name: "gemma-3-27b-it",
        contextWindow: 131072,
        parameterSize: "27B",
        quantization: "Q4_K_M",
        family: "gemma3",
      },
    ],
  },
  {
    id: "llamacpp-local",
    name: "llama.cpp Server",
    runtime: "llamacpp",
    baseUrl: "http://localhost:8080/v1",
    connectionMode: "browser-direct",
    enabled: true,
    temperature: 0.2,
    maxTokens: 4096,
    systemPrompt: DEFAULT_CODING_SYSTEM_PROMPT,
    status: "idle",
    models: [
      {
        id: "local-gguf",
        name: "local-gguf",
        contextWindow: 32768,
        parameterSize: "GGUF",
        quantization: "Q4_K_M",
        family: "llama.cpp",
      },
    ],
  },
  {
    id: "custom-openai",
    name: "Remote GPU (vLLM / Tunnel)",
    runtime: "openai-compatible",
    baseUrl: "https://llm.your-tailnet.example.com/v1",
    connectionMode: "server-proxy",
    enabled: false,
    temperature: 0.2,
    maxTokens: 4096,
    systemPrompt: DEFAULT_CODING_SYSTEM_PROMPT,
    status: "idle",
    models: [
      {
        id: "Qwen/Qwen2.5-Coder-32B-Instruct",
        name: "Qwen2.5-Coder-32B-Instruct",
        contextWindow: 65536,
        parameterSize: "32B",
        quantization: "FP8",
        family: "vllm",
      },
    ],
  },
];

export const DEFAULT_ACTIVE_MODEL: ActiveModelSelection = {
  kind: "local",
  providerId: "ollama-local",
  providerName: "Ollama",
  runtime: "ollama",
  modelId: "qwen2.5-coder:32b",
  modelLabel: "qwen2.5-coder:32b",
  effort: "Medium",
};

export const INITIAL_THREADS: WorkspaceThread[] = [
  {
    id: "thread-offline-sync",
    projectCode: "HR",
    projectName: "harbor",
    projectAccent: "#38bdf8",
    title: "Sync offline edits on reconnect",
    branch: "feat/offline-sync",
    environmentName: "BeeBox",
    status: "active",
    updatedAtLabel: "24m",
    providerBadge: "local",
    changedFiles: [
      {
        path: "src/sync/queue.ts",
        additions: 46,
        deletions: 0,
        diff: `@@ -0,0 +1,46 @@
+export interface QueuedEdit {
+  id: string;
+  noteId: string;
+  payload: string;
+  updatedAt: number;
+}
+
+const STORE_NAME = "offline_edits";
+
+export async function enqueueEdit(db: IDBDatabase, edit: QueuedEdit): Promise<void> {
+  return new Promise((resolve, reject) => {
+    const tx = db.transaction(STORE_NAME, "readwrite");
+    tx.objectStore(STORE_NAME).put(edit);
+    tx.oncomplete = () => resolve();
+    tx.onerror = () => reject(tx.error);
+  });
+}
+
+export async function drainQueue(
+  db: IDBDatabase,
+  send: (edit: QueuedEdit) => Promise<void>,
+): Promise<number> {
+  const items = await listQueuedEdits(db);
+  let flushed = 0;
+  for (const item of items) {
+    await send(item);
+    await removeQueuedEdit(db, item.id);
+    flushed += 1;
+  }
+  return flushed;
+}`,
      },
      {
        path: "src/sync/reconnect.ts",
        additions: 19,
        deletions: 2,
        diff: `@@ -14,8 +14,25 @@ export function attachSyncLifecycle(db: IDBDatabase) {
-  window.addEventListener("online", () => {
-    refreshNotes();
-  });
+  let draining = false;
+  const flush = async () => {
+    if (draining || !navigator.onLine) return;
+    draining = true;
+    try {
+      await drainQueue(db, pushEditWithTimestamp);
+      await refreshNotes();
+    } finally {
+      draining = false;
+    }
+  };
+
+  window.addEventListener("online", flush);
+  void flush();
 }`,
      },
      {
        path: "src/sync/queue.test.ts",
        additions: 6,
        deletions: 0,
        diff: `@@ -38,3 +38,9 @@ describe("offline edit queue", () => {
   it("replays queued edits oldest first", async () => {
     expect(sentOrder).toEqual(["edit-1", "edit-2", "edit-3"]);
   });
+
+  it("stops draining on first failure and preserves remaining edits", async () => {
+    await expect(drainQueue(db, failingSender)).rejects.toThrow("503");
+    expect(await listQueuedEdits(db)).toHaveLength(2);
+  });
 });`,
      },
    ],
    scripts: [
      { id: "s1", name: "Unit tests", command: "npm test -- src/sync", status: "passed", lastOutput: "14 passed in 412ms" },
      { id: "s2", name: "Typecheck", command: "npm run lint", status: "passed", lastOutput: "0 errors" },
    ],
    messages: [
      {
        id: "m1",
        role: "user",
        timestamp: "10:42 PM",
        content:
          "Notes typed offline are lost on reload. Queue edits locally and sync them when we reconnect.",
      },
      {
        id: "m2",
        role: "assistant",
        timestamp: "10:44 PM",
        modelLabel: "qwen2.5-coder:32b",
        providerKind: "local",
        workedFor: "2m 14s",
        tokensPerSec: 42.6,
        thinkingText:
          "Inspecting the existing note persistence layer. Notes currently fire a direct PATCH on blur without durable storage. Wrapping writes through an IndexedDB queue in src/sync/queue.ts guarantees reload survival, and wiring navigator.onLine in reconnect.ts ensures oldest-first replay without duplicating in-flight flushes.",
        toolTrace: [
          { id: "t1", kind: "read", label: "Read src/sync/reconnect.ts", status: "done" },
          { id: "t2", kind: "edit", label: "Created src/sync/queue.ts (+46)", status: "done" },
          { id: "t3", kind: "edit", label: "Updated src/sync/reconnect.ts (+19 -2)", status: "done" },
          { id: "t4", kind: "command", label: "Ran npm test -- src/sync", detail: "14 passed", status: "done" },
        ],
        content: `Offline edits now survive a reload and sync when the connection returns.

- **Queue first.** Every edit is written to IndexedDB before it is sent, in \`src/sync/queue.ts\`.
- **Replay in order.** On reconnect the queue drains oldest first and stops at the first failure.
- **Conflicts.** Last write wins per note. The server timestamp breaks ties.

I tested it by hand too: typed with the network off, reloaded, went back online, and the note saved. Want me to open a pull request?`,
        checks: [
          { check: "Unit tests", result: "14 passed", ok: true },
          { check: "Typecheck", result: "Clean", ok: true },
          { check: "Bundle size", result: "+1.2 kB", ok: true },
        ],
        changedFiles: [
          { path: "src/sync/queue.ts", additions: 46, deletions: 0, diff: "" },
          { path: "src/sync/reconnect.ts", additions: 19, deletions: 2, diff: "" },
          { path: "src/sync/queue.test.ts", additions: 6, deletions: 0, diff: "" },
        ],
      },
    ],
  },
  {
    id: "thread-rate-limit",
    projectCode: "HA",
    projectName: "harbor-api",
    projectAccent: "#a78bfa",
    title: "Rate limit the public search endpoint",
    branch: "feat/search-rate-limit",
    environmentName: "BeeBox",
    status: "approval",
    updatedAtLabel: "11m",
    providerBadge: "local",
    changedFiles: [
      {
        path: "src/middleware/rateLimit.ts",
        additions: 54,
        deletions: 0,
        diff: `@@ -0,0 +1,54 @@
+export interface SlidingWindowConfig {
+  limit: number;
+  windowMs: number;
+}
+
+export function createRateLimiter({ limit, windowMs }: SlidingWindowConfig) {
+  const buckets = new Map<string, number[]>();
+  return (apiKey: string, now = Date.now()) => {
+    const cutoff = now - windowMs;
+    const hits = (buckets.get(apiKey) ?? []).filter((ts) => ts > cutoff);
+    if (hits.length >= limit) {
+      return { allowed: false, remaining: 0, retryAfterMs: hits[0] + windowMs - now };
+    }
+    hits.push(now);
+    buckets.set(apiKey, hits);
+    return { allowed: true, remaining: limit - hits.length, retryAfterMs: 0 };
+  };
+}`,
      },
      {
        path: "src/routes/search.ts",
        additions: 14,
        deletions: 1,
        diff: `@@ -8,7 +8,20 @@ export function registerSearchRoutes(app: Express) {
-  app.get("/v1/search", handleSearch);
+  const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
+  app.get("/v1/search", (req, res, next) => {
+    const key = req.header("x-api-key") ?? req.ip ?? "anonymous";
+    const verdict = limiter(key);
+    if (!verdict.allowed) {
+      res.setHeader("Retry-After", Math.ceil(verdict.retryAfterMs / 1000));
+      return res.status(429).json({ error: "Rate limit exceeded" });
+    }
+    return handleSearch(req, res, next);
+  });
 }`,
      },
    ],
    scripts: [
      { id: "s3", name: "API integration tests", command: "npm test -- search", status: "idle" },
    ],
    messages: [
      {
        id: "m-rl-1",
        role: "user",
        timestamp: "11:08 PM",
        content: "Add a rate limit to the public search endpoint. 60 requests per minute per API key.",
      },
      {
        id: "m-rl-2",
        role: "assistant",
        timestamp: "11:09 PM",
        modelLabel: "deepseek-r1:14b",
        providerKind: "local",
        workedFor: "48s",
        tokensPerSec: 58.1,
        toolTrace: [
          { id: "tr1", kind: "read", label: "Read src/routes/search.ts", status: "done" },
          { id: "tr2", kind: "edit", label: "Created src/middleware/rateLimit.ts (+54)", status: "done" },
          { id: "tr3", kind: "command", label: "Waiting on pnpm db:migrate", status: "pending" },
        ],
        content:
          "Search has no limit today. I added a sliding window of 60 requests per minute per API key in `src/middleware/rateLimit.ts` and wired it into `src/routes/search.ts`. The persistent counters need a new table, so I have to run the migration.",
        approval: {
          id: "appr-migrate-1",
          kind: "command",
          command: "pnpm db:migrate",
          description: "Apply migration 0042_search_rate_limits.sql against local dev database",
          status: "pending",
        },
      },
    ],
  },
  {
    id: "thread-local-adapter",
    projectCode: "HR",
    projectName: "harbor",
    projectAccent: "#38bdf8",
    title: "Add local model provider adapter (Ollama + LM Studio)",
    branch: "feat/local-models",
    environmentName: "Local Runtime",
    status: "done",
    updatedAtLabel: "41m",
    providerBadge: "local",
    changedFiles: [
      {
        path: "src/providers/localAdapter.ts",
        additions: 62,
        deletions: 4,
        diff: `@@ -1,4 +1,62 @@
-export type ProviderKind = "anthropic" | "openai";
+export type ProviderKind = "anthropic" | "openai" | "ollama" | "lmstudio" | "llamacpp" | "openai-compatible";
+
+export interface LocalProviderEndpoint {
+  id: string;
+  runtime: Exclude<ProviderKind, "anthropic" | "openai">;
+  baseUrl: string;
+  contextWindow: number;
+}
+
+export async function discoverModels(endpoint: LocalProviderEndpoint): Promise<string[]> {
+  const path = endpoint.runtime === "ollama" ? "/api/tags" : "/v1/models";
+  const response = await fetch(\`\${endpoint.baseUrl.replace(/\\/+$/, "")}\${path}\`);
+  if (!response.ok) throw new Error(\`HTTP \${response.status}\`);
+  const json = await response.json();
+  if (endpoint.runtime === "ollama") {
+    return (json.models ?? []).map((m: { name: string }) => m.name);
+  }
+  return (json.data ?? []).map((m: { id: string }) => m.id);
+}`,
      },
    ],
    scripts: [
      { id: "s4", name: "Provider tests", command: "npm test -- localAdapter", status: "passed", lastOutput: "9 passed in 190ms" },
    ],
    messages: [
      {
        id: "m-loc-1",
        role: "user",
        timestamp: "10:15 PM",
        content: "Wire up local model discovery and streaming so we can run Ollama, LM Studio, and llama.cpp directly from T3 Code.",
      },
      {
        id: "m-loc-2",
        role: "assistant",
        timestamp: "10:17 PM",
        modelLabel: "qwen2.5-coder:32b",
        providerKind: "local",
        workedFor: "1m 08s",
        tokensPerSec: 44.2,
        content: `Local model support is wired up across discovery, model selection, and streaming completions.

- **Auto-discovery.** Queries \`/api/tags\` on Ollama and \`/v1/models\` on LM Studio, llama.cpp, and vLLM servers.
- **Direct browser & proxy routing.** Uses direct browser fetch for \`localhost\` daemons on your machine, and an authenticated server proxy for remote HTTPS endpoints.
- **Reasoning traces.** Parses \`<think>\` blocks and \`reasoning_content\` deltas into collapsible thinking traces automatically.

Open **Local Models** in the sidebar or model picker to connect your local daemon and select a model.`,
        checks: [
          { check: "Ollama NDJSON stream", result: "Verified", ok: true },
          { check: "OpenAI SSE stream", result: "Verified", ok: true },
          { check: "Typecheck", result: "Clean", ok: true },
        ],
      },
    ],
  },
  {
    id: "thread-quickstart",
    projectCode: "FS",
    projectName: "fieldnotes",
    projectAccent: "#34d399",
    title: "Rewrite the quickstart guide",
    branch: "docs/quickstart",
    environmentName: "BeeBox",
    status: "done",
    updatedAtLabel: "2h",
    providerBadge: "replay",
    changedFiles: [
      {
        path: "docs/quickstart.md",
        additions: 28,
        deletions: 19,
        diff: `@@ -1,6 +1,12 @@
-# Quickstart
+# Quickstart with Local or Cloud Models
+
+1. Start Ollama locally with CORS enabled:
+   \`\`\`bash
+   OLLAMA_ORIGINS="*" ollama serve
+   \`\`\`
+2. Pull a coding model such as \`qwen2.5-coder:32b\`.
+3. Open T3 Code → Local Models and click **Test & Discover**.`,
      },
    ],
    scripts: [],
    messages: [
      {
        id: "m-qs-1",
        role: "user",
        timestamp: "8:50 PM",
        content: "Tighten the quickstart guide so new developers can boot with a local model in under two minutes.",
      },
      {
        id: "m-qs-2",
        role: "assistant",
        timestamp: "8:51 PM",
        modelLabel: "Replay · showcase",
        providerKind: "replay",
        workedFor: "36s",
        content:
          "Trimmed `docs/quickstart.md` down to three concrete setup steps covering Ollama, LM Studio, and `llama-server`, removing redundant environment variable prose.",
      },
    ],
  },
];
