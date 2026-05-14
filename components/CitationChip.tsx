"use client";

import { useState, useRef, useEffect } from "react";
import { Check, X, Loader2, ExternalLink, FileCode2 } from "lucide-react";
import { cn } from "@/lib/cn";

export type CitationStatus = "pending" | "ok" | "failed";

type Props = {
  path: string;
  startLine: number;
  endLine: number;
  status: CitationStatus;
  reason?: string;
  fetched?: string;
  href: string;
};

/**
 * Inline citation widget. Replaces the markdown link rendering for [file:Lx-Ly]
 * references. Shows verification state at a glance and a hover popover with
 * the actual cited code so reviewers can verify in one motion.
 */
export default function CitationChip({
  path,
  startLine,
  endLine,
  status,
  reason,
  fetched,
  href,
}: Props) {
  const [open, setOpen] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Slight delay on hover so users don't get flicker.
  useEffect(() => () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); }, []);

  function onEnter() {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setOpen(true), 120);
  }
  function onLeave() {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setOpen(false), 120);
  }

  const range = endLine === startLine ? `L${startLine}` : `L${startLine}-L${endLine}`;
  const filename = path.split("/").pop() ?? path;

  const tone =
    status === "ok"
      ? { ring: "ring-emerald-200 hover:ring-emerald-300", bg: "bg-emerald-50", text: "text-emerald-700" }
      : status === "failed"
        ? { ring: "ring-red-200 hover:ring-red-300", bg: "bg-red-50", text: "text-red-700" }
        : { ring: "ring-zinc-200 hover:ring-zinc-300", bg: "bg-zinc-50", text: "text-zinc-600" };

  return (
    <span className="relative inline-flex" onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 align-middle font-mono text-[11px] ring-1 transition-colors no-underline",
          tone.ring,
          tone.bg,
          tone.text,
        )}
      >
        <FileCode2 className="h-3 w-3 shrink-0 opacity-60" />
        <span className="max-w-[180px] truncate">{filename}</span>
        <span className="opacity-60">:{range}</span>
        <span className="ml-0.5 flex h-3 w-3 shrink-0 items-center justify-center">
          {status === "pending" && <Loader2 className="h-3 w-3 animate-spin opacity-60" />}
          {status === "ok" && <Check className="h-3 w-3" />}
          {status === "failed" && <X className="h-3 w-3" />}
        </span>
      </a>

      {open && (
        <span
          role="dialog"
          className="absolute left-0 top-full z-50 mt-1.5 w-[min(28rem,90vw)] -translate-x-2 rounded-lg border border-zinc-200 bg-white p-3 text-left shadow-xl"
        >
          <span className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
            <span className="flex items-center gap-1.5 font-mono text-zinc-600">
              <FileCode2 className="h-3 w-3" />
              {path}:{range}
            </span>
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-0.5 text-zinc-400 transition-colors hover:text-zinc-700"
            >
              GitHub <ExternalLink className="h-2.5 w-2.5" />
            </a>
          </span>
          {status === "failed" && (
            <span className="mb-1.5 block rounded bg-red-50 px-2 py-1 text-[11px] text-red-700">
              Verification failed{reason ? `: ${reason}` : ""}.
            </span>
          )}
          {status === "pending" ? (
            <span className="flex items-center gap-2 px-1 py-3 text-xs text-zinc-400">
              <Loader2 className="h-3 w-3 animate-spin" /> verifying citation…
            </span>
          ) : fetched ? (
            <pre className="max-h-56 overflow-auto whitespace-pre rounded bg-zinc-900 p-2 font-mono text-[11px] leading-snug text-zinc-100">
              {fetched.length > 1600 ? fetched.slice(0, 1600) + "\n…" : fetched}
            </pre>
          ) : (
            <span className="block px-1 py-3 text-xs text-zinc-400">No content fetched.</span>
          )}
        </span>
      )}
    </span>
  );
}
