import {
  Check,
  Cpu,
  FileCode2,
  Gauge,
  GitBranch,
  GitPullRequest,
  Laptop,
  Play,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { useMemo, useState } from "react";
import { getModelRecommendation } from "../services/modelAdvisor.ts";
import type {
  ActiveModelSelection,
  HardwareProfile,
  LocalProviderConfig,
  WorkspaceThread,
} from "../types.ts";

interface InspectorPanelProps {
  thread: WorkspaceThread;
  activeModel: ActiveModelSelection;
  activeProvider?: LocalProviderConfig;
  hardware: HardwareProfile;
  onOpenDiff: (filePath?: string) => void;
  onOpenLocalModels: () => void;
  onOpenHardwareTuning: () => void;
  onRunScript: (scriptId: string) => void;
  onAddScript: (name: string, command: string) => void;
  onCreatePr: () => void;
}

export function InspectorPanel({
  thread,
  activeModel,
  activeProvider,
  hardware,
  onOpenDiff,
  onOpenLocalModels,
  onOpenHardwareTuning,
  onRunScript,
  onAddScript,
  onCreatePr,
}: InspectorPanelProps) {
  const [addingScript, setAddingScript] = useState(false);
  const [scriptName, setScriptName] = useState("");
  const [scriptCmd, setScriptCmd] = useState("");
  const [prSubmitted, setPrSubmitted] = useState(false);

  const activeFit = useMemo(() => {
    if (activeModel.kind !== "local" || !activeProvider) return null;
    const entry = activeProvider.models.find((m) => m.id === activeModel.modelId) ?? {
      id: activeModel.modelId,
      name: activeModel.modelLabel,
      contextWindow: activeProvider.contextWindow ?? 32768,
    };
    return getModelRecommendation(hardware, entry, activeProvider.runtime);
  }, [activeModel, activeProvider, hardware]);

  const totalAdditions = thread.changedFiles.reduce((acc, f) => acc + f.additions, 0);
  const totalDeletions = thread.changedFiles.reduce((acc, f) => acc + f.deletions, 0);

  const handleSaveScript = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scriptName.trim() || !scriptCmd.trim()) return;
    onAddScript(scriptName.trim(), scriptCmd.trim());
    setScriptName("");
    setScriptCmd("");
    setAddingScript(false);
  };

  const handlePrClick = () => {
    onCreatePr();
    setPrSubmitted(true);
    setTimeout(() => setPrSubmitted(false), 2600);
  };

  return (
    <aside className="hidden xl:flex h-full w-[280px] shrink-0 flex-col border-l border-[#1f1f25] bg-[#0c0c0f] overflow-y-auto p-3.5 space-y-4">
      {/* Environment & Active Model */}
      <div className="rounded-xl border border-[#1f1f27] bg-[#111115] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Laptop className="h-4 w-4 shrink-0 text-[#9494a0]" />
            <span className="truncate text-[13px] font-medium text-[#ececf0]">
              {thread.environmentName}
            </span>
          </div>
          <span className="font-mono text-[11px] text-[#7c7c88] whitespace-nowrap shrink-0">
            {activeModel.kind === "local" ? "Local" : "Replay"}
          </span>
        </div>

        <div className="border-t border-[#1c1c23] pt-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] text-[#7c7c88]">Active model</span>
            <button
              type="button"
              onClick={onOpenLocalModels}
              className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#60a5fa] hover:text-[#93c5fd] cursor-pointer whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="h-3 w-3" />
              Configure
            </button>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[12px] text-[#e4e4ec] truncate">
            <Cpu className="h-3.5 w-3.5 shrink-0 text-[#60a5fa]" />
            <span className="truncate">{activeModel.modelLabel}</span>
          </div>
          {activeProvider && (
            <p className="font-mono text-[11px] text-[#747480] truncate">
              {activeProvider.name} · {activeProvider.baseUrl}
            </p>
          )}

          {activeFit && (
            <div className="mt-2 border-t border-[#1b1b22] pt-2 space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                <span className="inline-flex items-center gap-1 text-[#8a8a98] truncate">
                  <Gauge className="h-3 w-3 shrink-0" />
                  <span className="truncate">{hardware.gpuName}</span>
                </span>
                <button
                  type="button"
                  onClick={onOpenHardwareTuning}
                  className="text-[11.5px] font-medium text-[#60a5fa] hover:text-[#93c5fd] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Tune for PC
                </button>
              </div>
              <p className="font-mono text-[11px] tabular-nums text-[#8e8e9c]">
                <span
                  className={
                    activeFit.fitTier === "optimal"
                      ? "text-emerald-400"
                      : activeFit.fitTier === "too-large"
                        ? "text-rose-400"
                        : "text-amber-400"
                  }
                >
                  {activeFit.fitLabel}
                </span>
                {" · "}
                {activeFit.estimatedTotalGb} GB · {Math.round(activeFit.recommendedContextWindow / 1024)}k ctx
              </p>
            </div>
          )}
        </div>

        <div className="border-t border-[#1c1c23] pt-2.5 space-y-1.5">
          {thread.scripts.map((script) => (
            <div
              key={script.id}
              className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-[#191920] transition-colors"
            >
              <div className="min-w-0">
                <p className="truncate text-[12.5px] text-[#d4d4dc]">{script.name}</p>
                <p className="truncate font-mono text-[11px] text-[#6d6d78]">
                  {script.lastOutput ?? script.command}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRunScript(script.id)}
                disabled={script.status === "running"}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#8a8a96] hover:bg-[#24242e] hover:text-[#f4f4f6] cursor-pointer disabled:opacity-40"
                title={`Run ${script.command}`}
              >
                <Play className="h-3 w-3" />
              </button>
            </div>
          ))}

          {addingScript ? (
            <form onSubmit={handleSaveScript} className="space-y-2 pt-1">
              <input
                type="text"
                value={scriptName}
                onChange={(e) => setScriptName(e.target.value)}
                placeholder="Script label (e.g. Build)"
                className="w-full rounded border border-[#282832] bg-[#0c0c0f] px-2.5 py-1.5 text-xs text-[#ececf0] placeholder-[#656572] outline-none focus:border-[#3b82f6]"
              />
              <input
                type="text"
                value={scriptCmd}
                onChange={(e) => setScriptCmd(e.target.value)}
                placeholder="npm run build"
                className="w-full rounded border border-[#282832] bg-[#0c0c0f] px-2.5 py-1.5 font-mono text-xs text-[#ececf0] placeholder-[#656572] outline-none focus:border-[#3b82f6]"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setAddingScript(false)}
                  className="px-2 py-1 text-xs text-[#8a8a96] hover:text-[#ececf0] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded bg-[#2563eb] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#3b82f6] cursor-pointer"
                >
                  Add
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAddingScript(true)}
              className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-[12.5px] text-[#8a8a96] hover:bg-[#191920] hover:text-[#ececf0] transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add project script</span>
            </button>
          )}
        </div>
      </div>

      {/* Git & Changes Card */}
      <div className="rounded-xl border border-[#1f1f27] bg-[#111115] p-3.5 space-y-3">
        <div className="flex items-center gap-2 font-mono text-[12.5px] text-[#e2e2ea]">
          <GitBranch className="h-3.5 w-3.5 shrink-0 text-[#8a8a96]" />
          <span className="truncate">{thread.branch}</span>
        </div>

        <button
          type="button"
          onClick={handlePrClick}
          className="flex w-full items-center justify-between rounded-lg border border-[#25252f] bg-[#16161c] px-3 py-2 text-[12.5px] font-medium text-[#e4e4ec] hover:bg-[#1d1d25] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            {prSubmitted ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <GitPullRequest className="h-3.5 w-3.5 text-[#9494a0]" />
            )}
            <span>{prSubmitted ? "Draft PR queued" : "Commit, push & PR"}</span>
          </span>
        </button>

        <div className="border-t border-[#1c1c23] pt-3 space-y-2">
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[#8e8e9a]">Changes vs origin/main</span>
            <span className="font-mono tabular-nums text-[12px]">
              <span className="text-emerald-400">+{totalAdditions}</span>{" "}
              <span className="text-rose-400">-{totalDeletions}</span>
            </span>
          </div>

          {thread.changedFiles.length === 0 ? (
            <p className="text-xs text-[#686873]">Working tree clean</p>
          ) : (
            <ul className="space-y-1">
              {thread.changedFiles.map((file) => (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => onOpenDiff(file.path)}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-1.5 text-left hover:bg-[#191921] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11.5px] text-[#c8c8d2] truncate">
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#6e6e7a]" />
                      <span className="truncate">{file.path}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums">
                      <span className="text-emerald-400">+{file.additions}</span>
                      {file.deletions > 0 && (
                        <span className="ml-1 text-rose-400">-{file.deletions}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
