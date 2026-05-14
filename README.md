# Codebase Investigator

Paste a public GitHub URL → ask questions in plain English → get answers grounded in specific `file:line` citations, every answer audited by a second model + a programmatic citation verifier.

Built as a 1-day take-home. The full design rationale — what I cut, what I kept, and why — is at the bottom.

---

## Run locally

```bash
git clone <this-repo>
cd codebase-investigator
npm install
cp .env.local.example .env.local
# fill in the keys (see below)
npm run dev
```

Open <http://localhost:3000>.

### API keys you need

| Key | Required? | Where | Why |
|---|---|---|---|
| `GROQ_API_KEY` | yes | <https://console.groq.com/keys> (free, no card) | Powers the chat agent (Qwen 3 32B). Used here because the tool-use loop needs higher RPM than Gemini's free tier provides. |
| `GOOGLE_GENERATIVE_AI_API_KEY` | yes | <https://aistudio.google.com/app/apikey> (free, no card) | Powers the audit (Gemini 2.5 Flash) — a *different* vendor + model family from Llama, as the brief requires |
| `GITHUB_TOKEN` | recommended | <https://github.com/settings/tokens> (no scopes needed for public repos) | Raises GitHub API rate limit from 60/hr → 5,000/hr |

Both AI providers offer generous free tiers with no credit card required — total cost to run this is $0.

`.env.local.example` documents the full set including optional model overrides (`CHAT_MODEL`, `AUDIT_MODEL`).

---

## Run with Docker

The project ships with a multi-stage Dockerfile that uses Next.js's `output: "standalone"` build. Final image is ~150MB.

```bash
docker build -t codebase-investigator .
docker run -p 3000:3000 \
  -e GROQ_API_KEY=... \
  -e GOOGLE_GENERATIVE_AI_API_KEY=... \
  -e GITHUB_TOKEN=... \
  codebase-investigator
```

Open <http://localhost:3000>.

---

## Deploy to Railway

Railway auto-detects the `Dockerfile` and builds it in CI — no Railway-specific config file needed.

1. Push this repo to GitHub.
2. Go to <https://railway.app/new> → **Deploy from GitHub repo** → pick the repo.
3. Railway will detect the Dockerfile and start building. Build takes ~3 minutes.
4. While it builds, open the service's **Variables** tab and add:
   - `GROQ_API_KEY`
   - `GOOGLE_GENERATIVE_AI_API_KEY`
   - `GITHUB_TOKEN`
5. Open **Settings** → **Networking** → **Generate Domain**. Railway will give you a `*.up.railway.app` URL.
6. Done.

Railway injects `$PORT` automatically and the Dockerfile (and Next.js standalone server) respect it. SSE streaming works because Railway uses long-lived HTTP, not edge serverless.

**Cost note:** Railway free tier is a one-time $5 trial credit (no recurring free tier). For a single-user demo, that's typically 2–4 weeks of always-on. After that the service stops until you add a payment method.

---

## How to use it

1. Paste a public GitHub URL (e.g. `https://github.com/vercel/ai`) and click **Investigate**.
2. Ask anything: *"how does auth work here?"*, *"is there dead code?"*, *"this signup flow feels off — flag anything risky."*
3. Each assistant message gets an **Audit** strip beneath it. Click to expand:
   - **Programmatic citation check** — every `[path:Lstart-Lend]` is fetched from GitHub and verified to exist, be in range, and be non-empty.
   - **LLM audit** — a separate call to `gpt-4o-mini` with a different system prompt looks for hallucinated citations, unsupported claims, risky fixes, reasoning holes, and contradictions with prior turns.
   - **Trust score 0–100** — programmatic failures hard-cap the score regardless of what the LLM thinks.

The agent maintains a **claims register** across turns — a compact log of every prior claim + its citation. The chat system prompt is given this register every turn, and the audit also reads it so contradictions surface even when the agent is being smooth about them.

---

## Architecture

```
Browser (Next.js client)
  │
  │  SSE
  ▼
POST /api/chat  ──► streamText (Vercel AI SDK)
                      │
                      ▼
                    Qwen 3 32B (Groq)
                      with tools:
                        list_tree, list_directory,
                        read_file(path, startLine, endLine),
                        search_code
                      │
                      ▼
                    GitHub REST API (lazy, no clone)

POST /api/audit ──► 1. Parse citations from answer
                    2. For each citation: fetch file:lines, verify in bounds
                    3. Call Gemini 2.5 Flash with a different system prompt,
                       passing the answer + fetched evidence + claims register
                    4. Return JSON: { hallucinated_citations,
                                       unsupported_claims, risky_suggestions,
                                       reasoning_holes, contradicts_prior,
                                       trust_score, citation_checks }
```

### Why two audit gates

- **Programmatic** is deterministic and catches the most embarrassing failure (a citation that doesn't exist) with 100% reliability.
- **LLM** catches the subtler stuff: claim doesn't match what the cited code says, overconfident assertion, "you should change X" that would break Y.

Either one firing is a yellow flag in the UI. Both are required because each one has known blind spots the other covers.

### Why a different vendor for the audit

The brief is explicit: self-scoring in the same prompt as the answer doesn't count. Audit must come from "somewhere else — a different model, a different prompt, a programmatic check, a separate context."

We use **all four** layers of isolation:
- Different vendor (Groq vs Google) → independent infrastructure, different failure modes
- Different model family (Llama vs Gemini) → independent training data
- Different prompt (skeptical reviewer vs senior investigator)
- Different context (the audit sees only the question + answer + fetched evidence, not the full tool-use trace)

---

## Stack

| Layer | Pick |
|---|---|
| Framework | Next.js 15 (App Router) |
| Agent loop | Vercel AI SDK 4 (`streamText`, tool use) |
| Chat model | Qwen 3 32B (Groq) |
| Audit model | Gemini 2.5 Flash (Google) |
| Repo access | GitHub REST API (no clone) |
| State | In-memory session store, keyed by client-generated `sessionId` |
| UI | React 19 + Tailwind 3 + `react-markdown` + `lucide-react` |
| Deploy | Vercel |

---

## What I cut, and why

The brief says: *"we're watching how you scope, what you cut, and what you keep."* So:

- **No database.** Sessions live in a process-local `Map`. For a single-user demo this is fine; for production we'd move to Postgres or Vercel KV (one swap, behind `lib/session.ts`). Trading correctness-under-load for shipping speed was the right call here.
- **No vector DB / no embeddings.** For a codebase Q&A MVP, the agent should call tools directly. It's how Claude Code and Cursor work, it's easier to cite from (the agent knows exactly which lines it read), and skipping it saves an entire embedding pipeline. If we hit "the repo is too big to grep" we'd reach for embeddings — but most public repos fit comfortably in `list_tree` + `search_code` + `read_file`.
- **No auth, no Stripe, no Postgres, no NextAuth.** It's a public demo URL.
- **No background workers / queues.** Request/response is fine. The audit is a separate HTTP call from the client (not blocking the stream) which gives us most of the perceived benefit of async with none of the operational cost.
- **No Python service.** A Node-only stack means one deploy, one language, one debug surface. The job description lists Python for RAG + document parsing — neither needed here.
- **Minimal tests.** One smoke test on `lib/audit.ts` would be ideal; given the 1-day budget, manual verification of the audit catching a fabricated citation is more valuable.

---

## What I kept

- The **audit** — this is the scored requirement and the heart of the brief. Programmatic + LLM, with the programmatic gate hard-capping trust score on failure.
- The **claims register** — multi-turn coherence over 8–15 turns of pushback is in the brief. We need to be able to handle *"you said X three turns ago, now you're saying Y."*
- **Citations as a hard contract** in the system prompt — the agent is told to cite every non-trivial claim as `[path:Lstart-Lend]` and to not paraphrase a citation from memory. The audit verifies this.
- **Streaming UI** — the user sees the answer immediately. Audit lands separately a moment later.
- **Narrow tools** — four tools, each does one thing. The narrower the tool, the easier the citation trail to verify.

---

## Known limits

- **In-memory session state.** Vercel serverless can spin up multiple warm instances; if two of them respond to the same `sessionId` the older one's claims register won't carry. Fine for a demo, not for production.
- **GitHub rate limits.** Without `GITHUB_TOKEN` set, you'll hit the 60/hr unauthenticated cap fast. With a token (no scopes needed for public repos) you get 5,000/hr.
- **Large files.** `read_file` returns the requested slice but the agent has to know to slice. Default cap is 40 lines per read; the agent can re-read with a range.
- **Audit model availability.** If `GOOGLE_GENERATIVE_AI_API_KEY` is missing or the audit model fails, the UI falls back to the programmatic citation check alone (and labels it as such).
- **Groq free-tier TPM (8,000/min).** This is the tightest constraint. Each tool-use round accumulates conversation history, and ~3 rounds is the realistic budget per question. The system prompt is explicit about this and asks the model to commit to an answer after 2–3 calls. Complex questions ("audit error handling across the whole codebase") may need a follow-up. For a paid Groq tier or Cerebras (60k+ TPM free), set `CHAT_MODEL` to your provider's model and the constraint goes away — none of the agent-side code needs to change.

---

## File map

```
app/
  api/chat/route.ts        streamText + tool loop
  api/audit/route.ts       programmatic + LLM audit
  layout.tsx, page.tsx, globals.css
lib/
  github.ts                GitHub REST helpers
  tools.ts                 AI SDK tool defs
  prompts.ts               chat + audit system prompts
  session.ts               in-memory session + claims register
  audit.ts                 citation parser, verifier, LLM auditor
  cn.ts                    tiny className helper
components/
  Chat.tsx                 repo input + composer + scroll area
  Message.tsx              renders one turn, parses citations to GitHub links
  AuditPanel.tsx           collapsible per-message audit report
```

~13 source files. Reviewable in one sitting.
