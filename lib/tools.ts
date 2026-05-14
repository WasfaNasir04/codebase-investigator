import { tool } from "ai";
import { z } from "zod";
import { type RepoRef, getTree, listDirectory, readFile, searchCode } from "./github";

/**
 * Tools the agent can call. Each one is intentionally narrow so the agent
 * has to choose deliberately — and so every observation maps cleanly to a
 * citation we can verify later.
 */
export function buildTools(ref: RepoRef) {
  return {
    list_tree: tool({
      description:
        "List source file paths in the repo (recursive). Use ONLY when list_directory isn't enough. Returns up to 150 paths, code/config files only — not exhaustive. Prefer list_directory for narrower exploration.",
      parameters: z.object({}),
      execute: async () => {
        const tree = await getTree(ref);
        // Hard cap — Groq's free tier TPM is tight, and a huge tree wrecks it.
        const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|rb|php|swift|kt|c|cc|cpp|h|hpp|cs|sql|sh|yaml|yml|toml|json|md)$/i;
        const files = tree
          .filter((n) => n.type === "blob")
          .map((n) => n.path)
          .filter(
            (p) =>
              !p.startsWith(".git/") &&
              !p.includes("node_modules/") &&
              !p.includes("dist/") &&
              !p.includes("build/") &&
              !p.endsWith(".lock") &&
              !p.endsWith("lock.yaml") &&
              !p.endsWith("lock.json") &&
              SOURCE_EXT.test(p),
          )
          .slice(0, 50);
        return { repo: `${ref.owner}/${ref.repo}`, fileCount: files.length, files };
      },
    }),

    list_directory: tool({
      description:
        "List the immediate contents of a directory (one level, not recursive). Prefer this over list_tree. Use empty string for repo root.",
      parameters: z.object({
        path: z.string().describe("Directory path, e.g. 'src/auth'. Empty string = repo root."),
      }),
      execute: async ({ path }) => {
        const entries = await listDirectory(ref, path);
        // Compact format — every byte counts against TPM. Cap at 25 entries.
        const compact = entries
          .slice(0, 25)
          .map((e) => (e.type === "dir" ? `${e.name}/` : e.name));
        const truncated = entries.length > 25;
        return {
          path: path || "/",
          entries: compact,
          ...(truncated ? { note: `Showing 25 of ${entries.length} entries.` } : {}),
        };
      },
    }),

    read_file: tool({
      description:
        "Read a file's contents, optionally narrowed to a line range. ALWAYS prefer reading a specific range — it keeps citations tight and saves tokens. Reads are capped at 80 lines; use start_line/end_line for a narrower or different slice.",
      parameters: z.object({
        path: z.string().describe("File path relative to repo root, e.g. 'src/auth/login.ts'."),
        start_line: z.number().int().min(1).optional().describe("1-indexed start line (inclusive). Omit to start at 1."),
        end_line: z.number().int().min(1).optional().describe("1-indexed end line (inclusive). Omit to read through end of file (capped at 80 lines)."),
      }),
      execute: async ({ path, start_line, end_line }) => {
        const result = await readFile(ref, path, start_line, end_line);
        // Hard cap — protect TPM from blind full-file or overly wide reads.
        const CAP = 30;
        const requested = (result.endLine - result.startLine + 1);
        if (requested > CAP) {
          const lines = result.content.split("\n").slice(0, CAP);
          return {
            ...result,
            endLine: result.startLine + CAP - 1,
            content: lines.join("\n"),
            note: `Truncated to ${CAP} lines (file has ${result.totalLines}). Call read_file with a narrower range to see more.`,
          };
        }
        return result;
      },
    }),

    search_code: tool({
      description:
        "Search code in this repo using GitHub's code search. Best for finding where a symbol, function, or string is defined or used. Returns up to 10 paths with short snippets.",
      parameters: z.object({
        query: z.string().describe("Search query. Plain keywords work best. You can scope with language: or path: prefixes."),
      }),
      execute: async ({ query }) => {
        const results = await searchCode(ref, query, 10);
        return { query, results };
      },
    }),
  } as const;
}

export type ToolSet = ReturnType<typeof buildTools>;
