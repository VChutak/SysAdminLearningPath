// Build-time command cheat sheet, extracted from the notes' shell code blocks.
// Nothing is written back to the notes: edit them in Obsidian and the next
// build re-extracts everything.
import GithubSlugger from 'github-slugger';
import { getSite } from './site.mjs';

const SHELL = new Set(['bash', 'sh', 'shell', 'console', 'zsh']);
const KEYWORDS = new Set(
  'if then else elif fi for do done while until case esac function in select return break continue local declare readonly eof true false exit shift'.split(' '),
);
// words that start lines in shell blocks but aren't commands (config directives, example names)
const DENY = new Set(
  'accept blacklist bob bye cmd cmd1 cmd2 d header hello lab labdev listen location log main server show proxy_set_header postgres'.split(' '),
);
const PREFIX = new Set(['sudo', 'time', 'nohup', 'env', 'command', 'exec', 'doas']);

/** First real command word of a shell line ("sudo -u x FOO=1 systemctl ..." -> "systemctl"). */
function commandOf(line) {
  const w = line.replace(/^\$\s+/, '').trim().split(/\s+/);
  let i = 0;
  while (i < w.length) {
    if (PREFIX.has(w[i])) {
      i++;
      while (w[i] && w[i].startsWith('-')) i += w[i] === '-u' || w[i] === '-g' ? 2 : 1;
      continue;
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[i])) {
      i++;
      continue;
    }
    break;
  }
  return w[i] || '';
}

/** Split "cmd args   # comment" into code + comment (ignoring # inside quotes). */
function splitComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === q) q = null;
    } else if (c === "'" || c === '"') q = c;
    else if (c === '#' && i > 0 && /\s/.test(line[i - 1])) return [line.slice(0, i).trimEnd(), line.slice(i + 1).trim()];
  }
  return [line.trimEnd(), ''];
}

export const plainHeading = (h) =>
  h
    .replace(/\[\[([^\]|]+)\\?\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*]/g, '')
    .trim();

/** Yields { heading, anchor, lang, lines[] } for every fenced block whose language passes `accept`. */
export function* codeBlocks(body, accept) {
  const slugger = new GithubSlugger();
  let heading = '';
  let anchor = '';
  let fence = null;
  let lang = '';
  let buf = [];
  for (const raw of body.split('\n')) {
    const line = raw.replace(/^>\s?/, ''); // code inside callouts
    const f = line.match(/^\s*(```+|~~~+)\s*([\w+-]*)/);
    if (!fence && f) {
      fence = f[1];
      lang = f[2].toLowerCase();
      buf = [];
      continue;
    }
    if (fence) {
      if (line.trim().startsWith(fence)) {
        if (accept(lang)) yield { heading, anchor, lang, lines: buf };
        fence = null;
      } else buf.push(line);
      continue;
    }
    const h = raw.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (h) {
      heading = plainHeading(h[2]);
      anchor = slugger.slug(heading);
    }
  }
}

function parseBlock(lines) {
  const out = [];
  let lastComment = '';
  let heredoc = null;
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    const t = l.trim();
    if (heredoc) {
      if (t === heredoc) heredoc = null;
      continue;
    }
    if (!t) {
      lastComment = '';
      continue;
    }
    if (t.startsWith('#')) {
      lastComment = t.replace(/^#+\s*/, '');
      continue;
    }
    // join continuation lines
    let code = t;
    while (code.endsWith('\\') && i + 1 < lines.length) code = code.slice(0, -1).trimEnd() + ' ' + lines[++i].trim();
    const hd = code.match(/<<-?\s*['"]?([A-Za-z_]+)['"]?/);
    if (hd) heredoc = hd[1];
    const [c, comment] = splitComment(code.replace(/^\$\s+/, ''));
    out.push({ code: c, desc: comment || lastComment });
    lastComment = '';
  }
  return out;
}

let cache = null;

export function getCommands() {
  const site = getSite();
  if (cache && cache.stamp === site.stamp) return cache.data;

  // pass 1: collect candidate lines and how often each first word appears
  const raw = [];
  const firstCount = new Map();
  const inlineCount = new Map();
  for (const n of site.notes) {
    const prose = n.body.replace(/^(```|~~~)[\s\S]*?^\1/gm, '');
    for (const m of prose.matchAll(/`([^`\n]+)`/g)) {
      const w = commandOf(m[1]);
      if (w) inlineCount.set(w, (inlineCount.get(w) || 0) + 1);
    }
    for (const block of codeBlocks(n.body, (l) => SHELL.has(l))) {
      for (const e of parseBlock(block.lines)) {
        const cmd = commandOf(e.code);
        if (!cmd) continue;
        firstCount.set(cmd, (firstCount.get(cmd) || 0) + 1);
        raw.push({ ...e, cmd, note: n, heading: block.heading, anchor: block.anchor });
      }
    }
  }
  const isCommand = (w) =>
    (firstCount.get(w) || 0) >= 2 &&
    /^[a-z][a-z0-9._+-]*$/.test(w) &&
    !KEYWORDS.has(w) &&
    !DENY.has(w) &&
    (inlineCount.get(w) || 0) > 0 &&
    !(w.includes('.') && !/^(mkfs|fsck|mount)\./.test(w));

  // pass 2: group by command, dedupe identical lines
  const groups = new Map();
  for (const r of raw) {
    if (!isCommand(r.cmd) || r.code.length > 400) continue;
    if (!groups.has(r.cmd)) groups.set(r.cmd, { name: r.cmd, items: [], seen: new Set(), spines: new Set() });
    const g = groups.get(r.cmd);
    const key = r.code.replace(/\s+/g, ' ');
    if (g.seen.has(key)) continue;
    g.seen.add(key);
    const spine = site.spineOf(r.note.title);
    if (spine) g.spines.add(spine);
    g.items.push({ code: r.code, desc: r.desc, title: r.note.title, url: r.note.url + (r.anchor ? `#${r.anchor}` : ''), heading: r.heading, spine });
  }
  // compact form: notes table + items as tuples [code, desc, noteIndex, anchor, heading]
  const notes = [];
  const noteIdx = new Map();
  const ni = (it) => {
    const k = it.title;
    if (!noteIdx.has(k)) {
      noteIdx.set(k, notes.length);
      notes.push({ t: it.title, u: it.url.split('#')[0], s: it.spine ? site.spines.findIndex((x) => x.title === it.spine) : -1 });
    }
    return noteIdx.get(k);
  };
  const commands = [...groups.values()]
    .map((g) => ({
      name: g.name,
      items: g.items.map((it) => [it.code, it.desc, ni(it), it.url.split('#')[1] || '', it.heading]),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const data = { commands, notes, spines: site.spines.map((s) => s.title) };
  cache = { stamp: site.stamp, data };
  return data;
}
