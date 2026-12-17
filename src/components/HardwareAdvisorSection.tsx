import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Gauge,
  HardDrive,
  Laptop,
  ScanSearch,
  Sliders,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import { detectDesktopHardwareFromServer } from "../services/localModelClient.ts";
import {
  detectBrowserHardware,
  getModelRecommendation,
  HARDWARE_PRESETS,
  type FitTier,
} from "../services/modelAdvisor.ts";
import type {
  ActiveModelSelection,
  GpuBackend,
  HardwareProfile,
  LocalProviderConfig,
} from "../types.ts";

interface HardwareAdvisorSectionProps {
  hardware: HardwareProfile;
  providers: LocalProviderConfig[];
  activeModel: ActiveModelSelection;
  desktopEmbedded?: boolean;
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
      kvCacheQuant: "f16" | "q8_0" | "q4_0";
    },
  ) => void;
}

function FitStatusLabel({ tier, label }: { tier: FitTier; label: string }) {
  if (tier === "optimal") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
        <CheckCircle2 className="h-3.5 w-3.5" />
        <span>{label}</span>
      </span>
    );
  }
  if (tier === "tight" || tier === "hybrid") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
        <AlertTriangle className="h-3.5 w-3.5" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400">
      <XCircle className="h-3.5 w-3.5" />
      <span>{label}</span>
    </span>
  );
}

export function HardwareAdvisorSection({
  hardware,
  providers,
  activeModel,
  desktopEmbedded = false,
  onChangeHardware,
  onApplyRecommendedSettings,
}: HardwareAdvisorSectionProps) {
  const allOptions = useMemo(
    () =>
      providers.flatMap((provider) =>
        provider.models.map((model) => ({
          key: `${provider.id}::${model.id}`,
          provider,
          model,
        })),
      ),
    [providers],
  );

  const defaultKey =
    activeModel.kind === "local"
      ? `${activeModel.providerId}::${activeModel.modelId}`
      : allOptions[0]?.key ?? "";

  const [selectedKey, setSelectedKey] = useState(defaultKey);
  const [appliedFlash, setAppliedFlash] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [detectMessage, setDetectMessage] = useState<string | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);

  const target = allOptions.find((o) => o.key === selectedKey) ?? allOptions[0];

  const recommendation = useMemo(() => {
    if (!target) return null;
    return getModelRecommendation(hardware, target.model, target.provider.runtime);
  }, [hardware, target]);

  const handleAutoDetect = async () => {
    setIsDetecting(true);
    try {
      if (desktopEmbedded) {
        const native = await detectDesktopHardwareFromServer();
        if (native.supported && native.profile) {
          onChangeHardware(native.profile);
          setDetectMessage(
            `Detected ${native.profile.gpuName} (${native.profile.vramGb > 0 ? `${native.profile.vramGb} GB VRAM` : "CPU only"}, ${native.profile.ramGb} GB RAM, ${native.profile.cpuThreads} threads).`,
          );
          setTimeout(() => setDetectMessage(null), 5000);
          return;
        }
      }
      const detected = detectBrowserHardware();
      onChangeHardware(detected);
      setDetectMessage(
        `Detected ${detected.gpuName} (${detected.vramGb > 0 ? `${detected.vramGb} GB est. VRAM` : "CPU only"}, ${detected.cpuThreads} threads). Adjust VRAM/RAM below if needed.`,
      );
      setTimeout(() => setDetectMessage(null), 5000);
    } finally {
      setIsDetecting(false);
    }
  };

  const handleApply = () => {
    if (!target || !recommendation) return;
    onApplyRecommendedSettings(target.provider.id, target.model.id, {
      temperature: recommendation.recommendedTemperature,
      maxTokens: recommendation.recommendedMaxTokens,
      contextWindow: recommendation.recommendedContextWindow,
      gpuLayers: recommendation.recommendedGpuLayers,
      cpuThreads: recommendation.recommendedCpuThreads,
      kvCacheQuant: recommendation.recommendedKvCacheQuant,
    });
    setAppliedFlash(true);
    setTimeout(() => setAppliedFlash(false), 2200);
  };

  const handleCopyCommand = () => {
    if (!recommendation) return;
    void navigator.clipboard.writeText(recommendation.launchCommand);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1600);
  };

  const memoryBarPercent = useMemo(() => {
    if (!recommendation) return 0;
    const denom = hardware.unifiedMemory
      ? Math.max(1, recommendation.usableVramGb)
      : recommendation.usableVramGb > 0
        ? recommendation.usableVramGb
        : Math.max(1, hardware.ramGb - 4);
    return Math.min(100, Math.round((recommendation.estimatedTotalGb / denom) * 100));
  }, [hardware, recommendation]);

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-6">
      {/* PC & GPU Specs Form */}
      <section className="rounded-xl border border-[#22222c] bg-[#111116] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1c1c24] pb-3.5">
          <div>
            <h3 className="text-[14.5px] font-semibold text-[#f4f4f6]">Your PC & GPU Specs</h3>
            <p className="mt-0.5 text-xs text-[#848492]">
              Used locally to calculate quantization, context window, KV cache, and GPU offload layers
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleAutoDetect()}
            disabled={isDetecting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b2b38] bg-[#171720] px-3 py-1.5 text-xs font-medium text-[#e4e4ec] hover:border-[#3b82f6]/60 hover:bg-[#1c1c28] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ScanSearch className="h-3.5 w-3.5 text-[#60a5fa]" />
            <span>{isDetecting ? "Detecting..." : "Auto-detect PC / GPU"}</span>
          </button>
        </div>

        {detectMessage && (
          <p className="text-xs text-[#93c5fd]">{detectMessage}</p>
        )}

        {/* Quick Hardware Presets */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[#b4b4c2]">Quick hardware preset</label>
          <select
            value={
              HARDWARE_PRESETS.find(
                (p) =>
                  p.profile.gpuName === hardware.gpuName &&
                  p.profile.vramGb === hardware.vramGb &&
                  p.profile.backend === hardware.backend,
              )?.id ?? ""
            }
            onChange={(e) => {
              const found = HARDWARE_PRESETS.find((p) => p.id === e.target.value);
              if (found) onChangeHardware({ ...found.profile });
            }}
            className="w-full rounded-lg border border-[#262632] bg-[#0d0d12] px-3 py-2 text-[13px] text-[#ececf2] outline-none focus:border-[#3b82f6]"
          >
            <option value="">Custom hardware specs</option>
            {HARDWARE_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1.5 sm:col-span-2">
            <span className="block text-xs font-medium text-[#b4b4c2]">GPU model</span>
            <input
              type="text"
              value={hardware.gpuName}
              onChange={(e) => onChangeHardware({ ...hardware, gpuName: e.target.value })}
              placeholder="e.g. NVIDIA RTX 4070 Ti or Apple M3 Pro"
              className="w-full rounded-lg border border-[#262632] bg-[#0d0d12] px-3 py-2 text-[13px] text-[#ececf2] outline-none focus:border-[#3b82f6]"
            />
          </label>

          <label className="space-y-1.5 sm:col-span-2">
            <span className="block text-xs font-medium text-[#b4b4c2]">Acceleration backend</span>
            <select
              value={hardware.backend}
              onChange={(e) => {
                const backend = e.target.value as GpuBackend;
                onChangeHardware({
                  ...hardware,
                  backend,
                  unifiedMemory: backend === "metal",
                  vramGb: backend === "cpu" ? 0 : Math.max(8, hardware.vramGb),
                });
              }}
              className="w-full rounded-lg border border-[#262632] bg-[#0d0d12] px-3 py-2 text-[13px] text-[#ececf2] outline-none focus:border-[#3b82f6]"
            >
              <option value="cuda">NVIDIA CUDA (Discrete VRAM)</option>
              <option value="metal">Apple Silicon Metal (Unified Memory)</option>
              <option value="rocm">AMD ROCm / Vulkan (Discrete VRAM)</option>
              <option value="cpu">CPU Only / Integrated GPU</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-[#b4b4c2]">
              {hardware.unifiedMemory ? "Unified memory (GB)" : "GPU VRAM (GB)"}
            </span>
            <input
              type="number"
              min={0}
              max={512}
              value={hardware.vramGb}
              onChange={(e) => {
                const val = Math.max(0, Number(e.target.value) || 0);
                onChangeHardware({
                  ...hardware,
                  vramGb: val,
                  ramGb: hardware.unifiedMemory ? val : hardware.ramGb,
                });
              }}
              className="w-full rounded-lg border border-[#262632] bg-[#0d0d12] px-3 py-2 font-mono text-[13px] tabular-nums text-[#ececf2] outline-none focus:border-[#3b82f6]"
            />
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-[#b4b4c2]">System RAM (GB)</span>
            <input
              type="number"
              min={4}
              max={512}
              value={hardware.ramGb}
              disabled={hardware.unifiedMemory}
              onChange={(e) =>
                onChangeHardware({ ...hardware, ramGb: Math.max(4, Number(e.target.value) || 16) })
              }
              className="w-full rounded-lg border border-[#262632] bg-[#0d0d12] px-3 py-2 font-mono text-[13px] tabular-nums text-[#ececf2] outline-none focus:border-[#3b82f6] disabled:opacity-50"
            />
          </label>

          <label className="space-y-1.5 sm:col-span-2">
            <span className="block text-xs font-medium text-[#b4b4c2]">CPU logical threads</span>
            <input
              type="number"
              min={2}
              max={256}
              value={hardware.cpuThreads}
              onChange={(e) =>
                onChangeHardware({
                  ...hardware,
                  cpuThreads: Math.max(2, Number(e.target.value) || 8),
                })
              }
              className="w-full rounded-lg border border-[#262632] bg-[#0d0d12] px-3 py-2 font-mono text-[13px] tabular-nums text-[#ececf2] outline-none focus:border-[#3b82f6]"
            />
          </label>
        </div>
      </section>

      {/* Recommended Settings for Selected Model */}
      {target && recommendation && (
        <section className="rounded-xl border border-[#22222c] bg-[#111116] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1c1c24] pb-4">
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-[14.5px] font-semibold text-[#f4f4f6]">
                  Suggested Settings
                </h3>
                <span aria-hidden="true" className="text-[#454552]">·</span>
                <FitStatusLabel tier={recommendation.fitTier} label={recommendation.fitLabel} />
              </div>
              <p className="text-xs leading-relaxed text-[#9292a0]">{recommendation.summary}</p>
            </div>

            <button
              type="button"
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-medium text-white hover:bg-[#3b82f6] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {appliedFlash ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Applied to {target.provider.name}</span>
                </>
              ) : (
                <>
                  <Sliders className="h-3.5 w-3.5" />
                  <span>Apply suggested settings</span>
                </>
              )}
            </button>
          </div>

          {/* Model Selector */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className="block text-xs font-medium text-[#b4b4c2]">Evaluate model</span>
              <select
                value={target.key}
                onChange={(e) => setSelectedKey(e.target.value)}
                className="w-full rounded-lg border border-[#262632] bg-[#0d0d12] px-3 py-2 font-mono text-[12.5px] text-[#ececf2] outline-none focus:border-[#3b82f6]"
              >
                {allOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.model.name} ({opt.provider.name})
                  </option>
                ))}
              </select>
            </label>

            {/* Memory Footprint Meter */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#b4b4c2]">Estimated memory footprint</span>
                <span className="font-mono tabular-nums text-[#d4d4dc]">
                  {recommendation.estimatedTotalGb} GB
                  {recommendation.usableVramGb > 0
                    ? ` / ${recommendation.usableVramGb} GB usable`
                    : ` / ${Math.max(2, hardware.ramGb - 4)} GB RAM`}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#1c1c25]">
                <div
                  className={`h-full transition-all ${
                    recommendation.fitTier === "optimal"
                      ? "bg-emerald-500"
                      : recommendation.fitTier === "tight" || recommendation.fitTier === "hybrid"
                        ? "bg-amber-400"
                        : "bg-rose-500"
                  }`}
                  style={{ width: `${memoryBarPercent}%` }}
                />
              </div>
              <p className="font-mono text-[11px] tabular-nums text-[#7c7c8a]">
                Weights {recommendation.estimatedWeightsGb} GB · KV cache {recommendation.estimatedKvGb} GB ·{" "}
                {recommendation.estimatedParamsB}B ({recommendation.modelCategory})
              </p>
            </div>
          </div>

          {/* Clean Tabular Parameter Breakdown */}
          <div className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-b border-[#1c1c24] py-4 sm:grid-cols-4">
            <div>
              <p className="text-[11.5px] text-[#7c7c8a]">Quantization</p>
              <p className="mt-0.5 font-mono text-[13.5px] font-medium text-[#f0f0f5]">
                {recommendation.recommendedQuant}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[#7c7c8a]">Context window</p>
              <p className="mt-0.5 font-mono text-[13.5px] font-medium tabular-nums text-[#f0f0f5]">
                {recommendation.recommendedContextWindow.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[#7c7c8a]">GPU offload</p>
              <p className="mt-0.5 font-mono text-[13px] font-medium tabular-nums text-[#f0f0f5]">
                {recommendation.recommendedGpuLayersLabel}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[#7c7c8a]">KV cache quant</p>
              <p className="mt-0.5 font-mono text-[13.5px] font-medium uppercase text-[#f0f0f5]">
                {recommendation.recommendedKvCacheQuant}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[#7c7c8a]">Temperature</p>
              <p className="mt-0.5 font-mono text-[13.5px] font-medium tabular-nums text-[#f0f0f5]">
                {recommendation.recommendedTemperature.toFixed(2)}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[#7c7c8a]">Max output tokens</p>
              <p className="mt-0.5 font-mono text-[13.5px] font-medium tabular-nums text-[#f0f0f5]">
                {recommendation.recommendedMaxTokens.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[#7c7c8a]">CPU threads</p>
              <p className="mt-0.5 font-mono text-[13.5px] font-medium tabular-nums text-[#f0f0f5]">
                {recommendation.recommendedCpuThreads}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[#7c7c8a]">Est. throughput</p>
              <p className="mt-0.5 font-mono text-[13.5px] font-medium tabular-nums text-[#93c5fd]">
                {recommendation.estimatedTokPerSec}
              </p>
            </div>
          </div>

          {/* Runtime Launch Command */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#b4b4c2]">
                Suggested {target.provider.name} launch command
              </span>
              <button
                type="button"
                onClick={handleCopyCommand}
                className="inline-flex items-center gap-1 text-[#60a5fa] hover:text-[#93c5fd] cursor-pointer"
              >
                {copiedCmd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedCmd ? "Copied" : "Copy"}</span>
              </button>
            </div>
            <pre className="overflow-x-auto rounded-lg border border-[#22222c] bg-[#0b0b0f] px-3.5 py-2.5 font-mono text-[12px] text-[#d8d8e4]">
              <code>{recommendation.launchCommand}</code>
            </pre>
          </div>

          {/* Model & Hardware Tips */}
          {recommendation.tips.length > 0 && (
            <ul className="space-y-1.5 pl-4 text-xs leading-relaxed text-[#9b9ba8]">
              {recommendation.tips.map((tip, idx) => (
                <li key={idx} className="list-disc marker:text-[#525260]">
                  {tip}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* All Configured Models Comparison Table */}
      <section className="rounded-xl border border-[#22222c] bg-[#111116] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[13.5px] font-semibold text-[#ececf2]">
            Model compatibility on {hardware.gpuName}
          </h3>
          <span className="font-mono text-xs tabular-nums text-[#7c7c8a]">
            {hardware.unifiedMemory
              ? `${hardware.vramGb} GB unified`
              : `${hardware.vramGb} GB VRAM · ${hardware.ramGb} GB RAM`}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#1c1c24] text-[#7c7c8a]">
                <th className="py-2 pr-4 font-medium">Model</th>
                <th className="py-2 pr-4 font-medium">Fit</th>
                <th className="py-2 pr-4 font-medium">Quant</th>
                <th className="py-2 pr-4 font-medium text-right">Context</th>
                <th className="py-2 pr-4 font-medium text-right">Est. Memory</th>
                <th className="py-2 font-medium text-right">Speed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#191920]">
              {allOptions.map((opt) => {
                const rec = getModelRecommendation(hardware, opt.model, opt.provider.runtime);
                const isSelected = opt.key === target?.key;
                return (
                  <tr
                    key={opt.key}
                    onClick={() => setSelectedKey(opt.key)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? "bg-[#191923]" : "hover:bg-[#15151d]"
                    }`}
                  >
                    <td className="py-2.5 pr-4 font-mono text-[#ececf2]">
                      <span className="inline-flex items-center gap-1.5">
                        <Cpu className="h-3.5 w-3.5 text-[#60a5fa]" />
                        {opt.model.name}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <FitStatusLabel tier={rec.fitTier} label={rec.fitLabel} />
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[#c4c4cf] whitespace-nowrap">
                      {rec.recommendedQuant}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#c4c4cf]">
                      {Math.round(rec.recommendedContextWindow / 1024)}k
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#c4c4cf]">
                      {rec.estimatedTotalGb} GB
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#93c5fd] whitespace-nowrap">
                      {rec.estimatedTokPerSec}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-1 text-[11.5px] text-[#747482]">
          <span className="inline-flex items-center gap-1.5">
            <Laptop className="h-3.5 w-3.5" />
            <span>{hardware.gpuName}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <HardDrive className="h-3.5 w-3.5" />
            <span>{hardware.ramGb} GB RAM</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <Gauge className="h-3.5 w-3.5" />
            <span>{hardware.cpuThreads} CPU threads</span>
          </span>
        </div>
      </section>
    </div>
  );
}
