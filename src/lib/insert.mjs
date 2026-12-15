// Pure markdown manipulation used by the /api routes (kept separate so it can be tested).
import { lineHash } from './linehash.mjs';
import { parseYouTube, watchUrl } from './youtube.mjs';

const FM_RE = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/;

function split(raw) {
  const fm = (raw.match(FM_RE) || [''])[0];
  return { fm, lines: raw.slice(fm.length).split('\n') };
}

/**
 * Index of the block's last body line. `end` is 1-based, counted from just
 * after the frontmatter like the renderer does, and `hash` is that line's hash.
 * If the file changed since the page was built, it searches for the hash.
 */
function anchorIndex(lines, anchor) {
  if (!anchor || !anchor.end) return -1;
  const i = Number(anchor.end) - 1;
  if (i >= 0 && i < lines.length && lineHash(lines[i]) === anchor.hash) return i;
  return lines.findIndex((l) => l.trim() && lineHash(l) === anchor.hash);
}

function insertAt(lines, idx, block) {
  const ins = ['', ...block];
  if (lines[idx + 1] !== undefined && lines[idx + 1].trim() !== '') ins.push('');
  lines.splice(idx + 1, 0, ...ins);
}

/** Append `block` to a "## heading" section (created at the end if missing). */
function appendToSection(lines, heading, block, gap) {
  const h = lines.findIndex((l) => new RegExp(`^##\\s+${heading}\\s*$`, 'i').test(l));
  if (h >= 0) {
    let j = h + 1;
    while (j < lines.length && !/^#{1,2}\s/.test(lines[j])) j++;
    let k = j - 1;
    while (k > h && lines[k].trim() === '') k--;
    lines.splice(k + 1, 0, ...(k === h || gap ? ['', ...block] : block));
    return lines;
  }
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  lines.push('', `## ${heading}`, '', ...block, '');
  return lines;
}

/** Insert `→ [[title]]` after the anchored block, or into "## Sub-pages". */
export function insertLink(raw, title, anchor) {
  const { fm, lines } = split(raw);
  const idx = anchorIndex(lines, anchor);
  if (idx >= 0) {
    insertAt(lines, idx, [`→ [[${title}]]`]);
    return { content: fm + lines.join('\n'), placed: 'inline' };
  }
  return { content: fm + appendToSection(lines, 'Sub-pages', [`- [[${title}]]`], false).join('\n'), placed: 'subpages' };
}

/** Markdown for an embedded video (Obsidian renders this as an embed too). */
export function videoMarkdown(url, caption) {
  const yt = parseYouTube(url);
  if (!yt) return null;
  const alt = String(caption || '').replace(/[\[\]\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  return `![${alt}](${watchUrl(yt)})`;
}

/** Insert a video after the anchored block, or into "## Videos". */
export function insertVideo(raw, md, anchor) {
  const { fm, lines } = split(raw);
  const idx = anchorIndex(lines, anchor);
  if (idx >= 0) {
    insertAt(lines, idx, [md]);
    return { content: fm + lines.join('\n'), placed: 'inline' };
  }
  return { content: fm + appendToSection(lines, 'Videos', [md], true).join('\n'), placed: 'videos' };
}

export function newNote({ title, parent, body, date, video }) {
  const fm = [
    '---',
    `title: ${JSON.stringify(title)}`,
    parent ? `parent: ${JSON.stringify(`[[${parent}]]`)}` : null,
    'status: sub-node',
    'tags: [linux]',
    "author: me",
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
  const vid = video ? ['', '## Videos', '', video] : [];
  return [...fm, '', `# ${title}`, '', parent ? `**Parent:** [[${parent}]]` : '', '', text, ...vid, ''].join('\n');
}

/** A new runbook: a procedure you can follow step by step in run mode. */
export function newRunbook({ title, date, related = [] }) {
  const links = related.length ? related.map((r) => `- [[${r}]]`).join('\n') : '- ';
  return [
    '---',
    `title: ${JSON.stringify(title)}`,
    'type: runbook',
    'tags: [runbook]',
    "author: me",
    `created: ${date}`,
    '---',
    '> [!abstract] Goal',
    '> What this runbook achieves and when to use it.',
    '',
    '## Before you start',
    '',
    '- [ ] Access needed (root / sudo, which host)',
    '- [ ] Snapshot or backup taken, if anything can break',
    '',
    '## Steps',
    '',
    '### 1. First step',
    '',
    'What you do and why.',
    '',
    '```bash',
    '',
    '```',
    '',
    '### 2. Next step',
    '',
    '```bash',
    '',
    '```',
    '',
    '## Verify',
    '',
    'How you prove it worked.',
    '',
    '```bash',
    '',
    '```',
    '',
    '## Roll back',
    '',
    'How to undo it if something goes wrong.',
    '',
    '## Pitfalls',
    '',
    '- ',
    '',
    '## Related notes',
    '',
    links,
    '',
  ].join('\n');
}
