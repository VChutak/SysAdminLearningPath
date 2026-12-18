#!/usr/bin/env node
// Writes the "## Sub-notes in reading order" section of every spine note
// (01-22, D01-D14): each sub-note under the spine, in roadmap order, with a one-line
// description taken from its "What you will be able to do" abstract (or its
// opening text). Also completes an existing "- **Children:**" line.
//
//   npm run spine-lists          rewrite the sections
//   npm run spine-lists -- --dry print what would change
//
// Re-run it after adding, moving or renaming a note. `npm run check` fails if a
// spine does not link every note under it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSite } from '../src/lib/site.mjs';
import { describe } from '../src/lib/text.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = path.join(ROOT, 'content');
const HEADING = '## Sub-notes in reading order';
const dry = process.argv.includes('--dry');

/** Notes under a spine as [depth, note], depth-first in roadmap order. */
export function spineTree(site, title, depth = 0, out = []) {
  for (const c of site.children(title)) {
    if (site.isSpine(c.title) || site.isTrackIndex(c.title)) continue;
    out.push([depth, c]);
    spineTree(site, c.title, depth + 1, out);
  }
  return out;
}

/** First sentence, at most ~150 characters, cut at a word boundary. */
function oneLine(text) {
  let s = text.replace(/\s+/g, ' ').trim().replace(/…$/, '');
  const dot = s.search(/[.!?](\s|$)/);
  if (dot > 0) s = s.slice(0, dot);
  if (s.length > 150) s = s.slice(0, s.lastIndexOf(' ', 147)).replace(/[,;:\s]+$/, '') + '…';
  return s;
}

/** One line about a note: first "be able to" bullet, else its opening text. */
function summary(note) {
  return oneLine(rawSummary(note));
}

function rawSummary(note) {
  const m = note.body.match(/\[!abstract\][^\n]*\n((?:>.*\n)+)/);
  if (m) {
    const first = m[1]
      .split('\n')
      .map((l) => l.replace(/^>\s*(?:[-*]\s*)?/, '').trim())
      .filter(Boolean)[0];
    if (first && first.length > 15) return first.replace(/\.$/, '');
  }
  return (describe(note.body, 150) || '').replace(/\.$/, '');
}

/** Linux spines (01-22) and DevOps spines (D01-D14); spines without sub-notes are skipped. */
export const isNumberedSpine = (t) => /^[DS]?\d\d - /.test(t);

function main() {
  const site = getSite();
  let changed = 0;
  for (const spine of site.spines.filter((s) => isNumberedSpine(s.title))) {
    const tree = spineTree(site, spine.title);
    if (!tree.length) continue;
    const file = path.join(CONTENT, spine.file);
    const raw = fs.readFileSync(file, 'utf8');

    const lines = tree.map(([d, n]) => {
      const text = summary(n);
      return `${'   '.repeat(d)}${d ? '-' : '1.'} [[${n.title}]]${text ? `: ${text}` : ''}`;
    });
    const section = [
      HEADING,
      '',
      'Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.',
      '',
      ...lines,
      '',
      '',
    ].join('\n');

    let out;
    const start = raw.indexOf(HEADING);
    if (start >= 0) {
      const next = raw.indexOf('\n## ', start + HEADING.length);
      out =
        raw.slice(0, start) +
        (next >= 0 ? section + raw.slice(next + 1) : section.replace(/\n+$/, '\n'));
    } else {
      // after the "Where each topic lives" table if there is one, else before the first section
      const where = raw.indexOf('\n## Where each topic lives');
      const from = where >= 0 ? where + 1 : 0;
      const at = raw.indexOf('\n## ', where >= 0 ? from + 3 : from);
      out =
        at >= 0
          ? raw.slice(0, at + 1) + section + raw.slice(at + 1)
          : raw.replace(/\n*$/, '\n\n') + section.replace(/\n+$/, '\n');
    }

    // complete an existing Children: line in Connections (top level only)
    const top = tree.filter(([d]) => d === 0).map(([, n]) => `[[${n.title}]]`).join(', ');
    out = out.replace(/^- \*\*Children:\*\*.*$/m, `- **Children:** ${top}`);

    if (out !== raw) {
      changed++;
      if (dry) console.log('would update', spine.file, `(${tree.length} sub-notes)`);
      else fs.writeFileSync(file, out);
    }
  }
  console.log(dry ? `${changed} spine notes would change` : `${changed} spine notes updated`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
