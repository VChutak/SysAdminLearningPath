// Drill items, built in the browser from /data/commands.json and /data/errors.json.
// Shared by the drill page and the dashboard (problem spots, due counts).
// Ids are derived from the command text, so they survive rebuilds:
//   cmd:<hash>  type the whole command      opt:<hash>  fill in the options
//   err:<id>    error message -> cause and fix
//   fill:<hash> a config block with one part blanked (from /data/fill.json)

export type CmdTuple = [string, string, number, string, string];
export type CommandsData = { commands: { name: string; items: CmdTuple[] }[]; notes: { t: string; u: string; s: number }[]; spines: string[] };
export type ErrorItem = { id: string; error: string; context: string; cause: string; fix: string; notes: { t: string; u: string; s: string }[] };
export type Mode = 'cmd' | 'opt' | 'err' | 'fill';
export type FillItem = {
  id: string;
  kind: 'fill';
  /** key: a directive name; cron: the schedule; opts: mount options; fstype; rule: a sudoers rule */
  blank: 'key' | 'cron' | 'opts' | 'fstype' | 'rule';
  lang: string;
  lines: string[];
  li: number;
  at: number;
  ans: string;
  note: number;
  anchor: string;
  heading: string;
};
export type FillData = {
  blocks: { lang: string; lines: string[]; note: number; anchor: string; heading: string }[];
  items: { id: string; b: number; kind: FillItem['blank']; li: number; at: number; ans: string }[];
  notes: { t: string; u: string; s: number }[];
  spines: string[];
};

export type CmdItem = {
  id: string;
  kind: 'cmd' | 'opt';
  code: string;
  desc: string;
  note: number;
  anchor: string;
  heading: string;
  name: string;
  /** opt only: the indexes of the option tokens to fill in */
  blanks?: number[];
};

export function hash(s: string) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** What the check ignores: prompt, sudo, spacing, curly quotes, a trailing semicolon. */
export function norm(s: string) {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/^\s*[$#]\s+/, '')
    .replace(/^sudo\s+/, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*;\s*$/, '')
    .trim();
}
export const tokens = (s: string) => norm(s).replace(/"/g, "'").split(' ').filter(Boolean);

/** An option token: -x, -abc, --long, --long=value (not a lone "-" or "--", not a negative number). */
export const isOption = (t: string) => /^--?[A-Za-z]/.test(t);

/** Options as a set, with bundled short flags split: "-la" -> "-l -a". Order does not matter. */
export function optionSet(ts: string[]) {
  const out: string[] = [];
  for (const t of ts) {
    if (/^-[A-Za-z]{2,}$/.test(t)) for (const c of t.slice(1)) out.push('-' + c);
    else out.push(t);
  }
  return out.sort();
}

// demo lines whose "description" is really their output (echo "abc"  # abc) don't make good prompts
const DEMO = new Set(['echo', 'printf', 'cd', 'true', 'false', 'exit']);
function goodDesc(desc: string, code: string) {
  const d = desc.replace(/^\d+[.)]\s*/, '').trim();
  const words = d.match(/[A-Za-z]{2,}/g) || [];
  if (words.length < 2 || d.length < 8) return false;
  if (code.includes(d) || !/^[A-Za-z]/.test(d)) return false;
  return true;
}

let cmdCache: { data: CommandsData; cmd: CmdItem[]; opt: CmdItem[] } | null = null;

export function buildCommandItems(d: CommandsData) {
  if (cmdCache?.data === d) return cmdCache;
  const seen = new Set<string>();
  const cmd: CmdItem[] = [];
  const opt: CmdItem[] = [];
  for (const c of d.commands) {
    if (DEMO.has(c.name)) continue;
    for (const [code, desc, note, anchor, heading] of c.items) {
      if (!desc || code.includes('\n') || code.length > 100 || /^[A-Za-z_]\w*=/.test(code) || !goodDesc(desc, code)) continue;
      const n = norm(code);
      if (seen.has(n)) continue;
      seen.add(n);
      const base = { code, desc: desc.replace(/^\d+[.)]\s*/, '').replace(/:\s*$/, ''), note, anchor, heading, name: c.name };
      cmd.push({ id: 'cmd:' + hash(n), kind: 'cmd', ...base });
      // options drill: lines with one to four options, in a single command (no pipes or chains)
      const ts = tokens(code);
      const blanks = ts.map((t, i) => (i > 0 && isOption(t) ? i : -1)).filter((i) => i >= 0);
      if (blanks.length >= 1 && blanks.length <= 4 && !/[|;&]/.test(n)) opt.push({ id: 'opt:' + hash(n), kind: 'opt', ...base, blanks });
    }
  }
  cmdCache = { data: d, cmd, opt };
  return cmdCache;
}

export const MODE_OF = (id: string): Mode => (id.startsWith('opt:') ? 'opt' : id.startsWith('err:') ? 'err' : id.startsWith('fill:') ? 'fill' : 'cmd');

const CONTEXT = 8; // lines shown above and below the blank
let fillCache: { data: FillData; items: FillItem[] } | null = null;
export function buildFillItems(d: FillData): FillItem[] {
  if (fillCache?.data === d) return fillCache.items;
  const items = d.items.map((x) => {
    const bl = d.blocks[x.b];
    let from = Math.max(0, x.li - CONTEXT);
    let to = Math.min(bl.lines.length, x.li + CONTEXT + 1);
    while (from < x.li && !bl.lines[from].trim()) from++;
    while (to > x.li + 1 && !bl.lines[to - 1].trim()) to--;
    return {
      id: x.id, kind: 'fill' as const, blank: x.kind, lang: bl.lang, lines: bl.lines.slice(from, to), li: x.li - from,
      at: x.at, ans: x.ans, note: bl.note, anchor: bl.anchor, heading: bl.heading,
    };
  });
  fillCache = { data: d, items };
  return items;
}

/* ---------- checking typed answers (drill and mixed review) ---------- */
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

// longest common subsequence over tokens, to mark what was missing or extra
function diff(want: string[], got: string[]) {
  const m = want.length, n = got.length;
  const L = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) L[i][j] = want[i] === got[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const keepW = new Set<number>(), keepG = new Set<number>();
  for (let i = 0, j = 0; i < m && j < n; ) {
    if (want[i] === got[j]) (keepW.add(i++), keepG.add(j++));
    else if (L[i + 1][j] >= L[i][j + 1]) i++;
    else j++;
  }
  return { keepW, keepG };
}

export type Checked = {
  right: boolean;
  /** extra words for the verdict, e.g. "Same words in a different order." */
  note: string;
  answerHtml: string;
  yoursHtml: string;
  /** hide the "Yours" row (nothing typed, or identical to the answer) */
  hideYours: boolean;
};

export function checkCommand(x: CmdItem, value: string, giveUp = false): Checked {
  const got = tokens(value);
  const want = tokens(x.code);
  if (x.kind === 'opt') {
    const wantOpts = x.blanks!.map((i) => want[i]);
    const ws = optionSet(wantOpts), gs = optionSet(got);
    const right = !giveUp && ws.join(' ') === gs.join(' ');
    const gotSet = new Set(gs), wantSet = new Set(ws);
    const hit = (o: string) => optionSet([o]).every((p) => gotSet.has(p));
    return {
      right,
      note: '',
      answerHtml: want.map((t, i) => (x.blanks!.includes(i) ? (right || hit(t) ? `<b>${esc(t)}</b>` : `<mark>${esc(t)}</mark>`) : esc(t))).join(' '),
      yoursHtml: got.map((t) => (optionSet([t]).every((p) => wantSet.has(p)) ? esc(t) : `<del>${esc(t)}</del>`)).join(' '),
      hideYours: !got.length || right,
    };
  }
  const exact = got.join(' ') === want.join(' ');
  const sameSet = !exact && got.length === want.length && [...got].sort().join(' ') === [...want].sort().join(' ');
  const right = !giveUp && (exact || sameSet);
  const { keepW, keepG } = diff(want, got);
  return {
    right,
    note: sameSet ? 'Same words in a different order.' : '',
    answerHtml: want.map((t, i) => (keepW.has(i) || right ? esc(t) : `<mark>${esc(t)}</mark>`)).join(' '),
    yoursHtml: got.map((t, i) => (keepG.has(i) || right ? esc(t) : `<del>${esc(t)}</del>`)).join(' '),
    hideYours: !got.length || exact,
  };
}

const ws = (s: string) => s.trim().replace(/\s+/g, ' ');
export function checkFill(x: FillItem, value: string, giveUp = false): Checked {
  const got = ws(value), want = ws(x.ans);
  let right = false, note = '';
  if (!giveUp && got) {
    if (got === want) right = true;
    else if (x.blank === 'opts' && got.split(',').sort().join(',') === want.split(',').sort().join(',')) (right = true), (note = 'Same options in a different order.');
    else if (got.toLowerCase() === want.toLowerCase()) {
      right = true;
      note = /^(ini|systemd|yaml|yml|toml)$/.test(x.lang) ? 'Mind the capitals: these keys are case-sensitive.' : 'Capitals differ; this file does not care.';
    }
  }
  return { right, note, answerHtml: `<b>${esc(x.ans)}</b>`, yoursHtml: esc(got), hideYours: !got || right };
}

/** The block with the blank, as HTML. `filled` shows the answer in place instead. */
export function fillHtml(x: FillItem, filled = false) {
  return x.lines
    .map((l, i) => {
      if (i !== x.li) return esc(l);
      const mid = filled ? `<b class="fill-ans">${esc(x.ans)}</b>` : `<span class="blank">${'_'.repeat(Math.min(Math.max(x.ans.length, 4), 24))}</span>`;
      return `<span class="fill-line">${esc(l.slice(0, x.at))}${mid}${esc(l.slice(x.at + x.ans.length))}</span>`;
    })
    .join('\n');
}

export const FILL_ASK: Record<FillItem['blank'], string> = {
  key: 'Which key or directive goes in the blank?',
  cron: 'Which schedule goes in the blank? (five fields, or @daily and friends)',
  opts: 'Which mount options go in the blank?',
  fstype: 'Which file system type goes in the blank?',
  rule: 'Which sudoers rule goes in the blank?',
};

/** Hints: 1 = the first letters, 2 = the shape. */
const shape = (t: string) => t.replace(/^(-{0,2}.)(.*)$/, (_m, a, b) => a + b.replace(/[^\s/=.:,]/g, '_'));
export function hintHtml(x: CmdItem | FillItem, n: number) {
  if (x.kind === 'fill') {
    const a = x.ans;
    return n === 1 ? `${a.length} characters, starts with <code>${esc(a.slice(0, x.blank === 'key' ? 1 : 2))}</code>` : `Shape: <code>${esc(a.replace(/([A-Za-z0-9])([A-Za-z0-9]*)/g, (_m, f, r) => f + r.replace(/./g, '_')))}</code>`;
  }
  const ts = tokens(x.code);
  if (x.kind === 'opt') {
    const opts = x.blanks!.map((i) => ts[i]);
    return n === 1 ? `${opts.length === 1 ? 'One option' : `${opts.length} options`}: <code>${esc(opts.map((o) => o.replace(/^(-{1,2}).*/, '$1…')).join(' '))}</code>` : `Shape: <code>${esc(opts.map(shape).join(' '))}</code>`;
  }
  return n === 1 ? `It starts with <code>${esc(x.name)}</code>` : `Shape: <code>${esc(ts.map((t, i) => (i === 0 ? t : shape(t))).join(' '))}</code>`;
}
