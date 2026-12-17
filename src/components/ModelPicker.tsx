import { Check, ChevronDown, Cpu, SlidersHorizontal, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ActiveModelSelection, LocalProviderConfig } from "../types.ts";

interface ModelPickerProps {
  providers: LocalProviderConfig[];
  activeModel: ActiveModelSelection;
  onSelectModel: (selection: ActiveModelSelection) => void;
  onChangeEffort: (effort: "Low" | "Medium" | "High") => void;
  onOpenLocalModels: () => void;
}

export function ModelPicker({
  providers,
  activeModel,
  onSelectModel,
  onChangeEffort,
  onOpenLocalModels,
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onOutside);
    return () => window.removeEventListener("mousedown", onOutside);
  }, [open]);

  const enabledProviders = providers.filter((p) => p.enabled);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] text-[#d4d4dc] hover:bg-[#1e1e26] transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        {activeModel.kind === "local" ? (
          <Cpu className="h-3.5 w-3.5 text-[#60a5fa]" />
        ) : (
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
        )}
        <span className="max-w-[200px] truncate font-medium text-[#ececf2]">
          {activeModel.modelLabel}
        </span>
        <span className="text-[#787886]">{activeModel.effort}</span>
        <ChevronDown className="h-3.5 w-3.5 text-[#787886]" />
      </button>

      {open && (
        <div className="absolute right-0 bottom-full z-40 mb-2 w-[330px] overflow-hidden rounded-xl border border-[#282832] bg-[#121217] shadow-2xl">
          {/* Effort selector */}
          <div className="flex items-center justify-between border-b border-[#1f1f27] px-3 py-2.5">
            <span className="text-xs text-[#8a8a96]">Reasoning effort</span>
            <div className="flex items-center gap-1 rounded-md bg-[#0b0b0e] p-0.5 border border-[#1f1f27]">
              {(["Low", "Medium", "High"] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => onChangeEffort(level)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeModel.effort === level
                      ? "bg-[#23232d] text-[#f4f4f6]"
                      : "text-[#787886] hover:text-[#d4d4dc]"
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[340px] overflow-y-auto p-1.5 space-y-2">
            {/* Local providers */}
            {enabledProviders.map((provider) => (
              <div key={provider.id} className="space-y-0.5">
                <div className="flex items-center justify-between px-2.5 py-1 text-[11px] text-[#7c7c88]">
                  <span className="font-medium text-[#9e9eac]">{provider.name}</span>
                  <span className="font-mono truncate max-w-[170px]">{provider.baseUrl}</span>
                </div>
                {provider.models.map((model) => {
                  const isSelected =
                    activeModel.kind === "local" &&
                    activeModel.providerId === provider.id &&
                    activeModel.modelId === model.id;
                  return (
                    <button
                      key={`${provider.id}-${model.id}`}
                      type="button"
                      onClick={() => {
                        onSelectModel({
                          kind: "local",
                          providerId: provider.id,
                          providerName: provider.name,
                          runtime: provider.runtime,
                          modelId: model.id,
                          modelLabel: model.name,
                          effort: activeModel.effort,
                        });
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-[#1c1c25] text-[#f4f4f6]"
                          : "text-[#c4c4cf] hover:bg-[#181820]"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[12px] font-medium">{model.name}</p>
                        <p className="font-mono text-[10.5px] tabular-nums text-[#747482]">
                          {[
                            model.parameterSize,
                            model.quantization,
                            `${Math.round(model.contextWindow / 1024)}k ctx`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#60a5fa]" />}
                    </button>
                  );
                })}
              </div>
            ))}

            {/* Built-in Replay mode */}
            <div className="border-t border-[#1f1f27] pt-1.5 space-y-0.5">
              <div className="px-2.5 py-1 text-[11px] font-medium text-[#8a8a96]">
                Built-in Simulator
              </div>
              <button
                type="button"
                onClick={() => {
                  onSelectModel({
                    kind: "replay",
                    providerId: "replay-dev",
                    providerName: "Replay (dev)",
                    modelId: "showcase",
                    modelLabel: "Replay · showcase",
                    effort: activeModel.effort,
                  });
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                  activeModel.kind === "replay"
                    ? "bg-[#1c1c25] text-[#f4f4f6]"
                    : "text-[#c4c4cf] hover:bg-[#181820]"
                }`}
              >
                <div className="min-w-0">
                  <p className="text-[12px] font-medium">Replay · showcase</p>
                  <p className="text-[11px] text-[#747482]">
                    Instant local streaming preview without a GPU daemon
                  </p>
                </div>
                {activeModel.kind === "replay" && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                )}
              </button>
            </div>
          </div>

          <div className="border-t border-[#1f1f27] p-1.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenLocalModels();
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium text-[#60a5fa] hover:bg-[#181821] transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Manage local models & endpoints</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
