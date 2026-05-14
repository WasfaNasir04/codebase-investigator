"use client";

import { useState } from "react";
import { ShieldCheck, ArrowRight, Sparkles, Zap, Info } from "lucide-react";

/**
 * Compact pill in the header showing the two-vendor architecture at a glance.
 * Hovering opens a popover with the full audit pipeline + the "audit must
 * come from somewhere else" rationale.
 */
export default function StackBadge() {
  const [open, setOpen] = useState(false);

  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        className="hidden items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11px] text-zinc-600 transition-shadow hover:shadow-sm sm:flex"
        aria-expanded={open}
      >
        <ShieldCheck className="h-3 w-3 text-emerald-600" />
        <span className="font-medium text-zinc-700">Qwen 3</span>
        <ArrowRight className="h-3 w-3 text-zinc-400" />
        <span className="font-medium text-zinc-700">Gemini 2.5</span>
        <span className="ml-0.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-80 rounded-xl border border-zinc-200 bg-white p-3 text-left shadow-xl">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-zinc-900">
            <Info className="h-3.5 w-3.5 text-zinc-500" />
            Audit pipeline (cross-vendor)
          </div>
          <div className="space-y-2 text-[11px]">
            <Row
              tone="emerald"
              icon={<Sparkles className="h-3 w-3" />}
              role="Chat"
              model="Qwen 3 32B"
              vendor="Groq"
              note="Investigates the repo with tool use. Cites file:line."
            />
            <div className="flex items-center justify-center text-zinc-300">
              <ArrowRight className="h-3 w-3 rotate-90" />
            </div>
            <Row
              tone="zinc"
              icon={<ShieldCheck className="h-3 w-3" />}
              role="Audit"
              model="Gemini 2.5 Flash"
              vendor="Google"
              note="Different vendor, different model family, separate prompt + context. Checks for hallucinated citations and unsupported claims."
            />
            <Row
              tone="zinc"
              icon={<Zap className="h-3 w-3" />}
              role="Verifier"
              model="Deterministic"
              vendor="local"
              note="Fetches each cited line range from GitHub and confirms it exists and is non-empty."
            />
          </div>
          <p className="mt-2 border-t border-zinc-100 pt-2 text-[10.5px] leading-snug text-zinc-500">
            The brief requires audits from "somewhere else — different model, different prompt,
            programmatic check, or separate context." This stack uses all four layers.
          </p>
        </div>
      )}
    </div>
  );
}

function Row({
  tone,
  icon,
  role,
  model,
  vendor,
  note,
}: {
  tone: "emerald" | "zinc";
  icon: React.ReactNode;
  role: string;
  model: string;
  vendor: string;
  note: string;
}) {
  const tones = {
    emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    zinc: "bg-zinc-50 text-zinc-700 ring-zinc-200",
  };
  return (
    <div className="flex items-start gap-2">
      <span
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md ring-1 ${tones[tone]}`}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <div className="flex items-baseline gap-1.5">
          <span className="text-[11px] font-medium text-zinc-900">{role}</span>
          <span className="text-[10.5px] text-zinc-500">·</span>
          <span className="text-[10.5px] text-zinc-600">{model}</span>
          <span className="text-[10.5px] text-zinc-400">({vendor})</span>
        </div>
        <p className="text-[10.5px] leading-snug text-zinc-500">{note}</p>
      </div>
    </div>
  );
}
