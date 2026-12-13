// Pure markdown manipulation used by /api/create (kept separate so it can be tested).
import { lineHash } from './linehash.mjs';

const FM_RE = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/;

/**
 * Insert `→ [[title]]` after the block whose last body line is `end` (1-based,
 * counted from just after the frontmatter, like the renderer does) and whose
 * hash is `hash`. Falls back to searching for the hash, then to a
 * "## Sub-pages" list at the end of the note.
 */
export function insertLink(raw, title, anchor) {
  const fm = (raw.match(FM_RE) || [''])[0];
  const lines = raw.slice(fm.length).split('\n');
  const link = `→ [[${title}]]`;

  let idx = -1;
  if (anchor && anchor.end) {
    const i = Number(anchor.end) - 1;
    if (i >= 0 && i < lines.length && lineHash(lines[i]) === anchor.hash) idx = i;
    else idx = lines.findIndex((l) => l.trim() && lineHash(l) === anchor.hash);
  }

  if (idx >= 0) {
    const ins = ['', link];
    if (lines[idx + 1] !== undefined && lines[idx + 1].trim() !== '') ins.push('');
    lines.splice(idx + 1, 0, ...ins);
    return { content: fm + lines.join('\n'), placed: 'inline' };
  }
  return { content: fm + addToSubpages(lines, title).join('\n'), placed: 'subpages' };
}

function addToSubpages(lines, title) {
  const item = `- [[${title}]]`;
  const h = lines.findIndex((l) => /^##\s+Sub-pages\s*$/i.test(l));
  if (h >= 0) {
    let j = h + 1;
    while (j < lines.length && !/^#{1,2}\s/.test(lines[j])) j++;
    let k = j - 1;
    while (k > h && lines[k].trim() === '') k--;
    lines.splice(k + 1, 0, ...(k === h ? ['', item] : [item]));
    return lines;
  }
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  lines.push('', '## Sub-pages', '', item, '');
  return lines;
}

export function newNote({ title, parent, body, date }) {
  const fm = [
    '---',
    `title: ${JSON.stringify(title)}`,
    parent ? `parent: ${JSON.stringify(`[[${parent}]]`)}` : null,
    'status: sub-node',
    'tags: [linux]',
    `created: ${date}`,
    '---',
  ].filter(Boolean);
  const text =
    String(body || '').trim() ||
    [
      '> [!abstract] Summary',
      '> What is it, and why does it matter?',
      '',
      '## Notes',
      '',
      '',
      '## Commands',
      '',
      '```bash',
      '',
      '```',
      '',
      '## Questions',
      '',
      '> [!question]- Question?',
      '> Answer.',
    ].join('\n');
  return [...fm, '', `# ${title}`, '', parent ? `**Parent:** [[${parent}]]` : '', '', text, ''].join('\n');
}
