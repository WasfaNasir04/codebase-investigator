/**
 * Main chat endpoint. Streams Claude's response token-by-token, with the
 * agent free to call repo-inspection tools mid-response. After the model
 * finishes, we append the final answer to the session and update the
 * "claims register" so future turns stay coherent.
 *
 * Audit is triggered separately by the client (/api/audit). Keeping it
 * out of this route means we can stream the answer immediately and
 * surface the audit as it lands, instead of blocking on it.
 */

import { streamText, type CoreMessage } from "ai";
import { groq } from "@ai-sdk/groq";
import { NextRequest } from "next/server";
import { parseRepoUrl, resolveRef } from "@/lib/github";
import { buildTools } from "@/lib/tools";
import { chatSystemPrompt } from "@/lib/prompts";
import { upsertSession, formatClaimsRegister, type Claim } from "@/lib/session";
import { parseCitations } from "@/lib/audit";

export const runtime = "nodejs";
export const maxDuration = 60;

type Body = {
  sessionId: string;
  repoUrl: string;
  messages: CoreMessage[];
};

export async function POST(req: NextRequest) {
  const body = (await req.json()) as Body;
  const { sessionId, repoUrl, messages } = body;

  if (!sessionId || !repoUrl || !messages?.length) {
    return new Response("Missing sessionId, repoUrl, or messages", { status: 400 });
  }

  let ref;
  try {
    ref = parseRepoUrl(repoUrl);
  } catch (e) {
    return new Response((e as Error).message, { status: 400 });
  }

  const branch = await resolveRef(ref);
  const session = upsertSession(sessionId, ref, branch);
  // Overwrite history each turn — the client is authoritative for what
  // the user has seen. This also handles "edit-and-retry" cleanly.
  session.messages = messages;

  const tools = buildTools(ref);
  const repoSlug = `${ref.owner}/${ref.repo}@${branch}`;
  const claimsRegister = formatClaimsRegister(session.claims);

  const result = streamText({
    model: groq(process.env.CHAT_MODEL || "qwen/qwen3-32b"),
    system: chatSystemPrompt(repoSlug, claimsRegister),
    messages,
    tools,
    maxSteps: 5, // up to 4 tool calls + 1 text answer. Prompt asks for 2-3 tool calls.
    maxRetries: 4, // ride out transient TPM/RPM 429s; SDK respects retry-after
    temperature: 0.2,
    async onFinish({ text }) {
      // Snapshot what we just claimed so the next turn can stay coherent.
      const turn = session.claims.length + 1;
      const citations = parseCitations(text).map((c) => c.raw);
      const summary = text
        .replace(/\n+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 280);
      const claim: Claim = { turn, summary, citations };
      session.claims.push(claim);
      session.messages = [...messages, { role: "assistant", content: text }];
    },
  });

  return result.toDataStreamResponse({
    getErrorMessage: (err) => {
      // Unwrap nested AI SDK errors so we don't lose the underlying provider
      // message (the AI SDK wraps everything in generic shells).
      const unwrap = (e: unknown): string => {
        if (!e) return "unknown error";
        if (typeof e === "string") return e;
        if (e instanceof Error) {
          const cause = (e as { cause?: unknown }).cause;
          const causeMsg = cause ? ` (cause: ${unwrap(cause)})` : "";
          return `${e.message}${causeMsg}`;
        }
        try {
          return JSON.stringify(e).slice(0, 500);
        } catch {
          return String(e);
        }
      };
      const msg = unwrap(err);
      console.error("[/api/chat] stream error:", msg);
      return msg;
    },
  });
}
