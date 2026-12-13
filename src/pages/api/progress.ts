// GET  /api/progress          -> { state }
// POST /api/progress { state } -> merges with the stored copy, saves if changed, returns { state }
// Stored as progress.json on the "progress-data" branch (never deployed, never touches the notes).
import type { APIRoute } from 'astro';
import { checkAuth, handle, HttpError, json, readDataFile, writeDataFile } from '../../lib/server';
import { emptyState, merge, normalize, stable } from '../../lib/progress-merge.mjs';

export const prerender = false;
const FILE = 'progress.json';

async function load() {
  const f = await readDataFile(FILE);
  if (!f) return { state: emptyState(), sha: undefined as string | undefined };
  try {
    return { state: normalize(JSON.parse(f.content)), sha: f.sha };
  } catch {
    return { state: emptyState(), sha: f.sha };
  }
}

export const GET: APIRoute = ({ request }) =>
  handle(async () => {
    const denied = checkAuth(request);
    if (denied) return denied;
    return json({ state: (await load()).state });
  });

export const POST: APIRoute = ({ request }) =>
  handle(async () => {
    const denied = checkAuth(request);
    if (denied) return denied;
    const input = await request.json().catch(() => null);
    if (!input || typeof input.state !== 'object') throw new HttpError(400, 'Missing state.');
    if (JSON.stringify(input.state).length > 5_000_000) throw new HttpError(413, 'Progress data is too large.');

    for (let attempt = 0; attempt < 3; attempt++) {
      const { state: stored, sha } = await load();
      const merged = merge(stored, input.state);
      const text = stable(merged);
      if (text === stable(stored)) return json({ state: merged, saved: false });
      try {
        await writeDataFile(FILE, text, sha, `Progress sync ${new Date().toISOString()}`);
        return json({ state: merged, saved: true });
      } catch (e) {
        if (!(e instanceof HttpError && e.status === 409) || attempt === 2) throw e; // another device saved first: merge again
      }
    }
    throw new HttpError(409, 'Could not save progress, try again.');
  });
