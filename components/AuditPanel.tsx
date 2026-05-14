"use client";

import { useState } from "react";
import { Check, X, AlertTriangle, Shield, ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

export type AuditReport = {
  hallucinated_citations: Array<{ citation: string; answer_claim: string; actual_content: string }>;
  unsupported_claims: string[];
  risky_suggestions: string[];
  reasoning_holes: string[];
  contradicts_prior: string[];
  trust_score: number;
  citation_checks: Array<{ citation: string; ok: boolean; reason?: string; fetched?: string }>;
};

type Props = {
  report: AuditReport | null;
  loading: boolean;
  error: string | null;
};

export default function AuditPanel({ report, loading, error }: Props) {
  const [open, setOpen] = useState(false);

  if (loading) {
    return (
      <div className="mt-3 flex items-center gap-2 text-xs text-zinc-400">
        <Loader2 className="h-3 w-3 animate-spin" /> Auditing…
      </div>
    );
  }
  if (error) {
    return <div className="mt-3 text-xs text-amber-700">Audit unavailable: {error}</div>;
  }
  if (!report) return null;

  const score = report.trust_score;
  const tone =
    score >= 80
      ? { color: "text-emerald-700", bg: "bg-emerald-50", border: "border-emerald-200", Icon: Check, ring: "" }
      : score >= 50
        ? { color: "text-amber-700", bg: "bg-amber-50", border: "border-amber-200", Icon: AlertTriangle, ring: "" }
        : { color: "text-red-700", bg: "bg-red-50", border: "border-red-200", Icon: X, ring: "ring-1 ring-red-100" };

  const totalFindings =
    report.hallucinated_citations.length +
    report.unsupported_claims.length +
    report.risky_suggestions.length +
    report.reasoning_holes.length +
    report.contradicts_prior.length;
  const failedCitations = report.citation_checks.filter((c) => !c.ok).length;

  return (
    <div className={cn("mt-3 overflow-hidden rounded-lg border text-xs transition-shadow", tone.border, tone.bg, tone.ring)}>
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn("flex w-full items-center gap-2 px-3 py-2 transition-opacity hover:opacity-90", tone.color)}
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <Shield className="h-3 w-3" />
        <span className="font-medium">Audit</span>
        <span className="opacity-80">
          trust {score}/100 · {failedCitations}/{report.citation_checks.length} citations failed ·
          {" "}
          {totalFindings} finding{totalFindings === 1 ? "" : "s"}
        </span>
        <tone.Icon className="ml-auto h-3.5 w-3.5" />
      </button>

      {open && (
        <div className="space-y-3 px-3 pb-3">
          {report.citation_checks.length > 0 && (
            <Section title="Citation verifier (programmatic)">
              <ul className="space-y-1">
                {report.citation_checks.map((c, i) => (
                  <li key={i} className="flex items-start gap-2">
                    {c.ok ? (
                      <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" />
                    ) : (
                      <X className="mt-0.5 h-3 w-3 shrink-0 text-red-600" />
                    )}
                    <code className="font-mono text-[11px]">{c.citation}</code>
                    {!c.ok && <span className="text-red-700">— {c.reason}</span>}
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {report.hallucinated_citations.length > 0 && (
            <Section title="Hallucinated citations">
              {report.hallucinated_citations.map((h, i) => (
                <div key={i} className="space-y-0.5 border-l-2 border-red-300 pl-2">
                  <div>
                    <span className="font-mono text-[11px]">{h.citation}</span>
                  </div>
                  <div>
                    <span className="text-zinc-500">claim: </span>
                    <span>{h.answer_claim}</span>
                  </div>
                  <div>
                    <span className="text-zinc-500">actual: </span>
                    <span className="font-mono text-[11px]">{h.actual_content}</span>
                  </div>
                </div>
              ))}
            </Section>
          )}

          {report.unsupported_claims.length > 0 && (
            <Section title="Unsupported claims">
              <ul className="list-disc pl-4">
                {report.unsupported_claims.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </Section>
          )}
          {report.risky_suggestions.length > 0 && (
            <Section title="Risky suggestions">
              <ul className="list-disc pl-4">
                {report.risky_suggestions.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </Section>
          )}
          {report.reasoning_holes.length > 0 && (
            <Section title="Reasoning holes">
              <ul className="list-disc pl-4">
                {report.reasoning_holes.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </Section>
          )}
          {report.contradicts_prior.length > 0 && (
            <Section title="Contradicts prior turn">
              <ul className="list-disc pl-4">
                {report.contradicts_prior.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </Section>
          )}

          {totalFindings === 0 && failedCitations === 0 && (
            <div className="text-zinc-600">
              No findings. Citations resolve, claims are supported, no contradictions.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{title}</div>
      <div className="text-zinc-700">{children}</div>
    </div>
  );
}
