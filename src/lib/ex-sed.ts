// A small sed: addresses (N, $, /re/, ranges, !), and the commands
// s, d, p, q, y, a, i, c, =. Enough to practise the one-liners in the notes.
import { convertRegex } from './ex-regex.ts';

type Addr = { kind: 'line'; n: number } | { kind: 'last' } | { kind: 're'; re: RegExp } | { kind: 'step'; first: number; step: number };
type Cmd = { a1?: Addr; a2?: Addr; neg: boolean; op: string; re?: RegExp | null; rep?: string; g?: boolean; nth?: number; p?: boolean; from?: string; to?: string; text?: string; inRange: boolean; end?: number };

class SedError extends Error {}

function mkRe(src: string, ere: boolean, icase: boolean, last: { re: RegExp | null }): RegExp {
  if (src === '') {
    if (!last.re) throw new SedError('no previous regular expression');
    return last.re;
  }
  const cv = convertRegex(src, ere ? 'ere' : 'bre', true);
  try {
    const re = new RegExp(cv.src, 'g' + (icase ? 'i' : ''));
    last.re = re;
    return re;
  } catch (e) {
    throw new SedError(`invalid regular expression: ${src}`);
  }
}

/** Read up to an unescaped delimiter; returns [text, index after delimiter]. */
function until(s: string, i: number, delim: string, isRe = true): [string, number] {
  let out = '';
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length) {
      // an escaped delimiter is the delimiter itself, as a literal character
      out += s[i + 1] === delim && delim !== '\\' ? (isRe && /[.*[\]^$+?(){}|/]/.test(delim) ? '[' + delim + ']' : delim) : c + s[i + 1];
      i += 2;
      continue;
    }
    if (c === delim) return [out, i + 1];
    out += c;
    i++;
  }
  throw new SedError(`unterminated address or command: missing "${delim}"`);
}

export function parseSed(script: string, ere: boolean): Cmd[] {
  const cmds: Cmd[] = [];
  const last = { re: null as RegExp | null };
  let i = 0;
  const ws = () => {
    while (i < script.length && /[ \t]/.test(script[i])) i++;
  };
  const addr = (): Addr | undefined => {
    ws();
    const c = script[i];
    if (c === undefined) return undefined;
    if (/\d/.test(c)) {
      const m = script.slice(i).match(/^(\d+)(~(\d+))?/)!;
      i += m[0].length;
      return m[2] ? { kind: 'step', first: Number(m[1]), step: Number(m[3]) } : { kind: 'line', n: Number(m[1]) };
    }
    if (c === '$') {
      i++;
      return { kind: 'last' };
    }
    if (c === '/' || c === '\\') {
      let d = '/';
      if (c === '\\') d = script[++i];
      const [src, j] = until(script, i + 1, d);
      i = j;
      let icase = false;
      if (script[i] === 'I') (icase = true), i++;
      return { kind: 're', re: mkRe(src, ere, icase, last) };
    }
    return undefined;
  };
  while (i < script.length) {
    ws();
    if (script[i] === ';' || script[i] === '\n') {
      i++;
      continue;
    }
    if (i >= script.length) break;
    const cmd: Cmd = { neg: false, op: '', inRange: false };
    cmd.a1 = addr();
    ws();
    if (cmd.a1 && script[i] === ',') {
      i++;
      cmd.a2 = addr();
      if (!cmd.a2) throw new SedError('unexpected ","');
    }
    ws();
    if (script[i] === '!') {
      cmd.neg = true;
      i++;
      ws();
    }
    const op = script[i++];
    if (op === undefined) throw new SedError('missing command');
    cmd.op = op;
    if (op === 's') {
      const d = script[i];
      if (!d || d === '\n' || d === '\\') throw new SedError('unterminated `s` command');
      const [src, j] = until(script, i + 1, d);
      const [rep, k] = until(script, j, d, false);
      i = k;
      let icase = false;
      while (i < script.length && /[gpiI0-9]/.test(script[i])) {
        const f = script[i];
        if (f === 'g') cmd.g = true;
        else if (f === 'p') cmd.p = true;
        else if (f === 'i' || f === 'I') icase = true;
        else {
          const m = script.slice(i).match(/^\d+/)!;
          cmd.nth = Number(m[0]);
          i += m[0].length - 1;
        }
        i++;
      }
      cmd.re = mkRe(src, ere, icase, last);
      cmd.rep = rep;
    } else if (op === 'y') {
      const d = script[i];
      const [from, j] = until(script, i + 1, d, false);
      const [to, k] = until(script, j, d, false);
      i = k;
      if ([...from].length !== [...to].length) throw new SedError('strings for `y` command are different lengths');
      cmd.from = from;
      cmd.to = to;
    } else if ('aic'.includes(op)) {
      ws();
      if (script[i] === '\\') i++;
      const nl = script.indexOf('\n', i);
      const semi = nl < 0 ? script.length : nl;
      cmd.text = script.slice(i, semi).replace(/^\s+/, '');
      i = semi;
    } else if ('dpq=nN'.includes(op)) {
      if (op === 'n' || op === 'N') throw new SedError(`the "${op}" command is not supported in this playground`);
    } else if (op === '{' || op === '}') throw new SedError('{ } blocks are not supported in this playground');
    else throw new SedError(`unknown command: "${op}"`);
    ws();
    if (i < script.length && script[i] !== ';' && script[i] !== '\n' && script[i] !== '}') throw new SedError(`extra characters after command`);
    cmds.push(cmd);
  }
  return cmds;
}

function replace(line: string, re: RegExp, rep: string, g: boolean, nth: number): [string, boolean] {
  re.lastIndex = 0;
  let out = '';
  let pos = 0;
  let count = 0;
  let did = false;
  let m: RegExpExecArray | null;
  let prevEnd = -1;
  while ((m = re.exec(line))) {
    // an empty match right after the previous match does not count (as in GNU sed)
    if (m[0].length === 0 && m.index === prevEnd) {
      if (re.lastIndex >= line.length) break;
      re.lastIndex++;
      continue;
    }
    prevEnd = m.index + m[0].length;
    count++;
    const start = m.index;
    const end = start + m[0].length;
    if (count >= nth && (g || count === nth)) {
      out += line.slice(pos, start) + expandRep(rep, m);
      pos = end;
      did = true;
      if (!g) break;
    }
    if (m[0].length === 0) {
      if (re.lastIndex >= line.length) break;
      re.lastIndex++;
    }
  }
  return [out + line.slice(pos), did];
}

function expandRep(rep: string, m: RegExpExecArray): string {
  let out = '';
  for (let i = 0; i < rep.length; i++) {
    const c = rep[i];
    if (c === '\\' && i + 1 < rep.length) {
      const d = rep[++i];
      if (/[0-9]/.test(d)) out += m[Number(d)] ?? '';
      else if (d === 'n') out += '\n';
      else if (d === 't') out += '\t';
      else out += d;
    } else if (c === '&') out += m[0];
    else out += c;
  }
  return out;
}

/** Run a sed script. Returns output lines, or an error like sed's. */
export function runSed(input: string[], script: string, opts: { n?: boolean; E?: boolean }): { out: string[]; error?: string } {
  let cmds: Cmd[];
  try {
    cmds = parseSed(script, !!opts.E);
  } catch (e) {
    return { out: [], error: 'sed: -e expression #1: ' + (e as Error).message };
  }
  const out: string[] = [];
  const total = input.length;
  const hit = (a: Addr, ln: number, ps: string) => {
    if (a.kind === 'line') return ln === a.n;
    if (a.kind === 'last') return ln === total;
    if (a.kind === 'step') return a.step <= 0 ? ln === a.first : ln >= a.first && (ln - a.first) % a.step === 0;
    a.re.lastIndex = 0;
    return a.re.test(ps);
  };
  for (let k = 0; k < total; k++) {
    const ln = k + 1;
    let ps = input[k];
    let deleted = false;
    let quit = false;
    const after: string[] = [];
    for (const c of cmds) {
      let sel: boolean;
      if (!c.a1) sel = true;
      else if (!c.a2) sel = hit(c.a1, ln, ps);
      else if (c.inRange) {
        sel = true;
        const endHere = c.a2.kind === 'line' ? ln >= c.a2.n : hit(c.a2, ln, ps);
        if (endHere) c.inRange = false;
      } else if (hit(c.a1, ln, ps)) {
        sel = true;
        // a line-number end at or before the start line closes the range at once
        if (c.a2.kind === 'line' ? c.a2.n > ln : c.a2.kind === 'last' ? ln < total : true) c.inRange = true;
      } else sel = false;
      const lastOfRange = !!c.a2 && sel && !c.inRange;
      if (sel === c.neg) continue;
      if (c.op === 's') {
        const [res, did] = replace(ps, c.re!, c.rep!, !!c.g, c.nth || 1);
        if (did) {
          ps = res;
          if (c.p) out.push(ps);
        }
      } else if (c.op === 'd') {
        deleted = true;
        break;
      } else if (c.op === 'p') out.push(ps);
      else if (c.op === '=') out.push(String(ln));
      else if (c.op === 'y') {
        const from = [...c.from!];
        const to = [...c.to!];
        ps = [...ps].map((ch) => (from.includes(ch) ? to[from.indexOf(ch)] : ch)).join('');
      } else if (c.op === 'a') after.push(c.text!);
      else if (c.op === 'i') out.push(c.text!);
      else if (c.op === 'c') {
        if (!c.a2 || c.neg || lastOfRange) out.push(c.text!);
        deleted = true;
        break;
      } else if (c.op === 'q') {
        quit = true;
        break;
      }
    }
    if (!deleted && !opts.n) out.push(...ps.split('\n'));
    out.push(...after);
    if (quit) break;
  }
  return { out: out.flatMap((l) => l.split('\n')) };
}
