// Server-only helpers for the /api routes: password check + GitHub commits.
import { createHash, timingSafeEqual } from 'node:crypto';

export const env = (k: string) => process.env[k] || (import.meta.env as any)[k] || '';

export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

export function checkAuth(request: Request): Response | null {
  const expected = env('EDIT_PASSWORD');
  if (!expected) return json({ error: 'Editing is disabled: EDIT_PASSWORD is not set on the server.' }, 503);
  const given = request.headers.get('x-edit-password') || '';
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  if (!timingSafeEqual(a, b)) return json({ error: 'Wrong password.' }, 401);
  return null;
}

export function repoConfig() {
  const token = env('GITHUB_TOKEN');
  const repo =
    env('GITHUB_REPO') || (env('VERCEL_GIT_REPO_OWNER') && env('VERCEL_GIT_REPO_SLUG') ? `${env('VERCEL_GIT_REPO_OWNER')}/${env('VERCEL_GIT_REPO_SLUG')}` : '');
  const branch = env('GITHUB_BRANCH') || env('VERCEL_GIT_COMMIT_REF') || 'main';
  const dir = env('CONTENT_DIR') || 'content';
  if (!token || !repo) throw new HttpError(503, 'Saving is not configured: set GITHUB_TOKEN (and GITHUB_REPO if not deployed from GitHub via Vercel).');
  return { token, repo, branch, dir };
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function gh(path: string, init: RequestInit = {}) {
  const { token, repo } = repoConfig();
  const base = env('GITHUB_API_URL') || 'https://api.github.com';
  const res = await fetch(`${base}/repos/${repo}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'sysadmin-learning-path',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
    },
  });
  if (res.status === 404) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status === 409 || res.status === 422 ? 409 : 502, `GitHub: ${data.message || res.statusText}`);
  return data;
}

const encPath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export async function readFile(file: string): Promise<{ content: string; sha: string } | null> {
  const { dir, branch } = repoConfig();
  const data = await gh(`/contents/${encPath(`${dir}/${file}`)}?ref=${encodeURIComponent(branch)}`);
  if (!data) return null;
  return { content: Buffer.from(data.content, 'base64').toString('utf8'), sha: data.sha };
}

export async function writeFile(file: string, content: string, sha: string | undefined, message: string) {
  const { dir, branch } = repoConfig();
  return gh(`/contents/${encPath(`${dir}/${file}`)}`, {
    method: 'PUT',
    body: JSON.stringify({ message, content: Buffer.from(content, 'utf8').toString('base64'), sha, branch }),
  });
}

/** Commit several files in ONE commit (so Vercel builds once). */
export async function commitFiles(files: { file: string; content: string }[], message: string) {
  const { dir, branch } = repoConfig();
  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = await gh(`/git/ref/heads/${encodeURIComponent(branch)}`);
    if (!ref) throw new HttpError(502, `Branch "${branch}" not found.`);
    const head = ref.object.sha;
    const commit = await gh(`/git/commits/${head}`);
    const tree = await gh(`/git/trees`, {
      method: 'POST',
      body: JSON.stringify({
        base_tree: commit.tree.sha,
        tree: files.map((f) => ({ path: `${dir}/${f.file}`, mode: '100644', type: 'blob', content: f.content })),
      }),
    });
    const created = await gh(`/git/commits`, { method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [head] }) });
    try {
      await gh(`/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: created.sha }) });
      return created.sha as string;
    } catch (e) {
      if (attempt === 2) throw e; // someone pushed in between: retry on the new head
    }
  }
}

const BAD = /[\\/:*?"<>|#^[\]]/;
export function validTitle(title: unknown): string {
  const t = String(title ?? '').replace(/\s+/g, ' ').trim();
  if (!t) throw new HttpError(400, 'Please enter a page name.');
  if (t.length > 120) throw new HttpError(400, 'That name is too long (max 120 characters).');
  if (BAD.test(t) || t.startsWith('.')) throw new HttpError(400, 'Page names cannot contain \\ / : * ? " < > | # ^ [ ] or start with a dot.');
  return t;
}

export function validFile(file: unknown): string {
  const f = String(file ?? '');
  // A top-level note, or one in the Runbooks/ folder. Nothing else.
  if (!/^(Runbooks\/)?[^/\\.][^/\\]*\.md$/.test(f)) throw new HttpError(400, 'Invalid file.');
  return f;
}

export function handle(fn: () => Promise<Response>) {
  return fn().catch((e) => {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Unexpected server error.' }, 500);
  });
}

/* ---------- personal data on a separate branch (progress sync) ---------- */
// Stored on its own orphan branch so it never touches the notes and, with
// vercel.json's git.deploymentEnabled, never triggers a deployment.
export const DATA_BRANCH = () => env('PROGRESS_BRANCH') || 'progress-data';

export async function readDataFile(path: string): Promise<{ content: string; sha: string } | null> {
  const data = await gh(`/contents/${encPath(path)}?ref=${encodeURIComponent(DATA_BRANCH())}`);
  if (!data) return null;
  return { content: Buffer.from(data.content, 'base64').toString('utf8'), sha: data.sha };
}

export async function writeDataFile(path: string, content: string, sha: string | undefined, message: string) {
  const branch = DATA_BRANCH();
  const ref = await gh(`/git/ref/heads/${encodeURIComponent(branch)}`);
  if (!ref) {
    // first save: create the orphan branch holding just this file
    const tree = await gh(`/git/trees`, {
      method: 'POST',
      body: JSON.stringify({ tree: [{ path, mode: '100644', type: 'blob', content }] }),
    });
    const commit = await gh(`/git/commits`, { method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [] }) });
    await gh(`/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commit.sha }) });
    return;
  }
  await gh(`/contents/${encPath(path)}`, {
    method: 'PUT',
    body: JSON.stringify({ message, content: Buffer.from(content, 'utf8').toString('base64'), sha, branch }),
  });
}
