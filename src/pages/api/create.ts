// POST /api/create  { title, parentTitle, parentFile, anchor?: {end, hash}, body? }
// Creates content/<title>.md and links it from the parent page, in one commit.
import type { APIRoute } from 'astro';
import { checkAuth, commitFiles, handle, HttpError, json, readFile, validFile, validTitle } from '../../lib/server';
import { insertLink, newNote, videoMarkdown } from '../../lib/insert.mjs';
import { urlFor } from '../../lib/vault.mjs';

export const prerender = false;

export const POST: APIRoute = ({ request }) =>
  handle(async () => {
    const denied = checkAuth(request);
    if (denied) return denied;

    const input = await request.json().catch(() => ({}));
    const title = validTitle(input.title);
    const parentTitle = input.parentTitle ? String(input.parentTitle) : null;
    const parentFile = input.parentFile ? validFile(input.parentFile) : null;
    const file = `${title}.md`;
    let video: string | null = null;
    if (input.video && String(input.video).trim()) {
      video = videoMarkdown(input.video, input.videoCaption);
      if (!video) throw new HttpError(400, "The video link doesn't look like a YouTube video.");
    }

    if (await readFile(file)) throw new HttpError(409, `A page called "${title}" already exists.`);

    const files = [{ file, content: newNote({ title, parent: parentTitle, body: input.body, video, date: new Date().toISOString().slice(0, 10) }) }];
    let placed = 'none';

    if (parentFile) {
      const parent = await readFile(parentFile);
      if (!parent) throw new HttpError(404, `Parent file "${parentFile}" not found in the repository.`);
      // Don't add a second link if the parent already links to it (e.g. clicking a "missing" link).
      const already = new RegExp(`\\[\\[${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\\\?[|#][^\\]]*)?\\]\\]`, 'i').test(parent.content);
      if (!already) {
        const res = insertLink(parent.content, title, input.anchor || null);
        files.push({ file: parentFile, content: res.content });
        placed = res.placed;
      } else placed = 'existing';
    }

    const sha = await commitFiles(files, `Add note: ${title}${parentTitle ? ` (under ${parentTitle})` : ''}`);
    return json({ ok: true, title, file, url: urlFor(title), commit: sha, placed });
  });
