import type {
  GpuBackend,
  HardwareProfile,
  KvCacheQuant,
  LocalModelEntry,
  LocalRuntimeKind,
} from "../types.ts";

export interface HardwarePreset {
  id: string;
  label: string;
  profile: HardwareProfile;
}

export const HARDWARE_PRESETS: HardwarePreset[] = [
  {
    id: "rtx-4090",
    label: "NVIDIA RTX 4090 (24 GB)",
    profile: {
      gpuName: "NVIDIA GeForce RTX 4090",
      backend: "cuda",
      vramGb: 24,
      ramGb: 64,
      cpuThreads: 16,
      unifiedMemory: false,
    },
  },
  {
    id: "rtx-4080-16",
    label: "NVIDIA RTX 4080 / 4070 Ti Super (16 GB)",
    profile: {
      gpuName: "NVIDIA GeForce RTX 4080",
      backend: "cuda",
      vramGb: 16,
      ramGb: 32,
      cpuThreads: 16,
      unifiedMemory: false,
    },
  },
  {
    id: "rtx-4070-12",
    label: "NVIDIA RTX 4070 / 3060 (12 GB)",
    profile: {
      gpuName: "NVIDIA GeForce RTX 4070",
      backend: "cuda",
      vramGb: 12,
      ramGb: 32,
      cpuThreads: 12,
      unifiedMemory: false,
    },
  },
  {
    id: "rtx-4060-8",
    label: "NVIDIA RTX 4060 / 3070 (8 GB)",
    profile: {
      gpuName: "NVIDIA GeForce RTX 4060",
      backend: "cuda",
      vramGb: 8,
      ramGb: 16,
      cpuThreads: 12,
      unifiedMemory: false,
    },
  },
  {
    id: "apple-m4-max-64",
    label: "Apple M3/M4 Max (64 GB Unified)",
    profile: {
      gpuName: "Apple M4 Max",
      backend: "metal",
      vramGb: 64,
      ramGb: 64,
      cpuThreads: 16,
      unifiedMemory: true,
    },
  },
  {
    id: "apple-m3-pro-36",
    label: "Apple M3/M4 Pro (32–36 GB Unified)",
    profile: {
      gpuName: "Apple M3 Pro",
      backend: "metal",
      vramGb: 36,
      ramGb: 36,
      cpuThreads: 12,
      unifiedMemory: true,
    },
  },
  {
    id: "apple-m-16",
    label: "Apple M1/M2/M3/M4 (16 GB Unified)",
    profile: {
      gpuName: "Apple Silicon (16 GB)",
      backend: "metal",
      vramGb: 16,
      ramGb: 16,
      cpuThreads: 10,
      unifiedMemory: true,
    },
  },
  {
    id: "rx-7900-xtx",
    label: "AMD Radeon RX 7900 XTX (24 GB)",
    profile: {
      gpuName: "AMD Radeon RX 7900 XTX",
      backend: "rocm",
      vramGb: 24,
      ramGb: 32,
      cpuThreads: 16,
      unifiedMemory: false,
    },
  },
  {
    id: "cpu-only",
    label: "CPU Only / Integrated GPU (16 GB RAM)",
    profile: {
      gpuName: "Integrated / CPU Only",
      backend: "cpu",
      vramGb: 0,
      ramGb: 16,
      cpuThreads: 8,
      unifiedMemory: false,
    },
  },
];

export const DEFAULT_HARDWARE_PROFILE: HardwareProfile = HARDWARE_PRESETS[2].profile;

export type FitTier = "optimal" | "tight" | "hybrid" | "too-large";

export interface ModelRecommendation {
  fitTier: FitTier;
  fitLabel: string;
  summary: string;
  estimatedParamsB: number;
  modelCategory: "coding" | "reasoning" | "general";
  recommendedQuant: string;
  recommendedContextWindow: number;
  recommendedTemperature: number;
  recommendedMaxTokens: number;
  recommendedGpuLayers: number; // -1 = full GPU offload
  recommendedGpuLayersLabel: string;
  recommendedCpuThreads: number;
  recommendedKvCacheQuant: KvCacheQuant;
  estimatedWeightsGb: number;
  estimatedKvGb: number;
  estimatedTotalGb: number;
  usableVramGb: number;
  estimatedTokPerSec: string;
  launchCommand: string;
  tips: string[];
}

function inferGpuSpecFromRenderer(renderer: string): {
  gpuName: string;
  backend: GpuBackend;
  vramGb: number;
  unifiedMemory: boolean;
} {
  const cleaned = renderer
    .replace(/^ANGLE\s*\([^,]+,\s*/i, "")
    .replace(/\s*Direct3D.*$/i, "")
    .replace(/\s*\(0x[0-9a-f]+\).*$/i, "")
    .replace(/\)$/, "")
    .trim();
  const lower = cleaned.toLowerCase();

  if (lower.includes("apple")) {
    const isMax = lower.includes("max");
    const isUltra = lower.includes("ultra");
    const isPro = lower.includes("pro");
    return {
      gpuName: cleaned || "Apple Silicon",
      backend: "metal",
      vramGb: isUltra ? 128 : isMax ? 64 : isPro ? 36 : 16,
      unifiedMemory: true,
    };
  }

  if (lower.includes("nvidia") || lower.includes("geforce") || lower.includes("rtx") || lower.includes("gtx")) {
    let vram = 8;
    if (/5090/.test(lower)) vram = 32;
    else if (/4090|3090|a5000|a6000/.test(lower)) vram = 24;
    else if (/5080|4080|4070\s*ti\s*super|4060\s*ti\s*16/.test(lower)) vram = 16;
    else if (/4070|3080\s*ti|3060(?!\s*ti)|5070/.test(lower)) vram = 12;
    else if (/3080/.test(lower)) vram = 10;
    else if (/4060|3070|3060\s*ti|2080|2070/.test(lower)) vram = 8;
    else if (/3050|2060|1660/.test(lower)) vram = 6;
    return { gpuName: cleaned, backend: "cuda", vramGb: vram, unifiedMemory: false };
  }

  if (lower.includes("amd") || lower.includes("radeon")) {
    let vram = 8;
    if (/7900\s*xtx/.test(lower)) vram = 24;
    else if (/7900\s*xt/.test(lower)) vram = 20;
    else if (/7900\s*gre|7800\s*xt|6900|6800|9070/.test(lower)) vram = 16;
    else if (/7700|6700|6750/.test(lower)) vram = 12;
    return { gpuName: cleaned, backend: "rocm", vramGb: vram, unifiedMemory: false };
  }

  return {
    gpuName: cleaned || "Integrated / CPU Only",
    backend: "cpu",
    vramGb: 0,
    unifiedMemory: false,
  };
}

export function detectBrowserHardware(): HardwareProfile {
  const threads =
    typeof navigator !== "undefined" && typeof navigator.hardwareConcurrency === "number"
      ? Math.max(2, navigator.hardwareConcurrency)
      : 8;

  const navWithMem = typeof navigator !== "undefined"
    ? (navigator as Navigator & { deviceMemory?: number })
    : undefined;
  // Browsers cap navigator.deviceMemory at 8 GB for privacy, so use a realistic minimum floor
  const browserMem = navWithMem?.deviceMemory;

  let renderer = "";
  if (typeof document !== "undefined") {
    try {
      const canvas = document.createElement("canvas");
      const gl =
        canvas.getContext("webgl2") ||
        canvas.getContext("webgl") ||
        canvas.getContext("experimental-webgl");
      if (gl && "getExtension" in gl) {
        const webgl = gl as WebGLRenderingContext;
        const dbg = webgl.getExtension("WEBGL_debug_renderer_info");
        if (dbg) {
          renderer = String(webgl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "");
        }
      }
    } catch {
      // Ignore WebGL unavailability
    }
  }

  const inferred = inferGpuSpecFromRenderer(renderer);
  const ramGb = inferred.unifiedMemory
    ? inferred.vramGb
    : browserMem && browserMem >= 8
      ? Math.max(16, inferred.vramGb >= 16 ? 32 : 16)
      : 16;

  return {
    gpuName: inferred.gpuName,
    backend: inferred.backend,
    vramGb: inferred.vramGb,
    ramGb,
    cpuThreads: threads,
    unifiedMemory: inferred.unifiedMemory,
    detectedAutomatically: true,
  };
}

export function parseModelParamsB(model: LocalModelEntry): number {
  const candidates = [model.parameterSize, model.id, model.name].filter(Boolean).join(" ");

  // Handle MoE notation like 8x7b or 8x22b
  const moeMatch = candidates.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*b/i);
  if (moeMatch) {
    return Number(moeMatch[1]) * Number(moeMatch[2]) * 0.85;
  }

  const paramMatch = candidates.match(/(\d+(?:\.\d+)?)\s*b\b/i);
  if (paramMatch) {
    return Math.max(0.5, Number(paramMatch[1]));
  }

  if (model.sizeBytes && model.sizeBytes > 0) {
    // Assume ~Q4_K_M (~0.62 GB per billion params) if size is known
    return Math.max(1, Number((model.sizeBytes / 1e9 / 0.62).toFixed(1)));
  }

  return 14;
}

function detectModelCategory(model: LocalModelEntry): "coding" | "reasoning" | "general" {
  const id = `${model.id} ${model.name} ${model.family ?? ""}`.toLowerCase();
  if (/(r1|qwq|reason|think|o1|o3)/.test(id)) return "reasoning";
  if (/(coder|codestral|starcoder|devstral|codegemma|codellama|qwen2\.5-coder)/.test(id)) {
    return "coding";
  }
  return "general";
}

function bitsPerWeightForQuant(quant?: string): number {
  const q = (quant ?? "Q4_K_M").toUpperCase();
  if (q.includes("FP16") || q.includes("F16")) return 16;
  if (q.includes("FP8") || q.includes("Q8")) return 8.5;
  if (q.includes("Q6")) return 6.6;
  if (q.includes("Q5")) return 5.7;
  if (q.includes("Q4") || q.includes("4-BIT")) return 4.85;
  if (q.includes("Q3")) return 3.9;
  if (q.includes("Q2")) return 3.0;
  return 4.85;
}

function estimateKvCacheGb(paramsB: number, ctx: number, kvQuant: KvCacheQuant): number {
  // Approximate GQA KV cache memory per 1k tokens across modern 7B–70B models
  const baseGbPer1kF16 =
    paramsB >= 60 ? 0.32 : paramsB >= 28 ? 0.25 : paramsB >= 12 ? 0.19 : 0.12;
  const quantMultiplier = kvQuant === "f16" ? 1 : kvQuant === "q8_0" ? 0.55 : 0.32;
  return (ctx / 1024) * baseGbPer1kF16 * quantMultiplier;
}

function estimateLayerCount(paramsB: number): number {
  if (paramsB >= 65) return 80;
  if (paramsB >= 28) return 64;
  if (paramsB >= 20) return 56;
  if (paramsB >= 12) return 48;
  return 32;
}

function estimateBandwidthGbS(profile: HardwareProfile): number {
  const lower = profile.gpuName.toLowerCase();
  if (profile.backend === "cpu" || profile.vramGb <= 0) return 45;
  if (profile.backend === "metal") {
    if (lower.includes("ultra")) return 800;
    if (lower.includes("max")) return 400;
    if (lower.includes("pro")) return 200;
    return 100;
  }
  if (/5090/.test(lower)) return 1792;
  if (/4090|3090|7900\s*xtx/.test(lower)) return 960;
  if (/5080|4080|7900\s*xt/.test(lower)) return 720;
  if (/4070|3080|7800/.test(lower)) return 504;
  if (/4060|3060|3070/.test(lower)) return 320;
  return profile.vramGb >= 24 ? 850 : profile.vramGb >= 16 ? 600 : 340;
}

export function getModelRecommendation(
  hardware: HardwareProfile,
  model: LocalModelEntry,
  runtime: LocalRuntimeKind,
): ModelRecommendation {
  const paramsB = parseModelParamsB(model);
  const category = detectModelCategory(model);
  const totalLayers = estimateLayerCount(paramsB);

  // Reserve OS / display overhead on VRAM or ~25% on Apple unified memory
  const usableVramGb = hardware.unifiedMemory
    ? Math.max(0, hardware.vramGb * 0.75)
    : hardware.vramGb > 0
      ? Math.max(0, hardware.vramGb - (hardware.vramGb >= 16 ? 1.5 : 1.0))
      : 0;
  const usableSystemRamGb = Math.max(2, hardware.ramGb - 4);

  // Pick optimal quantization for this hardware
  const quantOptions =
    hardware.backend === "metal"
      ? [
          { name: "Q8_0", bpw: 8.5 },
          { name: "Q6_K", bpw: 6.6 },
          { name: "Q5_K_M", bpw: 5.7 },
          { name: "MLX 4-bit / Q4_K_M", bpw: 4.85 },
          { name: "Q3_K_M", bpw: 3.9 },
        ]
      : [
          { name: "Q8_0", bpw: 8.5 },
          { name: "Q6_K", bpw: 6.6 },
          { name: "Q5_K_M", bpw: 5.7 },
          { name: "Q4_K_M", bpw: 4.85 },
          { name: "Q3_K_M", bpw: 3.9 },
        ];

  const existingBpw = model.quantization ? bitsPerWeightForQuant(model.quantization) : undefined;
  const knownWeightsGb =
    model.sizeBytes && model.sizeBytes > 0
      ? model.sizeBytes / 1e9
      : existingBpw
        ? (paramsB * existingBpw) / 8 * 1.08
        : undefined;

  let chosenQuant = model.quantization || "Q4_K_M";
  let weightsGb = knownWeightsGb ?? (paramsB * 4.85) / 8 * 1.08;

  if (!model.discovered) {
    // Choose highest quality quant that still leaves >= 2.2 GB for KV cache in VRAM
    const bestFit = quantOptions.find((q) => (paramsB * q.bpw) / 8 * 1.08 + 2.2 <= usableVramGb);
    if (bestFit) {
      chosenQuant = bestFit.name;
      weightsGb = ((paramsB * bestFit.bpw) / 8) * 1.08;
    } else {
      chosenQuant = hardware.backend === "metal" ? "MLX 4-bit / Q4_K_M" : "Q4_K_M";
      weightsGb = ((paramsB * 4.85) / 8) * 1.08;
    }
  }

  // Pick context window & KV cache quantization based on remaining VRAM
  const ctxCandidates = [65536, 32768, 16384, 8192, 4096].filter(
    (c) => c <= Math.max(4096, model.contextWindow || 32768),
  );
  if (ctxCandidates.length === 0) ctxCandidates.push(4096);

  let recommendedCtx = 4096;
  let kvQuant: KvCacheQuant = "f16";
  let kvGb = estimateKvCacheGb(paramsB, recommendedCtx, kvQuant);
  let fitTier: FitTier = "optimal";
  let gpuLayers = -1;
  let gpuLayersLabel = `All (${totalLayers}/${totalLayers} GPU)`;

  const vramRoom = usableVramGb - weightsGb;

  if (hardware.backend === "cpu" || usableVramGb <= 0) {
    gpuLayers = 0;
    gpuLayersLabel = "0 (CPU only)";
    const ramRoom = usableSystemRamGb - weightsGb;
    if (ramRoom >= 2.5) {
      fitTier = "hybrid";
      recommendedCtx = ramRoom >= 6 ? 16384 : 8192;
      kvQuant = "q8_0";
      kvGb = estimateKvCacheGb(paramsB, recommendedCtx, kvQuant);
    } else {
      fitTier = "too-large";
      recommendedCtx = 4096;
      kvQuant = "q4_0";
      kvGb = estimateKvCacheGb(paramsB, recommendedCtx, kvQuant);
    }
  } else if (vramRoom >= 1.2) {
    // Full GPU offload fits! Try f16 first, then q8_0 for larger context
    let matched = false;
    for (const ctx of ctxCandidates) {
      const needF16 = estimateKvCacheGb(paramsB, ctx, "f16");
      if (needF16 <= vramRoom) {
        recommendedCtx = ctx;
        kvQuant = "f16";
        kvGb = needF16;
        fitTier = "optimal";
        matched = true;
        break;
      }
      const needQ8 = estimateKvCacheGb(paramsB, ctx, "q8_0");
      if (needQ8 <= vramRoom) {
        recommendedCtx = ctx;
        kvQuant = "q8_0";
        kvGb = needQ8;
        fitTier = vramRoom < 3 ? "tight" : "optimal";
        matched = true;
        break;
      }
    }
    if (!matched) {
      recommendedCtx = 4096;
      kvQuant = "q4_0";
      kvGb = estimateKvCacheGb(paramsB, recommendedCtx, kvQuant);
      fitTier = "tight";
    }
  } else if (!hardware.unifiedMemory && usableVramGb + usableSystemRamGb >= weightsGb + 2.0) {
    // Partial GPU + System RAM hybrid offload
    fitTier = "hybrid";
    const offloadRatio = Math.max(0.15, Math.min(0.85, (usableVramGb - 1.2) / Math.max(1, weightsGb)));
    gpuLayers = Math.max(1, Math.floor(totalLayers * offloadRatio));
    gpuLayersLabel = `${gpuLayers}/${totalLayers} layers on GPU`;
    recommendedCtx = 8192;
    kvQuant = "q8_0";
    kvGb = estimateKvCacheGb(paramsB, recommendedCtx, kvQuant);
  } else {
    fitTier = "too-large";
    gpuLayers = hardware.unifiedMemory ? -1 : Math.max(0, Math.floor(totalLayers * 0.25));
    gpuLayersLabel = hardware.unifiedMemory ? "Exceeds unified budget" : `${gpuLayers}/${totalLayers} layers`;
    recommendedCtx = 4096;
    kvQuant = "q4_0";
    kvGb = estimateKvCacheGb(paramsB, recommendedCtx, kvQuant);
  }

  const totalMemGb = Number((weightsGb + kvGb).toFixed(1));

  // Model-category specific sampling defaults
  const recommendedTemperature =
    category === "reasoning" ? 0.6 : category === "coding" ? 0.2 : 0.35;
  const recommendedMaxTokens =
    category === "reasoning"
      ? Math.min(8192, Math.floor(recommendedCtx / 2))
      : Math.min(4096, Math.floor(recommendedCtx / 2));

  // Optimal CPU thread count (physical cores ≈ logical/2, capped at 12 for memory bandwidth)
  const recommendedCpuThreads = Math.max(4, Math.min(12, Math.round(hardware.cpuThreads * 0.5)));

  // Speed estimate (tokens/s ≈ bandwidth / active weights GB)
  const bw = estimateBandwidthGbS(hardware);
  let rawTps = (bw * 0.72) / Math.max(1.5, weightsGb);
  if (fitTier === "hybrid") rawTps = Math.min(rawTps * 0.28, 18);
  if (fitTier === "too-large") rawTps = Math.min(rawTps * 0.12, 6);
  const lowTps = Math.max(2, Math.round(rawTps * 0.8));
  const highTps = Math.max(lowTps + 2, Math.round(rawTps * 1.15));
  const estimatedTokPerSec = `~${lowTps}–${highTps} tok/s`;

  const fitLabel =
    fitTier === "optimal"
      ? "Optimal GPU fit"
      : fitTier === "tight"
        ? "Tight VRAM fit"
        : fitTier === "hybrid"
          ? "Hybrid GPU + RAM"
          : "Exceeds memory";

  const summary =
    fitTier === "optimal"
      ? `Fits fully in ${hardware.gpuName} memory with ${(usableVramGb - totalMemGb).toFixed(1)} GB headroom at ${Math.round(recommendedCtx / 1024)}k context.`
      : fitTier === "tight"
        ? `Fits on GPU with ${kvQuant.toUpperCase()} KV cache compression; keep context at ${Math.round(recommendedCtx / 1024)}k to avoid spilling to system RAM.`
        : fitTier === "hybrid"
          ? `Model weights (~${weightsGb.toFixed(1)} GB) exceed ${hardware.vramGb} GB VRAM. Offload ${gpuLayersLabel} and keep context at ${Math.round(recommendedCtx / 1024)}k.`
          : `Requires ~${totalMemGb} GB total memory, which exceeds your available ${hardware.unifiedMemory ? `${hardware.vramGb} GB unified memory` : `${hardware.vramGb} GB VRAM + ${hardware.ramGb} GB RAM`}. Try a 7B–14B coding model instead.`;

  const isWindows =
    typeof navigator !== "undefined" && /windows|win32|win64/i.test(navigator.userAgent);

  const launchCommand =
    runtime === "ollama"
      ? isWindows
        ? `$env:OLLAMA_FLASH_ATTENTION="1"; ${kvQuant !== "f16" ? `$env:OLLAMA_KV_CACHE_TYPE="${kvQuant}"; ` : ""}$env:OLLAMA_ORIGINS="*"; ollama serve`
        : `OLLAMA_FLASH_ATTENTION=1${kvQuant !== "f16" ? ` OLLAMA_KV_CACHE_TYPE=${kvQuant}` : ""} OLLAMA_ORIGINS="*" ollama serve`
      : runtime === "llamacpp"
        ? `${isWindows ? "llama-server.exe" : "llama-server"} -m ${model.id}.gguf -ngl ${gpuLayers === -1 ? 99 : gpuLayers} -c ${recommendedCtx} -t ${recommendedCpuThreads}${kvQuant !== "f16" ? ` -ctk ${kvQuant} -ctv ${kvQuant}` : ""} --flash-attn --port 8080`
        : runtime === "lmstudio"
          ? `LM Studio → Model Settings: Context ${recommendedCtx}, GPU Offload ${gpuLayers === -1 ? "Max" : gpuLayers}, KV Cache ${kvQuant.toUpperCase()}, Flash Attention On`
          : `vllm serve ${model.id} --max-model-len ${recommendedCtx} --gpu-memory-utilization 0.9`;

  const tips: string[] = [];
  if (category === "coding") {
    tips.push("Low temperature (0.20) minimizes hallucinated imports and keeps diffs deterministic.");
  } else if (category === "reasoning") {
    tips.push("Reasoning models like DeepSeek-R1 perform best at temperature 0.60 with higher max tokens for <think> traces.");
  }
  if (kvQuant !== "f16") {
    tips.push(`Enable Flash Attention + ${kvQuant.toUpperCase()} KV cache quantization to cut context VRAM usage nearly in half.`);
  }
  if (fitTier === "hybrid" || fitTier === "too-large") {
    const smallerTarget = usableVramGb >= 10 ? "qwen2.5-coder:14b (Q4_K_M)" : "qwen2.5-coder:7b (Q4_K_M)";
    tips.push(`For 3× faster interactive coding on this hardware, consider ${smallerTarget}.`);
  }

  return {
    fitTier,
    fitLabel,
    summary,
    estimatedParamsB: paramsB,
    modelCategory: category,
    recommendedQuant: chosenQuant,
    recommendedContextWindow: recommendedCtx,
    recommendedTemperature,
    recommendedMaxTokens,
    recommendedGpuLayers: gpuLayers,
    recommendedGpuLayersLabel: gpuLayersLabel,
    recommendedCpuThreads,
    recommendedKvCacheQuant: kvQuant,
    estimatedWeightsGb: Number(weightsGb.toFixed(1)),
    estimatedKvGb: Number(kvGb.toFixed(1)),
    estimatedTotalGb: totalMemGb,
    usableVramGb: Number(usableVramGb.toFixed(1)),
    estimatedTokPerSec,
    launchCommand,
    tips,
  };
}
