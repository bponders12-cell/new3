export type LocalRuntimeKind = "ollama" | "lmstudio" | "llamacpp" | "openai-compatible";

export type ConnectionMode = "browser-direct" | "server-proxy";

export interface LocalModelEntry {
  id: string;
  name: string;
  contextWindow: number;
  parameterSize?: string;
  quantization?: string;
  family?: string;
  sizeBytes?: number;
  discovered?: boolean;
}

export type GpuBackend = "cuda" | "metal" | "rocm" | "cpu";

export type KvCacheQuant = "f16" | "q8_0" | "q4_0";

export interface HardwareProfile {
  gpuName: string;
  backend: GpuBackend;
  vramGb: number;
  ramGb: number;
  cpuThreads: number;
  unifiedMemory: boolean;
  detectedAutomatically?: boolean;
}

export interface LocalProviderConfig {
  id: string;
  name: string;
  runtime: LocalRuntimeKind;
  baseUrl: string;
  connectionMode: ConnectionMode;
  enabled: boolean;
  temperature: number;
  maxTokens: number;
  contextWindow?: number;
  gpuLayers?: number; // -1 = all layers on GPU, 0 = CPU only, >0 = partial offload
  cpuThreads?: number;
  kvCacheQuant?: KvCacheQuant;
  systemPrompt: string;
  models: LocalModelEntry[];
  status: "idle" | "checking" | "connected" | "error";
  lastCheckedAt?: string;
  lastLatencyMs?: number;
  lastError?: string;
}

export interface ActiveModelSelection {
  kind: "local" | "replay";
  providerId: string;
  providerName: string;
  runtime?: LocalRuntimeKind;
  modelId: string;
  modelLabel: string;
  effort: "Low" | "Medium" | "High";
}

export interface ToolTraceItem {
  id: string;
  kind: "read" | "edit" | "command" | "search" | "thinking";
  label: string;
  detail?: string;
  status: "done" | "running" | "pending";
}

export interface CheckRow {
  check: string;
  result: string;
  ok: boolean;
}

export interface ApprovalRequest {
  id: string;
  kind: "command" | "write";
  command: string;
  description?: string;
  status: "pending" | "allowed-once" | "allowed-session" | "declined";
}

export interface ChangedFile {
  path: string;
  additions: number;
  deletions: number;
  diff: string;
}

export interface ThreadMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  modelLabel?: string;
  providerKind?: "local" | "replay";
  workedFor?: string;
  tokensPerSec?: number;
  thinkingText?: string;
  toolTrace?: ToolTraceItem[];
  checks?: CheckRow[];
  approval?: ApprovalRequest;
  changedFiles?: ChangedFile[];
  errorBanner?: {
    message: string;
    hint?: string;
    canRetryReplay?: boolean;
  };
  isStreaming?: boolean;
}

export interface ProjectScript {
  id: string;
  name: string;
  command: string;
  lastOutput?: string;
  status?: "idle" | "running" | "passed";
}

export interface WorkspaceThread {
  id: string;
  projectCode: string;
  projectName: string;
  projectAccent: string;
  title: string;
  branch: string;
  environmentName: string;
  status: "active" | "approval" | "done" | "settled";
  updatedAtLabel: string;
  providerBadge: "local" | "replay";
  messages: ThreadMessage[];
  changedFiles: ChangedFile[];
  scripts: ProjectScript[];
}
