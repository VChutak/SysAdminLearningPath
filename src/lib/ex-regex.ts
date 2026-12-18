// POSIX (grep, sed, awk) and PCRE patterns translated to JavaScript regular
// expressions, with a token-by-token explanation. No DOM code here, so the
// logic can be tested in Node against the real tools.

export type Flavor = 'bre' | 'ere' | 'pcre';
export type Tok = { t: string; d: string; lit?: string };

const CLS: Record<string, [string, string]> = {
  alpha: ['a-zA-Z', 'a letter'],
  digit: ['0-9', 'a digit'],
  alnum: ['a-zA-Z0-9', 'a letter or digit'],
  upper: ['A-Z', 'an uppercase letter'],
  lower: ['a-z', 'a lowercase letter'],
  space: [' \\t\\n\\r\\f\\v', 'whitespace'],
  blank: [' \\t', 'a space or tab'],
  punct: ['!-\\/:-@\\[-`{-~', 'punctuation'],
  xdigit: ['0-9A-Fa-f', 'a hex digit'],
  cntrl: ['\\x00-\\x1f\\x7f', 'a control character'],
  print: ['\\x20-\\x7e', 'a printable character'],
  graph: ['\\x21-\\x7e', 'a visible character'],
};
const ESC_D: Record<string, string> = {
  b: 'a word boundary', B: 'not a word boundary', w: 'a word character (letter, digit, _)', W: 'a non-word character',
  s: 'a whitespace character', S: 'a non-whitespace character', d: 'a digit', D: 'a non-digit',
};
const jsLit = (c: string) => c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/**
 * Translate a pattern. `escTN`: \t and \n mean tab and newline (sed, awk),
 * not a plain letter (grep).
 */
export function convertRegex(pat: string, fl: Flavor, escTN = false): { src: string; toks: Tok[]; warn: string[]; groups: number } {
  const warn: string[] = [];
  const toks: Tok[] = [];
  let out = '';
  let i = 0;
  let groups = 0;
  let canRepeat = false; // is there an item a quantifier can apply to?
  let anchorOK = true; // BRE: may ^ be an anchor here?
  const n = pat.length;
  const add = (src: string, raw: string, d: string, repeatable = true) => {
    out += src;
    toks.push({ t: raw, d });
    canRepeat = repeatable;
    anchorOK = false;
  };
  const lit = (c: string, raw: string) => {
    out += jsLit(c);
    const last = toks[toks.length - 1];
    if (last && last.lit !== undefined) {
      last.t += raw;
      last.lit += c;
      last.d = `the text "${last.lit}"`;
    } else toks.push({ t: raw, d: `the text "${c}"`, lit: c });
    canRepeat = true;
    anchorOK = false;
  };
  const quant = (src: string, raw: string, d: string) => {
    const last = toks[toks.length - 1];
    if (last && last.lit !== undefined && last.lit.length > 1) {
      // a quantifier binds to the last character only: split it off
      const ch = last.lit.slice(-1);
      last.lit = last.lit.slice(0, -1);
      last.t = last.t.slice(0, last.t.length - (last.t.endsWith('\\' + ch) ? 2 : 1));
      last.d = `the text "${last.lit}"`;
      toks.push({ t: ch, d: `the text "${ch}"` });
    }
    let lazy = '';
    if (fl === 'pcre' && pat[i] === '?') (lazy = '?'), i++;
    out += src + lazy;
    toks.push({ t: raw + lazy, d: `${d}${lazy ? ', as few as possible' : ''}` });
    canRepeat = false;
    anchorOK = false;
  };
  const interval = (start: number, closeEsc: boolean) => {
    const m = pat.slice(i).match(closeEsc ? /^(\d*)(,(\d*))?\\\}/ : /^(\d*)(,(\d*))?\}/);
    if (!m || (m[1] === '' && m[3] === undefined) || (m[1] === '' && m[3] === '')) return false;
    if (!canRepeat) return false;
    i += m[0].length;
    const lo = m[1] || '0';
    const hi = m[2] ? m[3] || '' : null;
    const d = hi === null ? `the previous item, exactly ${lo} times` : hi === '' ? `the previous item, ${lo} or more times` : `the previous item, ${lo} to ${hi} times`;
    quant(hi === null ? `{${lo}}` : `{${lo},${hi}}`, pat.slice(start, i), d);
    return true;
  };
  const special = (c: string, start: number) => {
    const raw = () => pat.slice(start, i);
    if (c === '(') {
      if (fl === 'pcre' && pat[i] === '?') {
        const m = pat.slice(i).match(/^\?(:|=|!|<=|<!)/);
        if (m) {
          i += m[0].length;
          const d = { ':': 'start of a group that is not numbered', '=': 'start of a lookahead: followed by', '!': 'start of a negative lookahead: not followed by', '<=': 'start of a lookbehind: preceded by', '<!': 'start of a negative lookbehind: not preceded by' }[m[1]]!;
          add('(' + m[0], raw(), d, false);
          anchorOK = true;
          return;
        }
      }
      groups++;
      add('(', raw(), `start of group ${groups}`, false);
      anchorOK = true;
    } else if (c === ')') add(')', raw(), 'end of the group');
    else if (c === '|') {
      add('|', raw(), 'or: the part before or the part after', false);
      anchorOK = true;
    } else if (c === '{') {
      if (!interval(start, fl === 'bre')) lit('{', raw());
    } else if (c === '*' || c === '+' || c === '?') {
      if (!canRepeat) {
        if (fl === 'pcre') warn.push(`"${c}" has nothing to repeat.`);
        lit(c, raw());
      } else quant(c, raw(), { '*': 'the previous item, zero or more times', '+': 'the previous item, one or more times', '?': 'the previous item, optional (zero or one time)' }[c]!);
    } else if (c === '^') {
      if (fl === 'bre' && !anchorOK) lit('^', raw());
      else {
        add('^', raw(), 'start of the line', false);
        anchorOK = true;
      }
    } else if (c === '$') {
      const atEnd = i >= n || (fl === 'bre' && (pat.startsWith('\\)', i) || pat.startsWith('\\|', i)));
      if (fl === 'bre' && !atEnd) lit('$', raw());
      else add('$', raw(), 'end of the line', false);
    } else if (c === '.') add('.', raw(), 'any one character');
    else lit(c, raw());
  };

  while (i < n) {
    const start = i;
    const c = pat[i++];
    if (c === '\\') {
      const d = pat[i++];
      if (d === undefined) {
        warn.push('The pattern ends with a lone backslash.');
        lit('\\', '\\');
        continue;
      }
      if ('(){}|+?'.includes(d)) {
        if (fl === 'bre') special(d, start);
        else lit(d, pat.slice(start, i));
        continue;
      }
      const raw = pat.slice(start, i);
      if ((d === '<' || d === '>') && fl !== 'pcre') add(d === '<' ? '\\b(?=\\w)' : '\\b(?<=\\w)', raw, d === '<' ? 'the start of a word' : 'the end of a word', false);
      else if ('bB'.includes(d)) add('\\' + d, raw, ESC_D[d], false);
      else if ('wWsS'.includes(d)) add('\\' + d, raw, ESC_D[d]);
      else if ('dD'.includes(d)) {
        if (fl === 'pcre') add('\\' + d, raw, ESC_D[d]);
        else {
          warn.push(`\\${d} is not part of POSIX regular expressions: grep reads it as a plain "${d}". Use [0-9] or [[:digit:]], or grep -P.`);
          lit(d, raw);
        }
      } else if (/[1-9]/.test(d)) add('\\' + d, raw, `the same text that group ${d} matched`);
      else if (d === 't' || d === 'n') {
        if (fl === 'pcre' || escTN) add('\\' + d, raw, d === 't' ? 'a tab' : 'a newline');
        else {
          warn.push(`grep reads \\${d} as a plain "${d}". To match a tab use grep -P '\\t' or $'\\t'.`);
          lit(d, raw);
        }
      } else lit(d, raw);
    } else if (c === '[') {
      let j = i;
      const neg = pat[j] === '^';
      if (neg) j++;
      let body = '';
      const parts: string[] = [];
      let first = true;
      let closed = false;
      while (j < n) {
        const ch = pat[j];
        if (ch === ']' && !first) {
          closed = true;
          break;
        }
        if (ch === '[' && pat[j + 1] === ':') {
          const end = pat.indexOf(':]', j + 2);
          const name = end > 0 ? pat.slice(j + 2, end) : '';
          if (CLS[name]) {
            body += CLS[name][0];
            parts.push(CLS[name][1]);
            j = end + 2;
            first = false;
            continue;
          }
        }
        if (ch === '\\' && fl === 'pcre' && j + 1 < n) {
          body += ch + pat[j + 1];
          parts.push(ESC_D[pat[j + 1]] || pat[j + 1]);
          j += 2;
        } else {
          body += ch === '\\' || ch === ']' || ch === '[' || ch === '^' ? '\\' + ch : ch;
          parts.push(ch);
          j++;
        }
        first = false;
      }
      if (!closed) {
        warn.push('A "[" has no closing "]".');
        lit('[', '[');
        continue;
      }
      i = j + 1;
      const raw = pat.slice(start, i);
      const inner = raw.slice(neg ? 2 : 1, -1);
      const named = parts.filter((p) => p.includes(' ')).length;
      add(`[${neg ? '^' : ''}${body}]`, raw, `one character ${neg ? 'not ' : ''}in ${named ? parts.filter((p) => p.includes(' ')).join(' or ') + (named < parts.length ? ` or "${inner.replace(/\[:\w+:\]/g, '')}"` : '') : `"${inner}"`}`);
    } else if (fl === 'bre' && '(){}|+?'.includes(c)) lit(c, c);
    else special(c, start);
  }
  return { src: out, toks, warn, groups };
}

export type GrepOpts = { i?: boolean; v?: boolean; o?: boolean; w?: boolean; x?: boolean; c?: boolean; n?: boolean };
export type GrepLine = { n: number; text: string; hit: boolean; ranges: [number, number][] };

/** Run a grep-like search; returns per-line matches, or an error message. */
export function grepRun(lines: string[], pat: string, fl: Flavor, o: GrepOpts): { lines: GrepLine[]; out: string[]; error?: string; warn: string[]; toks: Tok[] } {
  const cv = convertRegex(pat, fl);
  let src = cv.src;
  if (o.w) src = `(?<![\\w])(?:${src})(?![\\w])`;
  if (o.x) src = `^(?:${src})$`;
  let re: RegExp;
  try {
    re = new RegExp(src, 'g' + (o.i ? 'i' : ''));
  } catch (e) {
    return { lines: [], out: [], error: 'grep: ' + String((e as Error).message).replace(/^Invalid regular expression: /, ''), warn: cv.warn, toks: cv.toks };
  }
  const res: GrepLine[] = lines.map((text, k) => {
    const ranges: [number, number][] = [];
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    let any = false;
    while ((m = re.exec(text))) {
      any = true;
      if (m[0].length) ranges.push([m.index, m.index + m[0].length]);
      else re.lastIndex++;
      if (re.lastIndex > text.length) break;
    }
    return { n: k + 1, text, hit: any !== !!o.v, ranges: o.v ? [] : ranges };
  });
  const sel = res.filter((l) => l.hit);
  let out: string[];
  if (o.c) out = [String(sel.length)];
  else if (o.o && !o.v) out = sel.flatMap((l) => l.ranges.map(([a, b]) => (o.n ? `${l.n}:` : '') + l.text.slice(a, b)));
  else out = sel.map((l) => (o.n ? `${l.n}:` : '') + l.text);
  return { lines: res, out, warn: cv.warn, toks: cv.toks };
}
