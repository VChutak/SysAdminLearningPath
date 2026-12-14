// Exam coverage, worked out at build time WITHOUT changing any note.
//
// Exam objectives live in src/data/exams/*.yaml. A note is linked to an
// objective when the note's "Certification mapping" row for that exam
// (e.g. "| **RHCSA (EX200)** | Configure autofs ... |") matches the
// objective's `match` pattern, or its title matches `titles`, or the
// objective lists it under `notes`.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { getSite } from './site.mjs';

const DIR = path.resolve('src/data/exams');
const ORDER = ['rhcsa', 'linux-plus', 'lpic1', 'lfcs'];

/** Every "| **Exam** | text |" row of a note's certification table. */
function mappingRows(body) {
  const rows = [];
  for (const line of body.split('\n')) {
    const m = line.match(/^>?\s*\|\s*\*\*([^*|]+)\*\*\s*\|(.*)\|?\s*$/);
    if (!m) continue;
    const text = m[2]
      .replace(/\[\[([^\]|]+)(?:\\?\|([^\]]+))?\]\]/g, (_, a, b) => b || a)
      .replace(/[*_`]/g, '')
      .replace(/\\\|/g, '|')
      .replace(/\|\s*$/, '')
      .trim();
    rows.push({ label: m[1].trim(), text });
  }
  return rows;
}

function rx(src) {
  if (!src) return null;
  try {
    return new RegExp(src, 'i');
  } catch (e) {
    throw new Error(`Bad regular expression in exam file: ${src} (${e.message})`);
  }
}

let cache = null;

export function getExams() {
  const site = getSite();
  const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f)) : [];
  const stamp = site.stamp + ':' + files.map((f) => f + fs.statSync(path.join(DIR, f)).mtimeMs).join();
  if (cache && cache.stamp === stamp) return cache.data;

  const exams = files
    .map((f) => YAML.parse(fs.readFileSync(path.join(DIR, f), 'utf8')))
    .sort((a, b) => (ORDER.indexOf(a.id) + 1 || 99) - (ORDER.indexOf(b.id) + 1 || 99));

  const notes = site.reading
    .filter((n) => n.slug && !site.isSpine(n.title))
    .map((n) => ({ slug: n.slug, title: n.title, url: n.url, rows: mappingRows(n.body) }));
  const byTitle = new Map(notes.map((n) => [n.title.toLowerCase(), n]));

  const data = exams.map((exam) => {
    const rowFor = (n) =>
      n.rows
        .filter((r) => r.label.toLowerCase().startsWith(exam.row.toLowerCase()))
        .filter((r) => !/^not tested/i.test(r.text))
        .map((r) => `${r.label} ${r.text}`)
        .join(' \n ');
    const rows = new Map(notes.map((n) => [n.slug, rowFor(n)]));
    let i = 0;
    const sections = exam.sections.map((sec) => ({
      name: sec.name,
      note: sec.note || '',
      objectives: sec.objectives.map((o) => {
        const match = rx(o.match);
        const titles = rx(o.titles);
        const skip = new Set((o.skip || []).map((t) => t.toLowerCase()));
        const linked = new Map();
        for (const n of notes) {
          if (skip.has(n.title.toLowerCase())) continue;
          const row = rows.get(n.slug);
          if (match && row && match.test(row)) linked.set(n.slug, n);
          else if (titles && titles.test(n.title)) linked.set(n.slug, n);
        }
        for (const t of o.notes || []) {
          const n = byTitle.get(String(t).toLowerCase());
          if (n) linked.set(n.slug, n);
          else console.warn(`[exams] ${exam.id}: note "${t}" not found`);
        }
        return { id: `${exam.id}-${++i}`, text: o.text, notes: [...linked.values()].map((n) => n.slug) };
      }),
    }));
    return { id: exam.id, name: exam.name, code: exam.code || '', sections };
  });

  const used = new Set(data.flatMap((e) => e.sections.flatMap((s) => s.objectives.flatMap((o) => o.notes))));
  const noteInfo = Object.fromEntries(notes.filter((n) => used.has(n.slug)).map((n) => [n.slug, { t: n.title, u: n.url }]));
  cache = { stamp, data: { exams: data, notes: noteInfo } };
  return cache.data;
}
