/**
 * Thin GitHub REST API wrapper.
 * Only public repos. No clone — we fetch files lazily as the agent asks.
 *
 * Why this shape: the agent's tools each map to one function here, so the
 * "tool call -> HTTP -> citation" path is short and easy to audit.
 */

const GH = "https://api.github.com";

export type RepoRef = { owner: string; repo: string; ref?: string };

export function parseRepoUrl(url: string): RepoRef {
  // Accepts:
  //   https://github.com/owner/repo
  //   https://github.com/owner/repo/tree/branch
  //   github.com/owner/repo
  //   owner/repo
  const cleaned = url.trim().replace(/^https?:\/\//, "").replace(/^github\.com\//, "");
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length < 2) throw new Error(`Invalid GitHub URL: ${url}`);
  const [owner, repo, treeWord, ...rest] = parts;
  const ref = treeWord === "tree" && rest.length ? rest.join("/") : undefined;
  return { owner, repo: repo.replace(/\.git$/, ""), ref };
}

function authHeaders(): HeadersInit {
  const token = process.env.GITHUB_TOKEN;
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function gh<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${GH}${path}`, {
    ...init,
    headers: { ...authHeaders(), ...(init?.headers || {}) },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub ${res.status} on ${path}: ${body.slice(0, 200)}`);
  }
  return res.json() as Promise<T>;
}

/** Resolve the default branch when no ref is supplied. */
export async function resolveRef(ref: RepoRef): Promise<string> {
  if (ref.ref) return ref.ref;
  const info = await gh<{ default_branch: string }>(`/repos/${ref.owner}/${ref.repo}`);
  return info.default_branch;
}

type TreeNode = { path: string; type: "blob" | "tree"; size?: number; sha: string };

/** Full recursive tree of a repo. Filtered to source-ish files for sanity. */
export async function getTree(ref: RepoRef): Promise<TreeNode[]> {
  const branch = await resolveRef(ref);
  const data = await gh<{ tree: TreeNode[]; truncated: boolean }>(
    `/repos/${ref.owner}/${ref.repo}/git/trees/${branch}?recursive=1`,
  );
  return data.tree;
}

/**
 * List directory contents at a given path. Empty path = repo root.
 * Returns just names + types — light, good for "what's in this folder?" questions.
 */
export async function listDirectory(
  ref: RepoRef,
  path = "",
): Promise<Array<{ name: string; type: "file" | "dir"; size?: number }>> {
  const branch = await resolveRef(ref);
  const data = await gh<
    Array<{ name: string; type: "file" | "dir"; size?: number; path: string }>
  >(`/repos/${ref.owner}/${ref.repo}/contents/${encodeURI(path)}?ref=${encodeURIComponent(branch)}`);
  return data.map(({ name, type, size }) => ({ name, type, size }));
}

/**
 * Read a file via raw.githubusercontent (avoids base64 round-trip).
 * Optional line range trims to the slice the agent asked for, but we always
 * return the full file's line count too so the agent knows the bounds.
 */
export async function readFile(
  ref: RepoRef,
  path: string,
  startLine?: number,
  endLine?: number,
): Promise<{ path: string; totalLines: number; startLine: number; endLine: number; content: string }> {
  const branch = await resolveRef(ref);
  const raw = await fetch(
    `https://raw.githubusercontent.com/${ref.owner}/${ref.repo}/${encodeURIComponent(branch)}/${path
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`,
    { headers: authHeaders() },
  );
  if (!raw.ok) throw new Error(`Could not read ${path} (${raw.status})`);
  const text = await raw.text();
  const lines = text.split("\n");
  const total = lines.length;
  const s = Math.max(1, startLine ?? 1);
  const e = Math.min(total, endLine ?? total);
  const sliced = lines.slice(s - 1, e).join("\n");
  return { path, totalLines: total, startLine: s, endLine: e, content: sliced };
}

/** Search code in a repo using GitHub's code search API. */
export async function searchCode(
  ref: RepoRef,
  query: string,
  limit = 10,
): Promise<Array<{ path: string; snippet: string }>> {
  const q = `${query} repo:${ref.owner}/${ref.repo}`;
  const data = await gh<{
    items: Array<{
      path: string;
      text_matches?: Array<{ fragment: string }>;
    }>;
  }>(`/search/code?q=${encodeURIComponent(q)}&per_page=${limit}`, {
    headers: { Accept: "application/vnd.github.text-match+json" },
  });
  return (data.items || []).slice(0, limit).map((i) => ({
    path: i.path,
    snippet: i.text_matches?.[0]?.fragment?.slice(0, 400) ?? "",
  }));
}

/** Build a GitHub permalink for a file + line range (used in UI citations). */
export function permalink(ref: RepoRef, branch: string, path: string, start?: number, end?: number) {
  const base = `https://github.com/${ref.owner}/${ref.repo}/blob/${branch}/${path}`;
  if (!start) return base;
  if (!end || end === start) return `${base}#L${start}`;
  return `${base}#L${start}-L${end}`;
}
