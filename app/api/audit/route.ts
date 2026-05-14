/**
 * Audit endpoint. Called by the client after the chat stream finishes
 * (or on-demand from a "re-audit" button). Returns the AuditReport JSON.
 *
 * Kept separate from /api/chat so the user sees the answer immediately
 * and the audit lands a moment later — same shape as how Sentry, Linear,
 * etc. surface secondary signals.
 */

import { NextRequest, NextResponse } from "next/server";
import { runAudit } from "@/lib/audit";
import { getSession } from "@/lib/session";
import { parseRepoUrl } from "@/lib/github";

export const runtime = "nodejs";
export const maxDuration = 60;

type Body = {
  sessionId: string;
  repoUrl: string;
  question: string;
  answer: string;
  /** Which assistant message index this audit corresponds to (for caching). */
  messageIndex: number;
};

export async function POST(req: NextRequest) {
  const { sessionId, repoUrl, question, answer, messageIndex } = (await req.json()) as Body;

  if (!sessionId || !repoUrl || !answer) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }

  const session = getSession(sessionId);
  // Don't re-run if we've already audited this turn.
  if (session?.audits[messageIndex]) {
    return NextResponse.json(session.audits[messageIndex]);
  }

  const ref = parseRepoUrl(repoUrl);
  const report = await runAudit({
    ref,
    question,
    answer,
    claims: session?.claims ?? [],
  });

  if (session) session.audits[messageIndex] = report;
  return NextResponse.json(report);
}
