// POST /api/video  { file, url, caption?, anchor?: {end, hash} }
// Embeds a YouTube video in an existing note: after the given block, or under "## Videos".
import type { APIRoute } from 'astro';
import { checkAuth, commitFiles, handle, HttpError, json, readFile, validFile } from '../../lib/server';
import { insertVideo, videoMarkdown } from '../../lib/insert.mjs';

export const prerender = false;

export const POST: APIRoute = ({ request }) =>
  handle(async () => {
    const denied = checkAuth(request);
    if (denied) return denied;
    const input = await request.json().catch(() => ({}));
    const file = validFile(input.file);
    const md = videoMarkdown(input.url, input.caption);
    if (!md) throw new HttpError(400, "That doesn't look like a YouTube video link.");
    const note = await readFile(file);
    if (!note) throw new HttpError(404, 'Note not found in the repository.');
    const res = insertVideo(note.content, md, input.anchor || null);
    const sha = await commitFiles([{ file, content: res.content }], `Add video to ${file.replace(/\.md$/, '')}`);
    return json({ ok: true, placed: res.placed, commit: sha, markdown: md });
  });
