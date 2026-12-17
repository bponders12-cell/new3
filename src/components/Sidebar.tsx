import {
  CheckCircle2,
  Cpu,
  GitBranch,
  Plus,
  Search,
  Server,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  TerminalSquare,
} from "lucide-react";
import type { LocalProviderConfig, WorkspaceThread } from "../types.ts";

interface SidebarProps {
  threads: WorkspaceThread[];
  activeThreadId: string;
  searchQuery: string;
  filter: "all" | "approval" | "local";
  providers: LocalProviderConfig[];
  onSelectThread: (id: string) => void;
  onSearchChange: (q: string) => void;
  onFilterChange: (f: "all" | "approval" | "local") => void;
  onNewThread: () => void;
  onOpenLocalModels: () => void;
}

export function Sidebar({
  threads,
  activeThreadId,
  searchQuery,
  filter,
  providers,
  onSelectThread,
  onSearchChange,
  onFilterChange,
  onNewThread,
  onOpenLocalModels,
}: SidebarProps) {
  const connectedCount = providers.filter((p) => p.status === "connected").length;
  const enabledCount = providers.filter((p) => p.enabled).length;

  const filtered = threads.filter((t) => {
    if (filter === "approval" && t.status !== "approval") return false;
    if (filter === "local" && t.providerBadge !== "local") return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        t.title.toLowerCase().includes(q) ||
        t.projectName.toLowerCase().includes(q) ||
        t.branch.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const settledCount = threads.filter((t) => t.status === "done" || t.status === "settled").length;

  return (
    <aside className="flex h-full w-[264px] shrink-0 flex-col border-r border-[#1f1f25] bg-[#0c0c0f]">
      {/* Brand Header */}
      <div className="flex h-12 items-center justify-between border-b border-[#1b1b21] px-3.5">
        <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
          <div className="flex h-6 w-6 items-center justify-center rounded border border-[#2c2c35] bg-[#141418] text-[#ececf0]">
            <TerminalSquare className="h-3.5 w-3.5" />
          </div>
          <span className="text-[14px] font-semibold tracking-tight text-[#f4f4f6]">T3 Code</span>
        </div>
        <button
          type="button"
          onClick={onNewThread}
          title="New thread"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#8e8e99] hover:bg-[#19191f] hover:text-[#f4f4f6] transition-colors cursor-pointer"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      {/* Search & Filter */}
      <div className="space-y-2.5 px-3 pt-3 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6b6b76]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search threads"
            className="w-full rounded-md border border-[#1f1f26] bg-[#121216] py-1.5 pl-8 pr-2.5 text-[13px] text-[#e8e8ee] placeholder-[#686873] outline-none focus:border-[#3b82f6]/60 transition-colors"
          />
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-md bg-[#121216] p-0.5 border border-[#1d1d24]">
          {(
            [
              { id: "all", label: "All" },
              { id: "approval", label: "Approval" },
              { id: "local", label: "Local" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onFilterChange(tab.id)}
              className={`rounded py-1 text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? "bg-[#22222a] text-[#f4f4f6]"
                  : "text-[#80808c] hover:text-[#d4d4dc]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Thread List */}
      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5">
        {filtered.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-xs text-[#737380]">No matching threads</p>
            <button
              type="button"
              onClick={onNewThread}
              className="mt-2.5 text-xs font-medium text-[#60a5fa] hover:text-[#93c5fd] cursor-pointer"
            >
              Start a new thread
            </button>
          </div>
        ) : (
          filtered.map((thread) => {
            const isActive = thread.id === activeThreadId;
            return (
              <button
                key={thread.id}
                type="button"
                onClick={() => onSelectThread(thread.id)}
                className={`group flex w-full flex-col gap-1 rounded-lg px-2.5 py-2.5 text-left transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#1a1a21] text-[#f4f4f6]"
                    : "text-[#b6b6c2] hover:bg-[#131318] hover:text-[#ececf0]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="font-mono text-[10px] font-semibold tracking-tight"
                      style={{ color: thread.projectAccent }}
                    >
                      {thread.projectCode}
                    </span>
                    <span className="truncate text-[#8a8a96]">{thread.projectName}</span>
                  </div>

                  {thread.status === "approval" ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-400 whitespace-nowrap shrink-0">
                      <ShieldAlert className="h-3 w-3" />
                      Approval
                    </span>
                  ) : thread.status === "done" ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 whitespace-nowrap shrink-0">
                      <CheckCircle2 className="h-3 w-3" />
                      Done
                    </span>
                  ) : (
                    <span className="font-mono text-[11px] tabular-nums text-[#6d6d78] whitespace-nowrap shrink-0">
                      {thread.updatedAtLabel}
                    </span>
                  )}
                </div>

                <p className="truncate text-[13px] font-medium leading-snug text-[#ededf2]">
                  {thread.title}
                </p>

                <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#70707c]">
                  <span className="inline-flex min-w-0 items-center gap-1 font-mono truncate">
                    <GitBranch className="h-3 w-3 shrink-0 text-[#5c5c68]" />
                    <span className="truncate">{thread.branch}</span>
                  </span>
                  <span
                    className="shrink-0 text-[#6e6e7a]"
                    title={thread.providerBadge === "local" ? "Local model" : "Replay simulator"}
                  >
                    {thread.providerBadge === "local" ? (
                      <Cpu className="h-3.5 w-3.5 text-[#60a5fa]" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-[#8a8a96]" />
                    )}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Local Models Quick Entry & Footer */}
      <div className="border-t border-[#1b1b21] p-2.5 space-y-2">
        <button
          type="button"
          onClick={onOpenLocalModels}
          className="flex w-full items-center justify-between rounded-lg border border-[#23232c] bg-[#131318] px-3 py-2 text-left hover:border-[#353545] hover:bg-[#18181f] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Server className="h-3.5 w-3.5 shrink-0 text-[#60a5fa]" />
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-[#ececf0] truncate">Local Models</p>
              <p className="font-mono text-[11px] tabular-nums text-[#7c7c88] truncate">
                {connectedCount > 0
                  ? `${connectedCount} connected`
                  : `${enabledCount} runtimes configured`}
              </p>
            </div>
          </div>
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#7c7c88]" />
        </button>

        <div className="flex items-center justify-between px-1.5 text-[11.5px] text-[#6d6d78]">
          <span>Settled</span>
          <span className="font-mono tabular-nums">{settledCount}</span>
        </div>
      </div>
    </aside>
  );
}
