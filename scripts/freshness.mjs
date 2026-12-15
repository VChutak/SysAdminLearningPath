#!/usr/bin/env node
// Freshness report: notes whose `verified:` date is old or missing, and
// product versions mentioned in notes that have reached end of life.
// Usage: node scripts/freshness.mjs [--days 180] [--offline fixture.json] [--out report.md]
// Exits 0 always: this is a to-do list, not a gate. Many old versions are
// mentioned on purpose ("since Ubuntu 22.04 ..."), so a person decides.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const DAYS = Number(opt('--days', 180));
const OFFLINE = opt('--offline');
const OUT = opt('--out');
const DIR = 'content';

// endoflife.date product -> how its versions appear in prose
const PRODUCTS = {
  ubuntu: /\bUbuntu (\d{2}\.\d{2})\b/g,
  debian: /\bDebian (\d{1,2})\b/g,
  nginx: /\bnginx (1\.\d{1,2})\b/gi,
  python: /\bPython (3\.\d{1,2})\b/g,
  go: /\bGo (1\.\d{1,2})\b/g,
  nodejs: /\bNode(?:\.js)? (\d{2})\b/g,
  postgresql: /\bPostgreSQL (\d{2})\b/g,
  kubernetes: /\bKubernetes (1\.\d{2})\b/g,
  'docker-engine': /\bDocker (?:Engine )?(\d{2})\b/g,
  rhel: /\bRHEL (\d{1,2})\b/g,
};

const notes = readdirSync(DIR).filter((f) => f.endsWith('.md'));
const today = new Date();
const stale = [];
const mentions = {}; // product -> version -> Set(note)
for (const f of notes) {
  const raw = readFileSync(join(DIR, f), 'utf8');
  const fm = raw.match(/^---\n([\s\S]*?)\n---/);
  const v = fm && fm[1].match(/^verified:\s*["']?(\d{4}-\d{2}-\d{2})/m);
  const age = v ? Math.floor((today - new Date(v[1])) / 864e5) : null;
  if (age === null || age > DAYS) stale.push({ note: f.replace(/\.md$/, ''), date: v ? v[1] : null, age });
  for (const [p, re] of Object.entries(PRODUCTS)) {
    for (const m of raw.matchAll(re)) ((mentions[p] ??= {})[m[1]] ??= new Set()).add(f.replace(/\.md$/, ''));
  }
}

async function cycles(p) {
  if (OFFLINE) return JSON.parse(readFileSync(OFFLINE, 'utf8'))[p] ?? null;
  try {
    const r = await fetch(`https://endoflife.date/api/${p}.json`);
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
const isEol = (c) => c.eol === true || (typeof c.eol === 'string' && new Date(c.eol) < today);

const eolRows = [];
const unreachable = [];
for (const [p, vers] of Object.entries(mentions)) {
  const data = await cycles(p);
  if (!data) { unreachable.push(p); continue; }
  for (const [ver, set] of Object.entries(vers)) {
    const c = data.find((x) => String(x.cycle) === ver);
    if (c && isEol(c)) eolRows.push({ p, ver, eol: c.eol === true ? 'yes' : c.eol, notes: [...set].sort() });
  }
}

stale.sort((a, b) => (b.age ?? 1e9) - (a.age ?? 1e9));
const L = [];
L.push('# Content freshness report', '', `Generated ${today.toISOString().slice(0, 10)}.`, '');
L.push(`## Notes to re-verify (${stale.length})`, '', `No \`verified:\` date, or one older than ${DAYS} days. Re-run the commands, then update the date.`, '');
const missing = stale.filter((s) => !s.date);
const old = stale.filter((s) => s.date);
for (const s of old) L.push(`- [ ] ${s.note}: verified ${s.date} (${s.age} days ago)`);
if (missing.length) L.push(`- ${missing.length} notes have no verified date yet.`);
L.push('', `## End-of-life versions mentioned (${eolRows.length})`, '', 'A mention can be deliberate history. Change it only where the note tells the reader to use that version.', '');
for (const r of eolRows) L.push(`- [ ] ${r.p} ${r.ver} (end of life: ${r.eol}): ${r.notes.join(', ')}`);
if (unreachable.length) L.push('', `Could not get release data for: ${unreachable.join(', ')}.`);
const md = L.join('\n') + '\n';
if (OUT) writeFileSync(OUT, md);
process.stdout.write(md);
