/**
 * In-memory session store. One day, one demo, zero database.
 *
 * Lives in a module-level Map, which means it's per-Node-process. On Vercel
 * serverless that's fine for a single user clicking around; if two warm
 * instances respond to the same session, the older instance's claims won't
 * carry over. That's an acceptable cost for the 1-day scope — and we'd swap
 * this for KV or Postgres for production. Documented in the README.
 */

import type { CoreMessage } from "ai";
import type { RepoRef } from "./github";

export type Claim = {
  turn: number;
  summary: string;
  citations: string[]; // ["src/auth.ts:L10-L20", ...]
};

export type Session = {
  id: string;
  repo: RepoRef;
  branch: string;
  messages: CoreMessage[];
  claims: Claim[];
  /** Cached per-assistant-turn audits, keyed by message index. */
  audits: Record<number, unknown>;
};

const STORE = new Map<string, Session>();

export function getSession(id: string): Session | undefined {
  return STORE.get(id);
}

export function createSession(id: string, repo: RepoRef, branch: string): Session {
  const s: Session = { id, repo, branch, messages: [], claims: [], audits: {} };
  STORE.set(id, s);
  return s;
}

export function upsertSession(id: string, repo: RepoRef, branch: string): Session {
  const existing = STORE.get(id);
  if (existing && existing.repo.owner === repo.owner && existing.repo.repo === repo.repo) {
    return existing;
  }
  return createSession(id, repo, branch);
}

export function formatClaimsRegister(claims: Claim[]): string {
  if (!claims.length) return "";
  return claims
    .map((c) => `  Turn ${c.turn}: ${c.summary}\n    Citations: ${c.citations.join(", ") || "(none)"}`)
    .join("\n");
}
