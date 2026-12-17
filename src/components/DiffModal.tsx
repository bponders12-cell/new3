import { Check, Copy, FileCode2, X } from "lucide-react";
import { useState } from "react";
import type { ChangedFile } from "../types.ts";

interface DiffModalProps {
  branch: string;
  files: ChangedFile[];
  initialFilePath?: string;
  onClose: () => void;
}

export function DiffModal({ branch, files, initialFilePath, onClose }: DiffModalProps) {
  const [selectedPath, setSelectedPath] = useState(initialFilePath ?? files[0]?.path ?? "");
  const [copied, setCopied] = useState(false);

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleCopyPatch = () => {
    if (!activeFile) return;
    void navigator.clipboard.writeText(activeFile.diff);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="flex h-[82vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#272730] bg-[#0e0e12]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#1f1f27] px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-[14px] font-semibold text-[#f4f4f6] whitespace-nowrap">
              Diff viewer
            </h2>
            <span className="font-mono text-xs text-[#7c7c88] truncate">{branch}</span>
          </div>
          <div className="flex items-center gap-2">
            {activeFile && (
              <button
                type="button"
                onClick={handleCopyPatch}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#282832] bg-[#16161c] px-3 py-1.5 text-xs font-medium text-[#d4d4dc] hover:bg-[#1e1e26] cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "Copied patch" : "Copy patch"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#8a8a96] hover:bg-[#1b1b22] hover:text-[#f4f4f6] cursor-pointer"
              aria-label="Close diff viewer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* File Sidebar */}
          <div className="w-64 shrink-0 border-r border-[#1f1f27] bg-[#0b0b0e] overflow-y-auto p-2.5 space-y-1">
            {files.map((file) => {
              const isSelected = file.path === activeFile?.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-[#1a1a22] text-[#f4f4f6]"
                      : "text-[#9898a6] hover:bg-[#14141a] hover:text-[#e4e4ec]"
                  }`}
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-mono truncate">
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
              );
            })}
          </div>

          {/* Diff Lines */}
          <div className="flex-1 overflow-auto bg-[#0a0a0d] p-4">
            {activeFile ? (
              <div className="font-mono text-[12.5px] leading-6">
                <div className="mb-3 border-b border-[#1c1c23] pb-2 text-xs text-[#8a8a96]">
                  {activeFile.path}
                </div>
                {activeFile.diff.split("\n").map((line, idx) => {
                  const isAdd = line.startsWith("+") && !line.startsWith("+++");
                  const isDel = line.startsWith("-") && !line.startsWith("---");
                  const isHunk = line.startsWith("@@");
                  return (
                    <div
                      key={idx}
                      className={`px-3 whitespace-pre ${
                        isAdd
                          ? "bg-emerald-500/10 text-emerald-300"
                          : isDel
                            ? "bg-rose-500/10 text-rose-300"
                            : isHunk
                              ? "bg-blue-500/10 text-blue-300 py-0.5 my-1 rounded"
                              : "text-[#c4c4cf]"
                      }`}
                    >
                      {line || " "}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-[#747480]">No changed files in this thread.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
