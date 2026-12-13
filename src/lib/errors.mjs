// Error-message drill data: src/data/errors.yaml, with Markdown rendered and
// note titles resolved at build time.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { Marked } from 'marked';
import { getSite } from './site.mjs';
import { resolveTitle } from './vault.mjs';

const FILE = path.resolve('src/data/errors.yaml');
const md = new Marked({ gfm: true });
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
md.use({ renderer: { html: (t) => esc(t.text ?? t.raw ?? '') } });

export function getErrors() {
  const site = getSite();
  const list = YAML.parse(fs.readFileSync(FILE, 'utf8')) || [];
  const seen = new Set();
  return list.map((e) => {
    if (!e.id || !e.error || !e.cause || !e.fix) throw new Error(`errors.yaml: entry ${e.id || e.error} needs id, error, cause and fix`);
    if (seen.has(e.id)) throw new Error(`errors.yaml: duplicate id ${e.id}`);
    seen.add(e.id);
    const notes = (e.notes || [])
      .map((t) => site.byTitle.get(resolveTitle(t)))
      .filter(Boolean)
      .map((n) => ({ t: n.title, u: n.url, s: n.slug }));
    return {
      id: 'err:' + e.id,
      error: String(e.error),
      context: e.context ? String(e.context) : '',
      cause: md.parse(String(e.cause)),
      fix: md.parse(String(e.fix)),
      notes,
    };
  });
}
