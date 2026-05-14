"use client";

import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { User, Sparkles } from "lucide-react";
import AuditPanel, { type AuditReport } from "./AuditPanel";
import ThinkingIndicator from "./ThinkingIndicator";
import CitationChip from "./CitationChip";
import { cn } from "@/lib/cn";

const CITATION_RE = /\[([^\]\s]+\.[a-zA-Z0-9]+):L(\d+)(?:-L(\d+))?\]/g;
// Sentinel uses invisible Unicode separators (U+2063 INVISIBLE SEPARATOR).
// Earlier we used `__CITATION__...__` but `__...__` is markdown's bold syntax —
// ReactMarkdown was wrapping fragments in <strong> and breaking the replace.
// U+2063 is zero-width, semantically meaningless, and never appears in source code.
const SEP = "⁣";
const CITATION_SENTINEL = new RegExp(`${SEP}CITE${SEP}([^${SEP}]+)${SEP}(\\d+)${SEP}(\\d+)${SEP}`, "g");

type ToolInvocation = {
  toolName: string;
  args?: Record<string, unknown>;
  state?: "partial-call" | "call" | "result";
};

type Props = {
  role: "user" | "assistant";
  content: string;
  repoUrl: string;
  sessionId: string;
  messageIndex: number;
  question: string;
  isStreaming: boolean;
  toolInvocations?: ToolInvocation[];
};

export default function Message({
  role,
  content,
  repoUrl,
  sessionId,
  messageIndex,
  question,
  isStreaming,
  toolInvocations,
}: Props) {
  // Lifted audit state — needed so inline citation chips can show
  // verified/failed status without each one fetching its own data.
  const [audit, setAudit] = useState<AuditReport | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const hasText = content.trim().length > 0;
  const shouldAudit = role === "assistant" && !isStreaming && content.trim().length > 50;

  useEffect(() => {
    if (!shouldAudit) return;
    let cancelled = false;
    setAuditLoading(true);
    setAudit(null);
    setAuditError(null);
    fetch("/api/audit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, repoUrl, question, answer: content, messageIndex }),
    })
      .then((r) => (r.ok ? r.json() : r.text().then((t) => Promise.reject(new Error(t)))))
      .then((data: AuditReport) => !cancelled && setAudit(data))
      .catch((e: Error) => !cancelled && setAuditError(e.message))
      .finally(() => !cancelled && setAuditLoading(false));
    return () => {
      cancelled = true;
    };
  }, [shouldAudit, sessionId, repoUrl, question, content, messageIndex]);

  // Build a lookup of citation → verification result. Keyed by the canonical
  // `[path:Lx-Ly]` form so the renderer below can color each chip live.
  const citationIndex = useMemo(() => {
    const map = new Map<string, { ok: boolean; reason?: string; fetched?: string }>();
    if (!audit) return map;
    for (const c of audit.citation_checks) {
      map.set(c.citation, c);
    }
    return map;
  }, [audit]);

  // Replace [path:Lx-Ly] in markdown with non-breakable sentinels so ReactMarkdown
  // doesn't touch them; then in `components.p`/`text` rendering we substitute the
  // actual <CitationChip /> React nodes.
  const renderedText = useMemo(() => {
    return content.replace(CITATION_RE, (_match, path, start, end) => {
      return ` ${SEP}CITE${SEP}${path}${SEP}${start}${SEP}${end || start}${SEP} `;
    });
  }, [content]);

  const repoSlug = useMemo(
    () =>
      repoUrl
        .trim()
        .replace(/^https?:\/\//, "")
        .replace(/^github\.com\//, "")
        .replace(/\.git$/, ""),
    [repoUrl],
  );

  if (role === "user") {
    return (
      <div className="flex justify-end">
        <div className="flex max-w-[85%] gap-2.5">
          <div className="rounded-2xl rounded-tr-sm bg-zinc-900 px-4 py-2.5 text-sm leading-relaxed text-white">
            {content}
          </div>
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white">
            <User className="h-3.5 w-3.5" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3">
      <div
        className={cn(
          "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 text-white shadow-sm",
          isStreaming && "animate-pulse",
        )}
      >
        <Sparkles className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1">
        {(isStreaming || (toolInvocations && toolInvocations.length > 0)) && (
          <ThinkingIndicator toolInvocations={toolInvocations} hasText={hasText} />
        )}

        {hasText && (
          <div className="prose prose-sm max-w-none text-sm leading-relaxed text-zinc-900">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                // Custom inline renderer that splits text on the CITATION sentinel
                // and substitutes interactive <CitationChip /> nodes.
                p: ({ children }) => <p>{renderWithCitations(children)}</p>,
                li: ({ children }) => <li>{renderWithCitations(children)}</li>,
              }}
            >
              {renderedText}
            </ReactMarkdown>
            {isStreaming && (
              <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-zinc-700 align-middle" />
            )}
          </div>
        )}

        {!isStreaming && !hasText && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            The model exhausted its investigation budget without producing a final answer.
            Try a more specific question, or wait ~60s and ask again (free-tier rate limit
            refills every minute).
          </div>
        )}

        {shouldAudit && (
          <AuditPanel
            report={audit}
            loading={auditLoading}
            error={auditError}
          />
        )}
      </div>
    </div>
  );

  // -- helpers ------------------------------------------------------------------

  function renderWithCitations(node: React.ReactNode): React.ReactNode {
    if (typeof node === "string") return substituteCitations(node);
    if (Array.isArray(node)) return node.map((n, i) => <span key={i}>{renderWithCitations(n)}</span>);
    return node;
  }

  function substituteCitations(text: string): React.ReactNode[] {
    const out: React.ReactNode[] = [];
    let last = 0;
    let m: RegExpExecArray | null;
    const re = new RegExp(CITATION_SENTINEL.source, "g");
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) out.push(text.slice(last, m.index));
      const [, path, startStr, endStr] = m;
      const start = parseInt(startStr, 10);
      const end = parseInt(endStr, 10);
      const canonical = end === start ? `[${path}:L${start}]` : `[${path}:L${start}-L${end}]`;
      const lookup = citationIndex.get(canonical);
      const status = !audit
        ? auditLoading
          ? ("pending" as const)
          : ("pending" as const)
        : lookup
          ? lookup.ok
            ? ("ok" as const)
            : ("failed" as const)
          : ("pending" as const);
      const range = end === start ? `L${start}` : `L${start}-L${end}`;
      const href = `https://github.com/${repoSlug}/blob/HEAD/${path}#${range}`;
      out.push(
        <CitationChip
          key={`${m.index}-${canonical}`}
          path={path}
          startLine={start}
          endLine={end}
          status={status}
          reason={lookup?.reason}
          fetched={lookup?.fetched}
          href={href}
        />,
      );
      last = re.lastIndex;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }
}
