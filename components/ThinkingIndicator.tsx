"use client";

import { FolderTree, FileText, Search, FolderOpen, Loader2 } from "lucide-react";

type ToolInvocation = {
  toolName: string;
  args?: Record<string, unknown>;
  state?: "partial-call" | "call" | "result";
};

const ICONS: Record<string, typeof FolderTree> = {
  list_tree: FolderTree,
  list_directory: FolderOpen,
  read_file: FileText,
  search_code: Search,
};

function describeCall(t: ToolInvocation): string {
  const a = (t.args ?? {}) as Record<string, unknown>;
  switch (t.toolName) {
    case "list_tree":
      return "Scanning the repo tree";
    case "list_directory":
      return `Listing ${a.path ? `\`${a.path}\`` : "the root"}`;
    case "read_file": {
      const path = a.path as string | undefined;
      const start = a.start_line as number | undefined;
      const end = a.end_line as number | undefined;
      const range = start && end ? `:L${start}-L${end}` : start ? `:L${start}` : "";
      return path ? `Reading \`${path}${range}\`` : "Reading a file";
    }
    case "search_code":
      return a.query ? `Searching for \`${a.query}\`` : "Searching code";
    default:
      return t.toolName;
  }
}

export default function ThinkingIndicator({
  toolInvocations,
  hasText,
}: {
  toolInvocations?: ToolInvocation[];
  hasText: boolean;
}) {
  const calls = toolInvocations ?? [];

  // Nothing to show yet — pure "thinking" state.
  if (calls.length === 0 && !hasText) {
    return (
      <div className="flex items-center gap-2 text-xs text-zinc-500">
        <Loader2 className="h-3 w-3 animate-spin" />
        <span>Investigating…</span>
      </div>
    );
  }

  if (calls.length === 0) return null;

  return (
    <div className="mb-2 space-y-1">
      {calls.map((t, i) => {
        const Icon = ICONS[t.toolName] ?? FolderTree;
        const done = t.state === "result";
        const isLast = i === calls.length - 1;
        const inProgress = !done && isLast && !hasText;
        return (
          <div
            key={i}
            className="flex items-center gap-2 text-xs text-zinc-500"
          >
            {inProgress ? (
              <Loader2 className="h-3 w-3 shrink-0 animate-spin text-zinc-400" />
            ) : (
              <Icon className={`h-3 w-3 shrink-0 ${done ? "text-emerald-500" : "text-zinc-400"}`} />
            )}
            <span
              className="truncate"
              dangerouslySetInnerHTML={{
                __html: describeCall(t).replace(
                  /`([^`]+)`/g,
                  '<code class="rounded bg-zinc-100 px-1 py-px font-mono text-[10.5px] text-zinc-700">$1</code>',
                ),
              }}
            />
          </div>
        );
      })}
    </div>
  );
}
