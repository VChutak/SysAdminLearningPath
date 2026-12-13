// Streams an answer from /api/ask. Calls onText with the text so far; resolves
// with the whole answer, or throws with a readable message.
import { Marked } from 'marked';

export const hasKey = () => !!localStorage.getItem('editPassword');

export async function streamAsk(body: Record<string, unknown>, onText: (all: string) => void, signal?: AbortSignal) {
  const res = await fetch('/api/ask', {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', 'x-edit-password': localStorage.getItem('editPassword') || '' },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      localStorage.removeItem('editPassword');
      document.documentElement.classList.remove('can-edit');
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += dec.decode(value, { stream: true });
    onText(out.replace(/\n*\[\[error\]\][\s\S]*$/, ''));
  }
  const err = out.match(/\[\[error\]\]\s*([\s\S]*)$/);
  if (err) throw new Error(err[1].trim());
  return out;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const md = new Marked({ gfm: true });
md.use({ renderer: { html: (t: any) => esc(t.text ?? t.raw ?? '') } });
/** Markdown from the model, with raw HTML shown as text. */
export const renderMd = (s: string) => md.parse(s) as string;
export { esc };
