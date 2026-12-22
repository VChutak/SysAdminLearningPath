// Shared, framework-free helpers for reading the Obsidian vault in /content.
// Used by the remark plugin (astro.config.mjs) and by the pages at build time.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

export const CONTENT_DIR = path.join(process.cwd(), 'content');
export const CANVAS_FILE = 'Linux-Roadmap.canvas';
export const INDEX_TITLE = 'Linux Roadmap';
/**
 * Learning tracks. Linux comes first; DevOps builds on it. A track has an index
 * note and a canvas; its spines are "NN - Name" (Linux) or "DNN - Name" (DevOps),
 * or any note with `track:` in its frontmatter.
 */
export const TRACKS = [
  { id: 'linux', name: 'Linux Sysadmin', index: 'Linux Roadmap', canvas: 'Linux-Roadmap.canvas', spineRe: /^\d{2} - / },
  { id: 'devops', name: 'DevOps', index: 'DevOps Roadmap', canvas: 'DevOps-Roadmap.canvas', spineRe: /^D\d{2} - / },
  { id: 'security', name: 'Security', index: 'Security Roadmap', canvas: 'Security-Roadmap.canvas', spineRe: /^S\d{2} - / },
  // a mini track: shown on the home page like the others, but never part of the study plan or calendar
  { id: 'network', name: 'Networking', index: 'Networking Roadmap', canvas: 'Networking-Roadmap.canvas', spineRe: /^N\d{2} - /, mini: true },
];
/** Sub-folder of the vault that holds runbooks (step-by-step procedures). */
export const RUNBOOK_DIR = 'Runbooks';

/** All note files, relative to content/: the top level plus Runbooks/. */
export function noteFiles() {
  const top = fs.readdirSync(CONTENT_DIR).filter((f) => f.endsWith('.md'));
  const rbDir = path.join(CONTENT_DIR, RUNBOOK_DIR);
  const rb = fs.existsSync(rbDir) ? fs.readdirSync(rbDir).filter((f) => f.endsWith('.md')).map((f) => `${RUNBOOK_DIR}/${f}`) : [];
  return [...top, ...rb];
}
export const isRunbookFile = (file) => String(file || '').startsWith(RUNBOOK_DIR + '/');

/** Title -> URL slug. Must stay in sync with src/lib/slug.ts (used by the API). */
export function slugify(title) {
  return String(title)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function urlFor(title) {
  if (title === INDEX_TITLE) return '/';
  return `/${slugify(title)}/`;
}

/** Loose key used to match link targets to titles/aliases. */
export function looseKey(s) {
  return String(s)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/)
    .filter((t) => t && t !== 'and')
    .join(' ');
}

const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export function splitFrontmatter(raw) {
  const m = raw.match(FM_RE);
  if (!m) return { data: {}, body: raw, fmText: '' };
  let data = {};
  try {
    data = YAML.parse(m[1]) || {};
  } catch {
    data = {};
  }
  return { data, body: raw.slice(m[0].length), fmText: m[0] };
}

/** Strip [[ ]] from a frontmatter link value like "[[Parent]]". */
export function unlink(v) {
  if (!v) return null;
  const s = String(v).trim();
  const m = s.match(/^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/);
  return (m ? m[1] : s).trim() || null;
}

let cache = null;

/** Normalize a frontmatter `verified:` value to YYYY-MM-DD, or null. */
export function verifiedDate(v) {
  if (!v) return null;
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  const m = String(v).match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : null;
}

/** Load every note's frontmatter + body. Cached until the folder changes. */
export function loadVault() {
  const files = noteFiles();
  const stamp = files.length + ':' + files.reduce((a, f) => a + fs.statSync(path.join(CONTENT_DIR, f)).mtimeMs, 0);
  if (cache && cache.stamp === stamp) return cache;

  const notes = files.map((file) => {
    const raw = fs.readFileSync(path.join(CONTENT_DIR, file), 'utf8');
    const { data, body } = splitFrontmatter(raw);
    const title = String(data.title || path.basename(file, '.md')).trim();
    const aliases = Array.isArray(data.aliases) ? data.aliases.map(String) : data.aliases ? [String(data.aliases)] : [];
    return {
      file,
      title,
      slug: title === INDEX_TITLE ? '' : slugify(title),
      url: urlFor(title),
      aliases,
      parent: unlink(data.parent),
      order: typeof data.order === 'number' ? data.order : null,
      status: data.status || null,
      track: data.track ? String(data.track) : null,
      // a planned page is an outline: kept out of plans and statistics until written
      planned: data.planned === true,
      // your own pages (author: me): labelled, kept out of flashcards, plans and estimates
      mine: data.author === 'me',
      // how hard the note is (easy | medium | hard): weights its study time
      difficulty: ['easy', 'medium', 'hard'].includes(data.difficulty) ? data.difficulty : null,
      // priority: later = depth you can skip to be job-ready, studied after the core
      later: data.priority === 'later',
      requires: (Array.isArray(data.requires) ? data.requires : data.requires ? [data.requires] : []).map(unlink).filter(Boolean),
      runbook: isRunbookFile(file) || data.type === 'runbook',
      // date the facts in the note were last checked (YYYY-MM-DD), or null if never
      verified: verifiedDate(data.verified),
      body,
    };
  });

  const exact = new Map();
  const loose = new Map();
  const add = (name, title, strong) => {
    if (!name) return;
    const e = String(name).toLowerCase().trim();
    if (strong || !exact.has(e)) exact.set(e, title);
    const k = looseKey(name);
    if (k && (strong || !loose.has(k))) loose.set(k, title);
  };
  // file names / titles win over aliases
  for (const n of notes) for (const a of n.aliases) add(a, n.title, false);
  for (const n of notes) {
    add(path.basename(n.file, '.md'), n.title, true);
    add(n.title, n.title, true);
  }

  const byTitle = new Map(notes.map((n) => [n.title, n]));
  cache = { stamp, notes, byTitle, exact, loose };
  return cache;
}

/** Resolve a wikilink target to a note title, or null if no such note. */
export function resolveTitle(target) {
  if (!target) return null;
  const t = String(target).trim();
  if (/\.canvas$/i.test(t)) return '__CANVAS__';
  const v = loadVault();
  const tries = [t, t.replace(/\s*\([^)]*\)\s*$/, '')];
  for (const x of tries) {
    const e = v.exact.get(x.toLowerCase());
    if (e) return e;
    const l = v.loose.get(looseKey(x));
    if (l) return l;
  }
  return null;
}

/** Parse every [[wikilink]] in a markdown string (skipping fenced/inline code). */
export function extractLinks(md) {
  const noCode = md.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`/g, '');
  const out = [];
  for (const m of noCode.matchAll(/!?\[\[([^\]]+?)\]\]/g)) {
    const inner = m[1].replace(/\\\|/g, '|');
    const target = inner.split('|')[0].split('#')[0].trim();
    if (target) out.push(target);
  }
  return out;
}

/** Read the Obsidian canvas (or null if missing). */
export function loadCanvas(file = CANVAS_FILE) {
  try {
    return JSON.parse(fs.readFileSync(path.join(CONTENT_DIR, file), 'utf8'));
  } catch {
    return null;
  }
}
