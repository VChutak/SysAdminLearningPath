// A small awk interpreter: patterns, BEGIN/END, fields, arrays, if/while/for,
// for-in, print/printf, the common built-ins. Enough for the one-liners in
// the notes; it reports anything it does not support instead of guessing.
import { convertRegex } from './ex-regex.ts';

class AwkError extends Error {}
class Next {}
class Exit {}
class Break {}
class Continue {}

/** A string that came from input: compares as a number when it looks like one. */
class StrNum {
  s: string;
  constructor(s: string) {
    this.s = s;
  }
}
type Val = number | string | StrNum | undefined;
const NUMRE = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/;

const toStr = (v: Val, fmt = '%.6g'): string => {
  if (v === undefined) return '';
  if (v instanceof StrNum) return v.s;
  if (typeof v === 'string') return v;
  if (Number.isInteger(v) && Math.abs(v) < 1e16) return String(v);
  return sprintf(fmt, [v]);
};
const toNum = (v: Val): number => {
  if (v === undefined) return 0;
  if (typeof v === 'number') return v;
  const s = v instanceof StrNum ? v.s : v;
  const m = s.match(/^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/);
  return m ? parseFloat(m[0]) : 0;
};
const isNumLike = (v: Val) => v === undefined || typeof v === 'number' || (v instanceof StrNum && NUMRE.test(v.s));
const truthy = (v: Val) => (v === undefined ? false : typeof v === 'number' ? v !== 0 : v instanceof StrNum ? (NUMRE.test(v.s) ? toNum(v) !== 0 : v.s !== '') : v !== '');

export function sprintf(fmt: string, args: Val[]): string {
  let ai = 0;
  const next = () => args[ai++];
  return fmt.replace(/%([-+ #0]*)(\*|\d+)?(?:\.(\*|\d+))?([diouxXeEfgGcs%])/g, (all, flags: string, w: string, p: string, conv: string) => {
    if (conv === '%') return '%';
    let width = w === '*' ? toNum(next()) : w ? Number(w) : 0;
    const prec = p === '*' ? toNum(next()) : p !== undefined ? Number(p) : undefined;
    let left = flags.includes('-');
    if (width < 0) (left = true), (width = -width);
    const v = next();
    let s: string;
    if (conv === 's') {
      s = toStr(v);
      if (prec !== undefined) s = s.slice(0, prec);
    } else if (conv === 'c') {
      s = typeof v === 'number' ? String.fromCharCode(v) : toStr(v).slice(0, 1);
    } else {
      const n = toNum(v);
      if ('diouxX'.includes(conv)) {
        const t = Math.trunc(n);
        s = conv === 'o' ? Math.abs(t).toString(8) : conv === 'x' ? Math.abs(t).toString(16) : conv === 'X' ? Math.abs(t).toString(16).toUpperCase() : String(Math.abs(t));
        if (prec !== undefined) s = s.padStart(prec, '0');
        if (t < 0) s = '-' + s;
        else if (flags.includes('+') && 'di'.includes(conv)) s = '+' + s;
      } else {
        const pr = prec === undefined ? 6 : prec;
        if (conv === 'f') s = n.toFixed(pr);
        else if (conv === 'e' || conv === 'E') {
          s = n.toExponential(pr).replace(/e([+-])(\d)$/, 'e$10$2');
          if (conv === 'E') s = s.toUpperCase();
        } else {
          const P = pr === 0 ? 1 : pr;
          const exp = n === 0 ? 0 : Math.floor(Math.log10(Math.abs(n)));
          if (exp < -4 || exp >= P) s = n.toExponential(P - 1).replace(/e([+-])(\d)$/, 'e$10$2');
          else s = n.toFixed(Math.max(0, P - 1 - exp));
          if (!flags.includes('#')) s = s.replace(/(\.\d*?)0+(e|$)/, '$1$2').replace(/\.(e|$)/, '$1');
          if (conv === 'G') s = s.toUpperCase();
        }
        if (n >= 0 && flags.includes('+')) s = '+' + s;
      }
      if (flags.includes('0') && !left && width > s.length) {
        const neg = /^[-+]/.test(s) ? s[0] : '';
        s = neg + s.slice(neg.length).padStart(width - neg.length, '0');
      }
    }
    return left ? s.padEnd(width) : s.padStart(width);
  });
}

/* ---------- lexer ---------- */
type T = { k: 'num' | 'str' | 're' | 'name' | 'func' | 'op' | 'nl' | 'eof' | 'kw'; v: string };
const KW = new Set(['BEGIN', 'END', 'if', 'else', 'while', 'for', 'do', 'in', 'print', 'printf', 'next', 'exit', 'delete', 'break', 'continue', 'getline', 'function', 'return']);
const BUILTIN = new Set(['length', 'substr', 'index', 'split', 'sub', 'gsub', 'match', 'sprintf', 'tolower', 'toupper', 'int', 'sqrt', 'exp', 'log', 'sin', 'cos', 'atan2', 'rand', 'srand', 'system', 'close']);
const OPS = ['+=', '-=', '*=', '/=', '%=', '^=', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '!~', '>>', '+', '-', '*', '/', '%', '^', '=', '<', '>', '~', '!', '?', ':', ',', ';', '{', '}', '(', ')', '[', ']', '$', '|'];

function lex(src: string): T[] {
  const out: T[] = [];
  let i = 0;
  const regexOK = () => {
    const p = out[out.length - 1];
    if (!p) return true;
    if (p.k === 'num' || p.k === 'str' || p.k === 'name' || p.k === 're') return false;
    if (p.k === 'kw') return p.v !== 'getline';
    if (p.k === 'op') return !(p.v === ')' || p.v === ']' || p.v === '$' || p.v === '++' || p.v === '--');
    return true;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (c === '\\' && src[i + 1] === '\n') {
      i += 2;
      continue;
    }
    if (c === '#') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '\n') {
      out.push({ k: 'nl', v: '\n' });
      i++;
      continue;
    }
    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] || ''))) {
      const m = src.slice(i).match(/^(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/)!;
      out.push({ k: 'num', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (c === '"') {
      let s = '';
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\\' && i + 1 < src.length) {
          const d = src[++i];
          s += ({ n: '\n', t: '\t', '"': '"', '\\': '\\', '/': '/', r: '\r' } as Record<string, string>)[d] ?? '\\' + d;
        } else if (src[i] === '\n') throw new AwkError('newline in string');
        else s += src[i];
        i++;
      }
      if (src[i] !== '"') throw new AwkError('unterminated string');
      i++;
      out.push({ k: 'str', v: s });
      continue;
    }
    if (c === '/' && regexOK()) {
      let s = '';
      i++;
      let inBr = false;
      while (i < src.length && (src[i] !== '/' || inBr)) {
        if (src[i] === '\n') throw new AwkError('newline in regex');
        if (src[i] === '\\' && i + 1 < src.length) {
          s += src[i] + src[i + 1];
          i += 2;
          continue;
        }
        if (src[i] === '[') inBr = true;
        else if (src[i] === ']') inBr = false;
        s += src[i++];
      }
      if (src[i] !== '/') throw new AwkError('unterminated regular expression');
      i++;
      out.push({ k: 're', v: s });
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = src.slice(i).match(/^[A-Za-z_]\w*/)!;
      const w = m[0];
      i += w.length;
      if (KW.has(w)) out.push({ k: 'kw', v: w });
      else if (BUILTIN.has(w)) out.push({ k: 'func', v: w });
      else out.push({ k: 'name', v: w });
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new AwkError(`unexpected character "${c}"`);
    out.push({ k: 'op', v: op });
    i += op.length;
  }
  out.push({ k: 'eof', v: '' });
  return out;
}

/* ---------- parser: AST as plain objects ---------- */
type N = { t: string; [k: string]: any };

function parse(src: string) {
  const toks = lex(src);
  let p = 0;
  const peek = (o = 0) => toks[p + o];
  const is = (k: string, v?: string) => peek().k === k && (v === undefined || peek().v === v);
  const isOp = (v: string) => is('op', v);
  const eat = (k: string, v?: string) => {
    if (!is(k, v)) throw new AwkError(`syntax error near "${peek().v || 'end of program'}"${v ? `: expected "${v}"` : ''}`);
    return toks[p++];
  };
  const nls = () => {
    while (is('nl')) p++;
  };
  const optNl = () => {
    while (is('nl') || isOp(';')) p++;
  };

  // ---- expressions, lowest precedence first ----
  let noIn = false; // inside for(...) header: "in" belongs to the loop
  let noGt = false; // inside print: ">" is output redirection
  const expr = (): N => ternary();
  const ternary = (): N => {
    const c = or();
    if (isOp('?')) {
      p++;
      nls();
      const a = ternary();
      nls();
      eat('op', ':');
      nls();
      const b = ternary();
      return { t: 'cond', c, a, b };
    }
    if (['=', '+=', '-=', '*=', '/=', '%=', '^='].some((o) => isOp(o))) {
      if (!['var', 'idx', 'field'].includes(c.t)) throw new AwkError('cannot assign to this expression');
      const op = toks[p++].v;
      nls();
      return { t: 'assign', op, lv: c, e: ternary() };
    }
    return c;
  };
  const or = (): N => {
    let l = and();
    while (isOp('||')) {
      p++;
      nls();
      l = { t: 'or', l, r: and() };
    }
    return l;
  };
  const and = (): N => {
    let l = inExpr();
    while (isOp('&&')) {
      p++;
      nls();
      l = { t: 'and', l, r: inExpr() };
    }
    return l;
  };
  const inExpr = (): N => {
    let l = match();
    while (!noIn && is('kw', 'in')) {
      p++;
      l = { t: 'in', key: l, arr: eat('name').v };
    }
    return l;
  };
  const match = (): N => {
    let l = cmp();
    while (isOp('~') || isOp('!~')) {
      const neg = toks[p++].v === '!~';
      l = { t: 'match', neg, l, r: cmp() };
    }
    return l;
  };
  const cmp = (): N => {
    const l = concat();
    for (const o of ['<', '<=', '==', '!=', '>=', '>']) {
      if (isOp(o)) {
        if (o === '>' && noGt) return l;
        p++;
        return { t: 'cmp', op: o, l, r: concat() };
      }
    }
    return l;
  };
  const startsExpr = () => {
    const t = peek();
    if (t.k === 'num' || t.k === 'str' || t.k === 'name' || t.k === 'func' || t.k === 're') return true;
    return t.k === 'op' && ['$', '(', '!', '-', '+', '++', '--'].includes(t.v) && !['-', '+'].includes(t.v);
  };
  const concat = (): N => {
    let l = add();
    while (startsExpr() && !(noIn && is('kw', 'in'))) l = { t: 'cat', l, r: add() };
    return l;
  };
  const add = (): N => {
    let l = mul();
    while (isOp('+') || isOp('-')) {
      const op = toks[p++].v;
      l = { t: 'bin', op, l, r: mul() };
    }
    return l;
  };
  const mul = (): N => {
    let l = unary();
    while (isOp('*') || isOp('/') || isOp('%')) {
      const op = toks[p++].v;
      l = { t: 'bin', op, l, r: unary() };
    }
    return l;
  };
  const unary = (): N => {
    if (isOp('!')) {
      p++;
      return { t: 'not', e: unary() };
    }
    if (isOp('-') || isOp('+')) {
      const op = toks[p++].v;
      return { t: 'neg', op, e: unary() };
    }
    return pow();
  };
  const pow = (): N => {
    const l = post();
    if (isOp('^')) {
      p++;
      return { t: 'bin', op: '^', l, r: unaryPow() };
    }
    return l;
  };
  const unaryPow = (): N => {
    if (isOp('-') || isOp('+')) {
      const op = toks[p++].v;
      return { t: 'neg', op, e: unaryPow() };
    }
    return pow();
  };
  const post = (): N => {
    if (isOp('++') || isOp('--')) {
      const op = toks[p++].v;
      const lv = post();
      if (!['var', 'idx', 'field'].includes(lv.t)) throw new AwkError(`${op} needs a variable`);
      return { t: 'pre', op, lv };
    }
    const e = primary();
    if ((isOp('++') || isOp('--')) && ['var', 'idx', 'field'].includes(e.t)) return { t: 'post', op: toks[p++].v, lv: e };
    return e;
  };
  const primary = (): N => {
    const t = peek();
    if (t.k === 'num') return p++, { t: 'num', v: parseFloat(t.v) };
    if (t.k === 'str') return p++, { t: 'str', v: t.v };
    if (t.k === 're') return p++, { t: 're', v: t.v };
    if (isOp('$')) {
      p++;
      if (isOp('++') || isOp('--')) return { t: 'field', e: post() };
      return { t: 'field', e: primary() };
    }
    if (isOp('(')) {
      p++;
      const sv = [noIn, noGt];
      noIn = false;
      noGt = false;
      const e = expr();
      if (isOp(',')) {
        // (a, b) in arr
        const list = [e];
        while (isOp(',')) p++, list.push(expr());
        eat('op', ')');
        [noIn, noGt] = sv;
        if (!is('kw', 'in')) throw new AwkError('syntax error: (a, b) must be followed by "in"');
        p++;
        return { t: 'in', key: { t: 'subsep', list }, arr: eat('name').v };
      }
      eat('op', ')');
      [noIn, noGt] = sv;
      return { t: 'group', e };
    }
    if (t.k === 'func') {
      p++;
      const name = t.v;
      if (name === 'length' && !isOp('(')) return { t: 'call', name, args: [] };
      eat('op', '(');
      const args: N[] = [];
      const sv = [noIn, noGt];
      noIn = false;
      noGt = false;
      if (!isOp(')')) {
        args.push(expr());
        while (isOp(',')) p++, nls(), args.push(expr());
      }
      eat('op', ')');
      [noIn, noGt] = sv;
      if (['rand', 'srand', 'system', 'close', 'atan2'].includes(name)) throw new AwkError(`${name}() is not supported in this playground`);
      return { t: 'call', name, args };
    }
    if (t.k === 'name') {
      p++;
      if (isOp('[')) {
        p++;
        const list = [expr()];
        while (isOp(',')) p++, list.push(expr());
        eat('op', ']');
        return { t: 'idx', name: t.v, key: list.length > 1 ? { t: 'subsep', list } : list[0] };
      }
      if (isOp('(')) throw new AwkError('user-defined functions are not supported in this playground');
      return { t: 'var', name: t.v };
    }
    if (is('kw', 'getline')) throw new AwkError('getline is not supported in this playground');
    throw new AwkError(`syntax error near "${t.v || 'end of program'}"`);
  };

  // ---- statements ----
  const simpleEnd = () => {
    if (isOp(';') || is('nl')) {
      p++;
      return;
    }
    if (isOp('}') || is('eof')) return;
    throw new AwkError(`syntax error near "${peek().v}"`);
  };
  const block = (): N[] => {
    eat('op', '{');
    const body: N[] = [];
    optNl();
    while (!isOp('}')) {
      body.push(stmt());
      optNl();
    }
    eat('op', '}');
    return body;
  };
  const exprList = (): N[] => {
    const list: N[] = [];
    if (isOp(';') || is('nl') || isOp('}') || isOp('>') || isOp('|') || is('eof')) return list;
    // print (a, b) is a grouped list
    if (isOp('(')) {
      const save = p;
      try {
        p++;
        const sv = [noIn, noGt];
        noIn = noGt = false;
        const inner = [expr()];
        while (isOp(',')) p++, nls(), inner.push(expr());
        eat('op', ')');
        [noIn, noGt] = sv;
        if (inner.length > 1 && (isOp(';') || is('nl') || isOp('}') || isOp('>') || isOp('|') || is('eof'))) return inner;
      } catch {
        /* not a grouped list */
      }
      p = save;
      noGt = true;
    }
    list.push(expr());
    while (isOp(',')) p++, nls(), list.push(expr());
    return list;
  };
  const stmt = (): N => {
    if (isOp('{')) return { t: 'block', body: block() };
    if (isOp(';')) return p++, { t: 'block', body: [] };
    const t = peek();
    if (t.k === 'kw') {
      if (t.v === 'if') {
        p++;
        eat('op', '(');
        const c = expr();
        eat('op', ')');
        optNl();
        const a = stmt();
        const save = p;
        optNl();
        if (is('kw', 'else')) {
          p++;
          optNl();
          return { t: 'if', c, a, b: stmt() };
        }
        p = save;
        return { t: 'if', c, a };
      }
      if (t.v === 'while') {
        p++;
        eat('op', '(');
        const c = expr();
        eat('op', ')');
        if (isOp(';')) return p++, { t: 'while', c, body: { t: 'block', body: [] } };
        optNl();
        return { t: 'while', c, body: stmt() };
      }
      if (t.v === 'do') {
        p++;
        optNl();
        const body = stmt();
        optNl();
        eat('kw', 'while');
        eat('op', '(');
        const c = expr();
        eat('op', ')');
        simpleEnd();
        return { t: 'do', c, body };
      }
      if (t.v === 'for') {
        p++;
        eat('op', '(');
        if (peek().k === 'name' && peek(1).k === 'kw' && peek(1).v === 'in' && peek(2).k === 'name' && peek(3).k === 'op' && peek(3).v === ')') {
          const v = eat('name').v;
          p++;
          const arr = eat('name').v;
          eat('op', ')');
          optNl();
          return { t: 'forin', v, arr, body: stmt() };
        }
        noIn = true;
        const init = isOp(';') ? null : expr();
        noIn = false;
        eat('op', ';');
        nls();
        const c = isOp(';') ? null : expr();
        eat('op', ';');
        nls();
        const inc = isOp(')') ? null : expr();
        eat('op', ')');
        if (isOp(';')) return p++, { t: 'for', init, c, inc, body: { t: 'block', body: [] } };
        optNl();
        return { t: 'for', init, c, inc, body: stmt() };
      }
      if (t.v === 'print' || t.v === 'printf') {
        p++;
        noGt = true;
        let args = exprList();
        noGt = false;
        if (args.length === 1 && args[0].t === 'group' && args[0].e.t === 'group') args = [args[0].e];
        if (isOp('>') || isOp('>>') || isOp('|')) throw new AwkError('in print, "> name" writes to a file called name (here not supported). To compare, wrap it in parentheses: print ($5 > 1000)');
        if (t.v === 'printf' && !args.length) throw new AwkError('printf needs a format');
        simpleEnd();
        return { t: t.v, args };
      }
      if (t.v === 'next') return p++, simpleEnd(), { t: 'next' };
      if (t.v === 'break') return p++, simpleEnd(), { t: 'break' };
      if (t.v === 'continue') return p++, simpleEnd(), { t: 'continue' };
      if (t.v === 'exit') {
        p++;
        const e = isOp(';') || is('nl') || isOp('}') || is('eof') ? null : expr();
        simpleEnd();
        return { t: 'exit', e };
      }
      if (t.v === 'delete') {
        p++;
        const name = eat('name').v;
        let key: N | null = null;
        if (isOp('[')) {
          p++;
          const list = [expr()];
          while (isOp(',')) p++, list.push(expr());
          eat('op', ']');
          key = list.length > 1 ? { t: 'subsep', list } : list[0];
        }
        simpleEnd();
        return { t: 'delete', name, key };
      }
      if (t.v === 'function' || t.v === 'return') throw new AwkError('user-defined functions are not supported in this playground');
      if (t.v === 'getline') throw new AwkError('getline is not supported in this playground');
    }
    const e = expr();
    simpleEnd();
    return { t: 'expr', e };
  };

  // ---- program ----
  const items: { kind: 'begin' | 'end' | 'main' | 'range'; pat?: N; pat2?: N; body: N[] | null }[] = [];
  optNl();
  while (!is('eof')) {
    if (is('kw', 'BEGIN')) {
      p++;
      nls();
      items.push({ kind: 'begin', body: block() });
    } else if (is('kw', 'END')) {
      p++;
      nls();
      items.push({ kind: 'end', body: block() });
    } else if (is('kw', 'function')) throw new AwkError('user-defined functions are not supported in this playground');
    else if (isOp('{')) items.push({ kind: 'main', body: block() });
    else {
      const pat = expr();
      if (isOp(',')) {
        p++;
        nls();
        const pat2 = expr();
        items.push({ kind: 'range', pat, pat2, body: isOp('{') ? block() : null });
      } else items.push({ kind: 'main', pat, body: isOp('{') ? block() : null });
    }
    optNl();
  }
  return items;
}

/* ---------- interpreter ---------- */
export function runAwk(input: string[], prog: string, opts: { F?: string; vars?: Record<string, string> } = {}): { out: string[]; error?: string } {
  let items: ReturnType<typeof parse>;
  try {
    items = parse(prog);
  } catch (e) {
    return { out: [], error: 'awk: ' + (e as Error).message };
  }
  const out: string[] = [];
  let pending = '';
  const write = (s: string) => {
    const parts = (pending + s).split('\n');
    pending = parts.pop()!;
    out.push(...parts);
  };
  const vars = new Map<string, Val>();
  const arrays = new Map<string, Map<string, Val>>();
  const fsArg = opts.F === undefined ? ' ' : opts.F === 't' || opts.F === '\\t' ? '\t' : opts.F;
  vars.set('FS', fsArg);
  vars.set('OFS', ' ');
  vars.set('ORS', '\n');
  vars.set('SUBSEP', '\x1c');
  vars.set('OFMT', '%.6g');
  vars.set('CONVFMT', '%.6g');
  vars.set('NR', 0);
  vars.set('FNR', 0);
  vars.set('RSTART', 0);
  vars.set('RLENGTH', -1);
  for (const [k, v] of Object.entries(opts.vars || {})) vars.set(k, new StrNum(v));
  let fields: Val[] = [new StrNum('')];
  let steps = 0;
  const tick = () => {
    if (++steps > 200000) throw new AwkError('stopped: the program ran too long (an endless loop?)');
  };
  const reCache = new Map<string, RegExp>();
  const regex = (src: string, g = false): RegExp => {
    const key = (g ? 'g' : '') + src;
    let re = reCache.get(key);
    if (!re) {
      try {
        re = new RegExp(convertRegex(src, 'ere', true).src, g ? 'g' : '');
      } catch {
        throw new AwkError(`invalid regular expression /${src}/`);
      }
      reCache.set(key, re);
    }
    re.lastIndex = 0;
    return re;
  };
  const splitWith = (s: string, fs: string): string[] => {
    if (fs === ' ') {
      const t = s.replace(/^[ \t\n]+|[ \t\n]+$/g, '');
      return t ? t.split(/[ \t\n]+/) : [];
    }
    if (s === '') return [];
    if (fs.length === 1 && fs !== '\\') return s.split(fs);
    return s.split(regex(fs, false));
  };
  const setRecord = (line: string) => {
    const f = splitWith(line, toStr(vars.get('FS')));
    fields = [new StrNum(line), ...f.map((x) => new StrNum(x))];
    vars.set('NF', fields.length - 1);
  };
  const rebuild = () => {
    const ofs = toStr(vars.get('OFS'));
    fields[0] = new StrNum(fields.slice(1).map((x) => toStr(x)).join(ofs));
  };
  const getField = (i: number): Val => {
    if (i < 0) throw new AwkError(`trying to access out of range field ${i}`);
    return i < fields.length ? fields[i] : new StrNum('');
  };
  const setField = (i: number, v: Val) => {
    if (i < 0) throw new AwkError(`trying to access out of range field ${i}`);
    if (i === 0) return setRecord(toStr(v));
    while (fields.length <= i) fields.push(new StrNum(''));
    fields[i] = v;
    vars.set('NF', fields.length - 1);
    rebuild();
  };
  const arr = (name: string) => {
    if (vars.has(name) && !arrays.has(name)) throw new AwkError(`can't use scalar ${name} as an array`);
    let a = arrays.get(name);
    if (!a) arrays.set(name, (a = new Map()));
    return a;
  };
  const keyOf = (n: N): string => (n.t === 'subsep' ? n.list.map((x: N) => toStr(ev(x), toStr(vars.get('CONVFMT')))).join(toStr(vars.get('SUBSEP'))) : toStr(ev(n), toStr(vars.get('CONVFMT'))));
  const getVar = (name: string): Val => {
    if (arrays.has(name)) throw new AwkError(`attempt to use array ${name} in a scalar context`);
    if (name === 'NF') return fields.length - 1;
    return vars.get(name);
  };
  const setVar = (name: string, v: Val) => {
    if (arrays.has(name)) throw new AwkError(`attempt to use array ${name} in a scalar context`);
    if (name === 'NF') {
      const n = Math.trunc(toNum(v));
      fields = fields.slice(0, n + 1);
      while (fields.length <= n) fields.push(new StrNum(''));
      rebuild();
    }
    vars.set(name, v);
  };
  const getLv = (lv: N): Val => (lv.t === 'var' ? getVar(lv.name) : lv.t === 'idx' ? arr(lv.name).get(keyOf(lv.key)) : getField(Math.trunc(toNum(ev(lv.e)))));
  const setLv = (lv: N, v: Val) => {
    if (lv.t === 'var') setVar(lv.name, v);
    else if (lv.t === 'idx') arr(lv.name).set(keyOf(lv.key), v);
    else setField(Math.trunc(toNum(ev(lv.e))), v);
  };
  const compare = (a: Val, b: Val): number => {
    if (isNumLike(a) && isNumLike(b)) {
      const x = toNum(a), y = toNum(b);
      return x < y ? -1 : x > y ? 1 : 0;
    }
    const conv = toStr(vars.get('CONVFMT'));
    const x = toStr(a, conv), y = toStr(b, conv);
    return x < y ? -1 : x > y ? 1 : 0;
  };
  const reOf = (n: N): RegExp => (n.t === 're' ? regex(n.v) : regex(toStr(ev(n))));
  const doSub = (args: N[], global: boolean): number => {
    if (args.length < 2) throw new AwkError('sub/gsub need at least 2 arguments');
    const src = args[0].t === 're' ? args[0].v : toStr(ev(args[0]));
    const re = regex(src, true);
    const repl = toStr(ev(args[1]));
    const target = args[2] || { t: 'field', e: { t: 'num', v: 0 } };
    if (!['var', 'idx', 'field'].includes(target.t)) throw new AwkError('sub/gsub third argument must be a variable');
    const s = toStr(getLv(target));
    let count = 0;
    let res = '';
    let pos = 0;
    let m: RegExpExecArray | null;
    let prevEnd = -1;
    while ((m = re.exec(s))) {
      if (m[0].length === 0 && m.index === prevEnd) {
        if (re.lastIndex < s.length) res += s[re.lastIndex];
        pos = re.lastIndex + 1;
        re.lastIndex++;
        if (re.lastIndex > s.length) break;
        continue;
      }
      prevEnd = m.index + m[0].length;
      count++;
      res += s.slice(pos, m.index) + repl.replace(/\\\\|\\&|&/g, (x) => (x === '&' ? m![0] : x === '\\&' ? '&' : '\\'));
      pos = m.index + m[0].length;
      if (m[0].length === 0) {
        if (re.lastIndex < s.length) res += s[re.lastIndex];
        pos = re.lastIndex + 1;
        re.lastIndex++;
        if (re.lastIndex > s.length) break;
      }
      if (!global) break;
    }
    if (count) setLv(target, res + s.slice(pos));
    return count;
  };
  const call = (name: string, a: N[]): Val => {
    const s = (i: number) => toStr(ev(a[i]));
    const num = (i: number) => toNum(ev(a[i]));
    switch (name) {
      case 'length':
        if (!a.length) return toStr(fields[0]).length;
        if (a[0].t === 'var' && arrays.has(a[0].name)) return arrays.get(a[0].name)!.size;
        return s(0).length;
      case 'substr': {
        const str = s(0);
        let m = Math.round(num(1));
        let n = a.length > 2 ? Math.round(num(2)) : Infinity;
        if (m < 1) (n = n + m - 1), (m = 1);
        if (n <= 0) return '';
        return str.substr(m - 1, n === Infinity ? undefined : n);
      }
      case 'index':
        return s(0).indexOf(s(1)) + 1;
      case 'split': {
        if (!a[1] || a[1].t !== 'var') throw new AwkError('split: second argument must be an array name');
        const target = a[1].name;
        if (vars.has(target)) vars.delete(target);
        const fs = a[2] ? (a[2].t === 're' ? a[2].v : s(2)) : toStr(vars.get('FS'));
        const parts = splitWith(s(0), fs);
        const m = new Map<string, Val>();
        parts.forEach((x, i) => m.set(String(i + 1), new StrNum(x)));
        arrays.set(target, m);
        return parts.length;
      }
      case 'sub':
        return doSub(a, false);
      case 'gsub':
        return doSub(a, true);
      case 'match': {
        const m = reOf(a[1]).exec(s(0));
        vars.set('RSTART', m ? m.index + 1 : 0);
        vars.set('RLENGTH', m ? m[0].length : -1);
        return m ? m.index + 1 : 0;
      }
      case 'sprintf':
        return sprintf(s(0), a.slice(1).map(ev));
      case 'tolower':
        return s(0).toLowerCase();
      case 'toupper':
        return s(0).toUpperCase();
      case 'int':
        return Math.trunc(num(0));
      case 'sqrt':
        return Math.sqrt(num(0));
      case 'exp':
        return Math.exp(num(0));
      case 'log':
        return Math.log(num(0));
      case 'sin':
        return Math.sin(num(0));
      case 'cos':
        return Math.cos(num(0));
    }
    throw new AwkError(`${name}() is not supported in this playground`);
  };
  const arith = (op: string, x: number, y: number): number => {
    if ((op === '/' || op === '%') && y === 0) throw new AwkError(op === '/' ? 'division by zero' : 'division by zero in %');
    return op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '/' ? x / y : op === '%' ? x % y : Math.pow(x, y);
  };
  const ev = (n: N): Val => {
    tick();
    switch (n.t) {
      case 'num':
        return n.v;
      case 'str':
        return n.v;
      case 're':
        return regex(n.v).test(toStr(fields[0])) ? 1 : 0;
      case 'group':
        return ev(n.e);
      case 'field':
        return getField(Math.trunc(toNum(ev(n.e))));
      case 'var':
        return getVar(n.name);
      case 'idx': {
        const a = arr(n.name);
        const k = keyOf(n.key);
        if (!a.has(k)) a.set(k, undefined);
        return a.get(k);
      }
      case 'in':
        return arr(n.arr).has(keyOf(n.key)) ? 1 : 0;
      case 'assign': {
        let v = ev(n.e);
        if (n.op !== '=') v = arith(n.op[0], toNum(getLv(n.lv)), toNum(v));
        else if (v instanceof StrNum) v = new StrNum(v.s);
        setLv(n.lv, v);
        return v;
      }
      case 'cond':
        return truthy(ev(n.c)) ? ev(n.a) : ev(n.b);
      case 'or':
        return truthy(ev(n.l)) || truthy(ev(n.r)) ? 1 : 0;
      case 'and':
        return truthy(ev(n.l)) && truthy(ev(n.r)) ? 1 : 0;
      case 'match': {
        const r = reOf(n.r).test(toStr(ev(n.l)));
        return r !== n.neg ? 1 : 0;
      }
      case 'cmp': {
        const c = compare(ev(n.l), ev(n.r));
        return { '<': c < 0, '<=': c <= 0, '==': c === 0, '!=': c !== 0, '>=': c >= 0, '>': c > 0 }[n.op as '<'] ? 1 : 0;
      }
      case 'cat': {
        const conv = toStr(vars.get('CONVFMT'));
        return toStr(ev(n.l), conv) + toStr(ev(n.r), conv);
      }
      case 'bin':
        return arith(n.op, toNum(ev(n.l)), toNum(ev(n.r)));
      case 'not':
        return truthy(ev(n.e)) ? 0 : 1;
      case 'neg':
        return n.op === '-' ? -toNum(ev(n.e)) : toNum(ev(n.e));
      case 'pre': {
        const v = toNum(getLv(n.lv)) + (n.op === '++' ? 1 : -1);
        setLv(n.lv, v);
        return v;
      }
      case 'post': {
        const old = toNum(getLv(n.lv));
        setLv(n.lv, old + (n.op === '++' ? 1 : -1));
        return old;
      }
      case 'call':
        return call(n.name, n.args);
      case 'subsep':
        return keyOf(n);
    }
    throw new AwkError(`cannot evaluate ${n.t}`);
  };
  const exec = (s: N): void => {
    tick();
    switch (s.t) {
      case 'block':
        for (const x of s.body) exec(x);
        return;
      case 'expr':
        ev(s.e);
        return;
      case 'print': {
        const ofmt = toStr(vars.get('OFMT'));
        const parts = s.args.length ? s.args.map((a: N) => toStr(ev(a), ofmt)) : [toStr(fields[0])];
        write(parts.join(toStr(vars.get('OFS'))) + toStr(vars.get('ORS')));
        return;
      }
      case 'printf': {
        const [f, ...rest] = s.args.map(ev);
        write(sprintf(toStr(f), rest));
        return;
      }
      case 'if':
        if (truthy(ev(s.c))) exec(s.a);
        else if (s.b) exec(s.b);
        return;
      case 'while':
        while (truthy(ev(s.c))) {
          try {
            exec(s.body);
          } catch (e) {
            if (e instanceof Break) break;
            if (!(e instanceof Continue)) throw e;
          }
        }
        return;
      case 'do':
        do {
          try {
            exec(s.body);
          } catch (e) {
            if (e instanceof Break) break;
            if (!(e instanceof Continue)) throw e;
          }
        } while (truthy(ev(s.c)));
        return;
      case 'for':
        for (s.init && ev(s.init); s.c ? truthy(ev(s.c)) : true; s.inc && ev(s.inc)) {
          try {
            exec(s.body);
          } catch (e) {
            if (e instanceof Break) break;
            if (!(e instanceof Continue)) throw e;
          }
        }
        return;
      case 'forin':
        for (const k of [...arr(s.arr).keys()]) {
          setVar(s.v, new StrNum(k));
          try {
            exec(s.body);
          } catch (e) {
            if (e instanceof Break) break;
            if (!(e instanceof Continue)) throw e;
          }
        }
        return;
      case 'next':
        throw new Next();
      case 'break':
        throw new Break();
      case 'continue':
        throw new Continue();
      case 'exit':
        if (s.e) ev(s.e);
        throw new Exit();
      case 'delete':
        if (s.key) arr(s.name).delete(keyOf(s.key));
        else arr(s.name).clear();
        return;
    }
    throw new AwkError(`cannot run ${s.t}`);
  };
  const runBody = (body: N[] | null) => {
    if (!body) write(toStr(fields[0]) + toStr(vars.get('ORS')));
    else for (const st of body) exec(st);
  };
  const inRange = new Map<number, boolean>();
  try {
    let exited = false;
    try {
      for (const it of items) if (it.kind === 'begin') runBody(it.body);
    } catch (e) {
      if (e instanceof Exit) exited = true;
      else throw e;
    }
    const hasMain = items.some((it) => it.kind === 'main' || it.kind === 'range' || it.kind === 'end');
    if (!exited && hasMain) {
      try {
        for (const line of input) {
          vars.set('NR', toNum(vars.get('NR')) + 1);
          vars.set('FNR', toNum(vars.get('FNR')) + 1);
          setRecord(line);
          try {
            items.forEach((it, idx) => {
              if (it.kind === 'main') {
                if (!it.pat || truthy(ev(it.pat))) runBody(it.body);
              } else if (it.kind === 'range') {
                let on = inRange.get(idx) || false;
                if (!on && truthy(ev(it.pat!))) on = true;
                if (on) {
                  if (truthy(ev(it.pat2!))) inRange.set(idx, false);
                  else inRange.set(idx, true);
                  runBody(it.body);
                }
              }
            });
          } catch (e) {
            if (!(e instanceof Next)) throw e;
          }
        }
      } catch (e) {
        if (!(e instanceof Exit)) throw e;
      }
    }
    try {
      for (const it of items) if (it.kind === 'end') runBody(it.body);
    } catch (e) {
      if (!(e instanceof Exit)) throw e;
    }
  } catch (e) {
    if (e instanceof Break || e instanceof Continue) return { out, error: 'awk: break or continue outside a loop' };
    if (e instanceof Next) return { out, error: 'awk: next used in BEGIN or END' };
    return { out: pending ? [...out, pending] : out, error: 'awk: ' + (e as Error).message };
  }
  if (pending) out.push(pending);
  return { out };
}
