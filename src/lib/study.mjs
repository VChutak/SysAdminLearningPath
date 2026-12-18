// Build-time study data, derived from the notes WITHOUT changing them:
//  - flashcards: every "> [!question]" callout (question = title, answer = body)
//  - hands-on tasks: every "- [ ]" task item (count, and the text for task recall)
// Edit a note in Obsidian and the next build picks the changes up.
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { toHtml } from 'hast-util-to-html';
import remarkVault from './remark-vault.mjs';
import { getSite } from './site.mjs';
import { lineHash } from './linehash.mjs';
import { noteEffort } from './effort.mjs';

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

// The task text exactly as the page's checklist code reads it (nested lists left
// out, spaces collapsed), so the ids made here match the ids of the checkboxes.
function taskText(li) {
  const t = (n) => (n.type === 'text' ? n.value : n.type === 'element' && (n.tagName === 'ul' || n.tagName === 'ol') ? '' : (n.children || []).map(t).join(''));
  return t(li).replace(/\s+/g, ' ').trim();
}

function collector(sink) {
  return () => (tree) => {
    // tasks: every task item in page order, callouts included
    const tasks = (node) => {
      for (const child of node.children || []) {
        if (child.type !== 'element') continue;
        if (child.tagName === 'li' && hasClass(child, 'task-list-item')) sink.tasks.push(taskText(child));
        tasks(child);
      }
    };
    tasks(tree);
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
        if (hasClass(child, 'callout') && child.properties?.dataCallout === 'output') {
          const title = child.children.find((c) => hasClass(c, 'callout-title'));
          const body = child.children.find((c) => hasClass(c, 'callout-content'));
          const ans = body?.children.find((c) => hasClass(c, 'output-answer'));
          const ansBody = ans?.children.find((c) => hasClass(c, 'output-answer-body'));
          const qNodes = title?.children?.[0]?.children || [];
          const q = text({ children: qNodes }).trim();
          const shown = (body?.children || []).filter((c) => c !== ans);
          if (q && ansBody && ansBody.children.length) {
            sink.cards.push({ q: q + ' ' + text({ children: shown }).slice(0, 200), qHtml: toHtml(qNodes) + '<div class="card-output">' + toHtml(shown) + '</div>', aHtml: toHtml(ansBody.children), kind: 'output' });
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
  const tasks = [];
  for (const n of site.reading) {
    const sink = { cards: [], checks: 0, tasks: [] };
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
    for (const c of n.mine ? [] : sink.cards) {
      let id = cardId(slug, c.q);
      const k = (seen.get(id) || 0) + 1;
      seen.set(id, k);
      if (k > 1) id += `-${k}`;
      cards.push({ id, slug, note: n.title, url: n.url, spine, q: c.qHtml, a: c.aHtml, ...(c.kind ? { kind: c.kind } : {}) });
    }
    notes.push({
      slug, title: n.title, url: n.url, file: n.file, spine, isSpine: site.isSpine(n.title), runbook: !!n.runbook, ...(n.mine ? { mine: true } : {}), cards: n.mine ? 0 : sink.cards.length, checks: sink.checks, ...(() => { const e = noteEffort(n.body, n.difficulty || undefined); return { min: e.total, raw: e.raw, lv: e.level }; })(), ...(n.later ? { later: true } : {}),
      track: site.trackOf(n.title), planned: !!n.planned, isIndex: slug === 'index' || site.isTrackIndex(n.title),
      requires: site.requiresOf(n.title).map((t) => site.byTitle.get(t)?.slug).filter(Boolean),
    });
    // task ids as the page makes them: slug:hash, with -2, -3 for repeated texts
    const tseen = new Map();
    sink.tasks.forEach((t, i) => {
      let id = `${slug}:${lineHash(t)}`;
      const k = (tseen.get(id) || 0) + 1;
      tseen.set(id, k);
      if (k > 1) id += `-${k}`;
      tasks.push({ id, slug, n: i + 1, t });
    });
  }
  // related notes, both directions of [[links]], spines left out: for linking questions
  const bySlug = new Map(notes.map((x) => [x.slug, x]));
  const rel = new Map(notes.map((x) => [x.slug, new Set()]));
  for (const n of site.reading) {
    for (const b of site.backlinks(n.title)) {
      const x = n.slug || 'index', y = b.slug || 'index';
      if (x === y || !bySlug.has(x) || !bySlug.has(y) || bySlug.get(x).isSpine || bySlug.get(y).isSpine || x === 'index' || y === 'index') continue;
      rel.get(x).add(y);
      rel.get(y).add(x);
    }
  }
  for (const x of notes) x.links = [...rel.get(x.slug)];
  const spines = site.spines.map((s) => ({ title: s.title, url: s.url, slug: s.slug, track: s.track, planned: !!s.planned, requires: site.requiresOf(s.title).map((t) => site.byTitle.get(t)?.slug).filter(Boolean) }));
  const tracks = site.tracks.map((t) => ({ id: t.id, name: t.name, index: t.index, url: t.note?.url || '/' }));
  const data = { notes, cards, spines, tasks, tracks };
  cache = { stamp: site.stamp, data };
  return data;
}
