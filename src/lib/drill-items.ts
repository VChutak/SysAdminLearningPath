// Drill items, built in the browser from /data/commands.json and /data/errors.json.
// Shared by the drill page and the dashboard (problem spots, due counts).
// Ids are derived from the command text, so they survive rebuilds:
//   cmd:<hash>  type the whole command      opt:<hash>  fill in the options
//   err:<id>    error message -> cause and fix

export type CmdTuple = [string, string, number, string, string];
export type CommandsData = { commands: { name: string; items: CmdTuple[] }[]; notes: { t: string; u: string; s: number }[]; spines: string[] };
export type ErrorItem = { id: string; error: string; context: string; cause: string; fix: string; notes: { t: string; u: string; s: string }[] };
export type Mode = 'cmd' | 'opt' | 'err';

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

export const MODE_OF = (id: string): Mode => (id.startsWith('opt:') ? 'opt' : id.startsWith('err:') ? 'err' : 'cmd');
