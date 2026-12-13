// GET /api/page?file=X.md -> { content, sha }   (latest version from GitHub)
// PUT /api/page { file, content, sha }          -> commits the edit
import type { APIRoute } from 'astro';
import { checkAuth, handle, HttpError, json, readFile, validFile, writeFile } from '../../lib/server';

export const prerender = false;

export const GET: APIRoute = ({ request, url }) =>
  handle(async () => {
    const denied = checkAuth(request);
    if (denied) return denied;
    const file = validFile(url.searchParams.get('file'));
    const f = await readFile(file);
    if (!f) throw new HttpError(404, 'File not found in the repository.');
    return json(f);
  });

export const PUT: APIRoute = ({ request }) =>
  handle(async () => {
    const denied = checkAuth(request);
    if (denied) return denied;
    const input = await request.json().catch(() => ({}));
    const file = validFile(input.file);
    if (typeof input.content !== 'string' || !input.content.trim()) throw new HttpError(400, 'Content is empty.');
    if (!input.sha) throw new HttpError(400, 'Missing sha; reload the editor.');
    try {
      await writeFile(file, input.content.replace(/\r\n/g, '\n'), input.sha, `Edit note: ${file.replace(/\.md$/, '')}`);
    } catch (e: any) {
      if (e instanceof HttpError && e.status === 409) throw new HttpError(409, 'This page changed since you opened it. Copy your text, reopen the editor and try again.');
      throw e;
    }
    return json({ ok: true });
  });
