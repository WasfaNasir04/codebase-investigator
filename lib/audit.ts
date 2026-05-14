/**
 * Audit layer. Two gates, both required.
 *
 *   1. Programmatic citation check  — for every [path:Lx-Ly] in the answer:
 *      fetch it from GitHub, confirm the file exists, confirm the line range
 *      is in bounds, confirm the range is non-empty. Deterministic. Cheap.
 *
 *   2. LLM check (a different model, a different prompt)  — given the question,
 *      the answer, and the actual cited text, find hallucinations / overreach /
 *      reasoning holes / contradictions with prior claims.
 *
 * Two independent gates: the cheap deterministic one catches the worst-case
 * "the file doesn't exist" failure with 100% reliability; the LLM catches
 * the subtler stuff. Either one firing is a yellow flag for the user.
 */

import { generateText, type LanguageModel } from "ai";
import { google } from "@ai-sdk/google";
import { type RepoRef, readFile } from "./github";
import { auditSystemPrompt } from "./prompts";
import { formatClaimsRegister, type Claim } from "./session";

// Citations look like [path/to/file.ext:L42] or [path:L42-L51], and the
// model sometimes packs several inside one bracket: [a.ts:L1, b.ts:L2].
// We parse defensively: find every bracket group, then extract every
// path:L<start>(-L<end>)? inside it. This works for all three shapes:
//   [a:L1]                      single
//   [a:L1] [b:L2]               two brackets
//   [a:L1, b:L2]                comma-joined in one bracket
const BRACKET_RE = /\[([^\[\]]+)\]/g;
const INNER_RE = /([^\s,\]]+?\.[a-zA-Z0-9]+):L(\d+)(?:-L(\d+))?/g;

export type ParsedCitation = {
  raw: string;
  path: string;
  startLine: number;
  endLine: number;
};

export function parseCitations(answer: string): ParsedCitation[] {
  const out: ParsedCitation[] = [];
  const seen = new Set<string>();
  for (const bracket of answer.matchAll(BRACKET_RE)) {
    const content = bracket[1];
    for (const m of content.matchAll(INNER_RE)) {
      const start = parseInt(m[2], 10);
      const end = m[3] ? parseInt(m[3], 10) : start;
      const raw = m[3] ? `[${m[1]}:L${m[2]}-L${m[3]}]` : `[${m[1]}:L${m[2]}]`;
      if (seen.has(raw)) continue;
      seen.add(raw);
      out.push({ raw, path: m[1], startLine: start, endLine: end });
    }
  }
  return out;
}

export type CitationCheck = {
  citation: string;
  ok: boolean;
  reason?: string;
  fetched?: string; // the actual lines, for the LLM auditor to compare against
};

export async function verifyCitations(
  ref: RepoRef,
  citations: ParsedCitation[],
): Promise<CitationCheck[]> {
  const checks = await Promise.all(
    citations.map(async (c): Promise<CitationCheck> => {
      try {
        const f = await readFile(ref, c.path, c.startLine, c.endLine);
        if (c.startLine > f.totalLines) {
          return {
            citation: c.raw,
            ok: false,
            reason: `line ${c.startLine} is past end of file (${f.totalLines} lines)`,
          };
        }
        if (!f.content.trim()) {
          return { citation: c.raw, ok: false, reason: "cited range is empty/whitespace" };
        }
        return { citation: c.raw, ok: true, fetched: f.content };
      } catch (e) {
        return { citation: c.raw, ok: false, reason: (e as Error).message };
      }
    }),
  );
  return checks;
}

export type AuditReport = {
  hallucinated_citations: Array<{ citation: string; answer_claim: string; actual_content: string }>;
  unsupported_claims: string[];
  risky_suggestions: string[];
  reasoning_holes: string[];
  contradicts_prior: string[];
  trust_score: number;
  /** Programmatic check, included verbatim so the UI can show it. */
  citation_checks: CitationCheck[];
};

function pickAuditModel(): LanguageModel {
  // Audit runs on Google's Gemini Flash. The point isn't model quality — it's
  // vendor / prompt isolation from the chat agent (Groq Llama). Different
  // vendor, different model family, different prompt, different context.
  //
  // Why audit on Gemini rather than the heavier chat-side workload: each
  // user question triggers exactly one audit call, well within Gemini's free
  // tier rate limit (5 RPM). The chat side, with its multi-step tool loop,
  // would burn that budget on a single question.
  const id = process.env.AUDIT_MODEL || "gemini-2.5-flash";
  return google(id);
}

export async function runAudit(args: {
  ref: RepoRef;
  question: string;
  answer: string;
  claims: Claim[];
}): Promise<AuditReport> {
  const { ref, question, answer, claims } = args;

  const parsed = parseCitations(answer);
  const citation_checks = await verifyCitations(ref, parsed);

  // Build the evidence bundle the LLM auditor will compare the answer against.
  const evidence = citation_checks
    .map((c) =>
      c.ok
        ? `--- ${c.citation} (verified) ---\n${c.fetched}\n`
        : `--- ${c.citation} (FAILED: ${c.reason}) ---\n`,
    )
    .join("\n");

  const userMessage = [
    `# Question`,
    question,
    ``,
    `# Answer to audit`,
    answer,
    ``,
    `# Fetched evidence (each cited range, fetched from GitHub)`,
    evidence || "(no citations in the answer)",
    ``,
    `# Claims register (what the assistant said in prior turns)`,
    formatClaimsRegister(claims) || "(empty)",
  ].join("\n");

  let parsedReport: Omit<AuditReport, "citation_checks">;
  try {
    const { text } = await generateText({
      model: pickAuditModel(),
      system: auditSystemPrompt(),
      prompt: userMessage,
      temperature: 0,
    });
    parsedReport = safeJsonParse(text);
  } catch (e) {
    // If the audit LLM fails (rate limit, network, bad key), we still return
    // the deterministic citation check so the user isn't left with nothing.
    parsedReport = {
      hallucinated_citations: [],
      unsupported_claims: [`(audit model unavailable: ${(e as Error).message})`],
      risky_suggestions: [],
      reasoning_holes: [],
      contradicts_prior: [],
      trust_score: citation_checks.every((c) => c.ok) ? 60 : 30,
    };
  }

  // Programmatic failures take precedence: if any citation didn't verify,
  // hard-cap the trust score regardless of what the LLM thought.
  const failedCount = citation_checks.filter((c) => !c.ok).length;
  if (failedCount > 0) {
    parsedReport.trust_score = Math.min(parsedReport.trust_score, 40 - failedCount * 10);
  }

  return { ...parsedReport, citation_checks };
}

function safeJsonParse(text: string): Omit<AuditReport, "citation_checks"> {
  // Models sometimes wrap JSON in ```json fences despite being told not to.
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  const obj = JSON.parse(cleaned);
  return {
    hallucinated_citations: obj.hallucinated_citations ?? [],
    unsupported_claims: obj.unsupported_claims ?? [],
    risky_suggestions: obj.risky_suggestions ?? [],
    reasoning_holes: obj.reasoning_holes ?? [],
    contradicts_prior: obj.contradicts_prior ?? [],
    trust_score: typeof obj.trust_score === "number" ? obj.trust_score : 50,
  };
}
