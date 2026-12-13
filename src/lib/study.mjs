// Build-time study data, derived from the notes WITHOUT changing them:
//  - flashcards: every "> [!question]" callout (question = title, answer = body)
//  - checklist counts: every "- [ ]" task item
// Edit a note in Obsidian and the next build picks the changes up.
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { toHtml } from 'hast-util-to-html';
import remarkVault from './remark-vault.mjs';
import { getSite } from './site.mjs';
import { lineHash } from './linehash.mjs';

const text = (n) => (n.type === 'text' ? n.value : (n.children || []).map(text).join(''));
const hasClass = (n, c) => {
  const cls = n.properties?.className;
  return Array.isArray(cls) ? cls.includes(c) : cls === c;
};

/** Card id: stable as long as the note and question text stay the same. */
export function cardId(slug, question) {
  const q = question.replace(/\s+/g, ' ').trim();
  return `${slug}:${lineHash(q)}${lineHash(q.split('').reverse().join(''))}`;
}

function collector(sink) {
  return () => (tree) => {
    const walk = (node) => {
      for (const child of node.children || []) {
        if (child.type !== 'element') continue;
        if (hasClass(child, 'callout') && child.properties?.dataCallout === 'question') {
          const title = child.children.find((c) => hasClass(c, 'callout-title'));
          const body = child.children.find((c) => hasClass(c, 'callout-content'));
          const qNodes = title?.children?.[0]?.children || [];
          const NUM = /^\s*(?:Q?\d+[.):]|Q:)\s+/;
          const q = text({ children: qNodes }).trim().replace(NUM, '');
          if (q && body && body.children.length) {
            sink.cards.push({ q, qHtml: toHtml(qNodes).replace(NUM, ''), aHtml: toHtml(body.children) });
          }
          continue;
        }
        if (child.tagName === 'li' && hasClass(child, 'task-list-item')) sink.checks++;
        walk(child);
      }
    };
    walk(tree);
  };
}

let cache = null;

export async function getStudy() {
  const site = getSite();
  if (cache && cache.stamp === site.stamp) return cache.data;

  const notes = [];
  const cards = [];
  for (const n of site.reading) {
    const sink = { cards: [], checks: 0 };
    const md = await createMarkdownProcessor({
      remarkPlugins: [remarkVault],
      rehypePlugins: [collector(sink)],
      syntaxHighlight: false,
      smartypants: false,
    });
    await md.render(n.body);
    const slug = n.slug || 'index';
    const spine = site.spineOf(n.title);
    const seen = new Map();
    for (const c of sink.cards) {
      let id = cardId(slug, c.q);
      const k = (seen.get(id) || 0) + 1;
      seen.set(id, k);
      if (k > 1) id += `-${k}`;
      cards.push({ id, slug, note: n.title, url: n.url, spine, q: c.qHtml, a: c.aHtml });
    }
    notes.push({ slug, title: n.title, url: n.url, spine, isSpine: site.isSpine(n.title), runbook: !!n.runbook, cards: sink.cards.length, checks: sink.checks });
  }
  const spines = site.spines.map((s) => ({ title: s.title, url: s.url, slug: s.slug }));
  const data = { notes, cards, spines };
  cache = { stamp: site.stamp, data };
  return data;
}
