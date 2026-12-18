// Models of two things bash does before a command runs: expanding the
// command line (step by step) and wiring file descriptors for redirections.
// Pure logic, testable in Node.

/* ======================= expansion ======================= */
/** q: 0 unquoted, 1 single-quoted or escaped (literal), 2 double-quoted. */
export type Ch = { c: string; q: 0 | 1 | 2; mark?: boolean; exp?: boolean; brk?: boolean };
export type Word = { op?: string; ch: Ch[]; hadQuote?: boolean };
export type Env = { vars: Record<string, string>; pos: string[]; files: Record<string, string[]>; cwd: string; home: string; users: string[]; cmds: Record<string, string> };

export const DEFAULT_ENV: Env = {
  vars: { HOME: '/home/alice', USER: 'alice', PWD: '/home/alice/project', OLDPWD: '/home/alice', file: 'my report.txt', dir: '/var/log', empty: '', count: '3', pattern: '*.log', greeting: 'hello   world', '?': '0', $: '4242', '0': 'bash' },
  pos: ['first arg', 'second'],
  files: {
    '/home/alice/project': ['app.log', 'error.log', 'my report.txt', 'notes.txt', 'old.log.gz', 'script.sh', '.env', 'data/'],
    '/var/log': ['boot.log', 'dnf.log', 'messages', 'secure', 'audit/'],
    '/home/alice': ['project/', 'Downloads/', '.bashrc'],
  },
  cwd: '/home/alice/project',
  home: '/home/alice',
  users: ['alice', 'bob', 'root'],
  cmds: { whoami: 'alice', pwd: '/home/alice/project', hostname: 'web01', 'date +%F': '2026-12-18', date: 'Fri Dec 18 09:14:02 UTC 2026', 'id -u': '1000', 'uname -r': '6.12.0-55.el10.x86_64', 'cat names.txt': 'anna\nbob\ncarla', 'wc -l < notes.txt': '42' },
};

const OPCH = '|&;<>';
const asText = (w: Ch[]) => w.map((c) => c.c).join('');

/** Split a command line into words, keeping quote information per character. */
export function tokenize(line: string): Word[] {
  const words: Word[] = [];
  let cur: Ch[] | null = null;
  let hadQuote = false;
  const push = (c: Ch) => {
    if (!cur) (cur = []), (hadQuote = false);
    cur.push(c);
  };
  const end = () => {
    if (cur) words.push({ ch: cur, hadQuote });
    cur = null;
  };
  // copy a $( ... ), $(( ... )), ${ ... } or `...` unit as-is
  const unit = (i: number, q: 0 | 2): number => {
    if (line[i] === '`') {
      const j = line.indexOf('`', i + 1);
      const e = j < 0 ? line.length : j + 1;
      for (let k = i; k < e; k++) push({ c: line[k], q });
      return e;
    }
    const open = line[i + 1];
    const close = open === '(' ? ')' : '}';
    let depth = 0;
    let k = i + 1;
    for (; k < line.length; k++) {
      if (line[k] === open) depth++;
      else if (line[k] === close && --depth === 0) break;
    }
    const e = Math.min(k + 1, line.length);
    for (let x = i; x < e; x++) push({ c: line[x], q });
    return e;
  };
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === ' ' || c === '\t') {
      end();
      i++;
    } else if (OPCH.includes(c)) {
      // 2>, 2>&1 and similar stay together as one operator
      end();
      const m = line.slice(i).match(/^(\|\||&&|\|&|>>|>&\d?|<&\d?|&>>?|>|<|\||;|&)/)!;
      words.push({ op: m[0], ch: [] });
      i += m[0].length;
    } else if (c === "'") {
      push({ c, q: 1, mark: true });
      hadQuote = true;
      const j = line.indexOf("'", i + 1);
      const e = j < 0 ? line.length : j;
      for (let k = i + 1; k < e; k++) push({ c: line[k], q: 1 });
      if (j >= 0) push({ c: "'", q: 1, mark: true });
      i = e + 1;
    } else if (c === '"') {
      push({ c, q: 2, mark: true });
      hadQuote = true;
      i++;
      while (i < line.length && line[i] !== '"') {
        if (line[i] === '\\' && '$`"\\'.includes(line[i + 1] || 'x')) {
          push({ c: '\\', q: 2, mark: true });
          push({ c: line[i + 1], q: 1 });
          i += 2;
        } else if ((line[i] === '$' && (line[i + 1] === '(' || line[i + 1] === '{')) || line[i] === '`') i = unit(i, 2);
        else push({ c: line[i++], q: 2 });
      }
      if (line[i] === '"') push({ c: '"', q: 2, mark: true });
      i++;
    } else if (c === '\\') {
      push({ c, q: 0, mark: true });
      hadQuote = true;
      if (i + 1 < line.length) push({ c: line[i + 1], q: 1 });
      i += 2;
    } else if ((c === '$' && (line[i + 1] === '(' || line[i + 1] === '{')) || c === '`') i = unit(i, 0);
    else {
      // a digit run right before > or < is a file descriptor number
      if (!cur && /\d/.test(c)) {
        const m = line.slice(i).match(/^(\d+)(>>|>&\d?|<&\d?|>|<)/);
        if (m) {
          words.push({ op: m[0], ch: [] });
          i += m[0].length;
          continue;
        }
      }
      push({ c, q: 0 });
      i++;
    }
  }
  end();
  return words;
}

/* ---- step 1: brace expansion ---- */
function braceOnce(w: Ch[]): Ch[][] | null {
  for (let i = 0; i < w.length; i++) {
    if (w[i].c !== '{' || w[i].q !== 0 || w[i].mark || (i > 0 && w[i - 1].c === '$' && w[i - 1].q !== 1)) continue;
    let depth = 0;
    const commas: number[] = [];
    let j = i;
    for (; j < w.length; j++) {
      const ch = w[j];
      if (ch.q !== 0 || ch.mark) continue;
      if (ch.c === '{') depth++;
      else if (ch.c === '}') {
        if (--depth === 0) break;
      } else if (ch.c === ',' && depth === 1) commas.push(j);
    }
    if (j >= w.length) continue;
    const pre = w.slice(0, i);
    const post = w.slice(j + 1);
    if (commas.length) {
      const bounds = [i, ...commas, j];
      const alts = bounds.slice(0, -1).map((b, k) => w.slice(b + 1, bounds[k + 1]));
      return alts.map((a) => [...pre, ...a, ...post]);
    }
    const inner = asText(w.slice(i + 1, j));
    const m = inner.match(/^(-?\d+|[A-Za-z])\.\.(-?\d+|[A-Za-z])(?:\.\.(-?\d+))?$/);
    if (m && /\d/.test(m[1]) === /\d/.test(m[2])) {
      const step = Math.abs(Number(m[3] || 1)) || 1;
      const items: string[] = [];
      if (/\d/.test(m[1])) {
        const a = Number(m[1]), b = Number(m[2]);
        const width = /^-?0\d/.test(m[1]) || /^-?0\d/.test(m[2]) ? Math.max(m[1].length, m[2].length) : 0;
        for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? step : -step) items.push(width ? String(Math.abs(v)).padStart(width - (v < 0 ? 1 : 0), '0').replace(/^/, v < 0 ? '-' : '') : String(v));
      } else {
        const a = m[1].charCodeAt(0), b = m[2].charCodeAt(0);
        for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? step : -step) items.push(String.fromCharCode(v));
      }
      if (items.length > 200) return null;
      return items.map((s) => [...pre, ...[...s].map((c) => ({ c, q: 0 as const })), ...post]);
    }
  }
  return null;
}
export function braceExpand(w: Ch[]): Ch[][] {
  const r = braceOnce(w);
  if (!r) return [w];
  return r.flatMap(braceExpand);
}

/* ---- step 2: tilde ---- */
export function tilde(w: Ch[], env: Env): Ch[] {
  if (!w.length || w[0].c !== '~' || w[0].q !== 0) return w;
  let j = 1;
  while (j < w.length && w[j].c !== '/' && w[j].q === 0 && !w[j].mark) j++;
  if (j < w.length && w[j].c !== '/') return w;
  const name = asText(w.slice(1, j));
  const val = name === '' ? env.vars.HOME : name === '+' ? env.vars.PWD : name === '-' ? env.vars.OLDPWD : env.users.includes(name) ? (name === 'root' ? '/root' : '/home/' + name) : null;
  if (val == null) return w;
  return [...[...val].map((c) => ({ c, q: 1 as const, exp: true })), ...w.slice(j)];
}

/* ---- step 3: parameters, command substitution, arithmetic ---- */
function arith(expr: string, env: Env): string {
  const toks = expr.match(/\d+|[A-Za-z_]\w*|\*\*|[<>=!]=|&&|\|\||[-+*/%()<>!]/g) || [];
  let p = 0;
  const val = (t: string) => (/^\d/.test(t) ? Number(t) : Number(env.vars[t] || 0) || 0);
  const prim = (): number => {
    const t = toks[p++];
    if (t === '(') {
      const v = or();
      p++;
      return v;
    }
    if (t === '-') return -prim();
    if (t === '+') return prim();
    if (t === '!') return prim() ? 0 : 1;
    if (t === undefined) throw new Error('syntax error');
    return val(t.replace(/^\$/, ''));
  };
  const pow = (): number => {
    const b = prim();
    if (toks[p] === '**') {
      p++;
      return b ** pow();
    }
    return b;
  };
  const mul = (): number => {
    let v = pow();
    while (['*', '/', '%'].includes(toks[p])) {
      const o = toks[p++];
      const r = pow();
      if (o !== '*' && r === 0) throw new Error('division by 0');
      v = o === '*' ? v * r : o === '/' ? Math.trunc(v / r) : v % r;
    }
    return v;
  };
  const add = (): number => {
    let v = mul();
    while (toks[p] === '+' || toks[p] === '-') v = toks[p++] === '+' ? v + mul() : v - mul();
    return v;
  };
  const cmp = (): number => {
    let v = add();
    while (['<', '>', '<=', '>=', '==', '!='].includes(toks[p])) {
      const o = toks[p++];
      const r = add();
      v = Number(o === '<' ? v < r : o === '>' ? v > r : o === '<=' ? v <= r : o === '>=' ? v >= r : o === '==' ? v === r : v !== r);
    }
    return v;
  };
  const and = (): number => {
    let v = cmp();
    while (toks[p] === '&&') (p++), (v = Number(!!v && !!cmp()));
    return v;
  };
  const or = (): number => {
    let v = and();
    while (toks[p] === '||') (p++), (v = Number(!!v || !!and()));
    return v;
  };
  const v = or();
  if (p < toks.length) throw new Error('syntax error');
  return String(v);
}
const globToRe = (g: string) => new RegExp('^' + g.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
function param(body: string, env: Env, notes: string[]): string {
  const get = (n: string): string | undefined => {
    if (/^\d+$/.test(n)) return n === '0' ? env.vars['0'] : env.pos[Number(n) - 1];
    if (n === '#') return String(env.pos.length);
    if (n === '@' || n === '*') return env.pos.join(' ');
    return env.vars[n];
  };
  let m = body.match(/^#(\w+|[@*#?$])$/);
  if (m) return String((get(m[1]) ?? '').length);
  m = body.match(/^(\w+|[@*#?$])(?::?[-=+?]|##?|%%?|\/\/?|:)?(.*)$/s);
  if (!m) {
    notes.push(`\${${body}}: bad substitution`);
    return '';
  }
  const name = m[1];
  const opM = body.slice(name.length).match(/^(:?[-=+?]|##?|%%?|\/\/?|:)/);
  const op = opM ? opM[1] : '';
  const arg = body.slice(name.length + op.length);
  const v = get(name);
  const unsetOrEmpty = v === undefined || v === '';
  switch (op) {
    case '':
      return v ?? '';
    case ':-':
      return unsetOrEmpty ? arg : v!;
    case '-':
      return v === undefined ? arg : v;
    case ':=':
    case '=':
      if (op === ':=' ? unsetOrEmpty : v === undefined) {
        env.vars[name] = arg;
        notes.push(`\${${body}} also sets ${name}="${arg}" for the rest of the script.`);
        return arg;
      }
      return v!;
    case ':+':
      return unsetOrEmpty ? '' : arg;
    case '+':
      return v === undefined ? '' : arg;
    case ':?':
    case '?':
      if (op === ':?' ? unsetOrEmpty : v === undefined) notes.push(`bash would stop here with: ${name}: ${arg || 'parameter null or not set'}`);
      return v ?? '';
    case '#':
    case '##': {
      const s = v ?? '';
      const lens = [...Array(s.length + 1).keys()];
      const hits = lens.filter((k) => globToRe(arg).test(s.slice(0, k)));
      if (!hits.length) return s;
      return s.slice(op === '#' ? hits[0] : hits[hits.length - 1]);
    }
    case '%':
    case '%%': {
      const s = v ?? '';
      const starts = [...Array(s.length + 1).keys()];
      const hits = starts.filter((k) => globToRe(arg).test(s.slice(k)));
      if (!hits.length) return s;
      return s.slice(0, op === '%' ? hits[hits.length - 1] : hits[0]);
    }
    case '/':
    case '//': {
      const [pat, rep = ''] = arg.split('/');
      const re = new RegExp(pat.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.'), op === '//' ? 'g' : '');
      return (v ?? '').replace(re, rep);
    }
    case ':': {
      const [off, len] = arg.split(':').map((x) => Number(x.trim()));
      const s = v ?? '';
      const start = off < 0 ? Math.max(0, s.length + off) : off;
      return len === undefined || isNaN(len) ? s.slice(start) : s.substr(start, len);
    }
  }
  return v ?? '';
}
function cmdsub(cmd: string, env: Env, notes: string[]): string {
  const c = cmd.trim();
  if (env.cmds[c] !== undefined) return env.cmds[c];
  const echo = c.match(/^echo\s+(.*)$/);
  if (echo) return echo[1].replace(/^["']|["']$/g, '');
  if (c === 'ls') return env.files[env.cwd].filter((f) => !f.startsWith('.')).map((f) => f.replace(/\/$/, '')).join('\n');
  notes.push(`$(${c}) runs a command; this model does not know its output, so it shows <output of ${c}>.`);
  return `<output of ${c}>`;
}

export function expandParams(w: Ch[], env: Env, notes: string[]): Ch[] {
  const out: Ch[] = [];
  let i = 0;
  const emit = (s: string, q: 0 | 1 | 2) => {
    for (const c of s) out.push({ c, q, exp: true });
  };
  while (i < w.length) {
    const ch = w[i];
    const active = (ch.c === '$' || ch.c === '`') && ch.q !== 1 && !ch.mark;
    if (!active) {
      out.push(ch);
      i++;
      continue;
    }
    const q = ch.q;
    const rest = asText(w.slice(i));
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^\$\(\((.*?)\)\)/))) {
      let r: string;
      try {
        r = arith(m[1], env);
      } catch (e) {
        notes.push(`$((${m[1]})): ${(e as Error).message}`);
        r = '';
      }
      emit(r, q);
      i += m[0].length;
    } else if ((m = rest.match(/^\$\((.*)\)/s)) || (m = rest.match(/^`([^`]*)`/))) {
      // find the matching close paren for $( ... )
      let len = m[0].length;
      if (rest.startsWith('$(')) {
        let depth = 0;
        for (let k = 1; k < rest.length; k++) {
          if (rest[k] === '(') depth++;
          else if (rest[k] === ')' && --depth === 0) {
            len = k + 1;
            break;
          }
        }
      }
      const inner = rest.startsWith('$(') ? rest.slice(2, len - 1) : m[1];
      emit(cmdsub(inner, env, notes).replace(/\n+$/, ''), q);
      i += len;
    } else if ((m = rest.match(/^\$\{([^}]*)\}/))) {
      if ((m[1] === '@' || m[1] === '*') && q === 2) atList(m[1]);
      else emit(param(m[1], env, notes), q);
      i += m[0].length;
    } else if ((m = rest.match(/^\$([A-Za-z_]\w*|[0-9]|[@*#?$])/))) {
      if ((m[1] === '@' || m[1] === '*') && q === 2) atList(m[1]);
      else emit(param(m[1], env, notes), q);
      i += m[0].length;
    } else {
      out.push(ch);
      i++;
    }
  }
  return out;
  function atList(which: string) {
    // "$@" gives one word per argument; "$*" joins them with a space
    env.pos.forEach((a, k) => {
      if (k > 0) {
        if (which === '@') out.push({ c: '', q: 2, brk: true, exp: true });
        else out.push({ c: ' ', q: 2, exp: true });
      }
      emit(a, 2);
    });
  }
}

/* ---- step 4: word splitting ---- */
export function splitWords(w: Ch[], hadQuote: boolean): Ch[][] {
  const fields: Ch[][] = [];
  let cur: Ch[] = [];
  let started = false;
  for (const ch of w) {
    if (ch.brk || (ch.exp && ch.q === 0 && /[ \t\n]/.test(ch.c))) {
      if (started || ch.brk) fields.push(cur);
      cur = [];
      started = false;
      continue;
    }
    cur.push(ch);
    started = true;
  }
  if (started) fields.push(cur);
  // an unquoted expansion that produced nothing disappears; "" stays
  return fields.filter((f) => f.length > 0 || hadQuote).map((f) => f);
}

/* ---- step 5: pathname expansion ---- */
export function glob(w: Ch[], env: Env): Ch[][] | null {
  const isMeta = (ch: Ch) => ch.q === 0 && !ch.mark && (ch.c === '*' || ch.c === '?' || ch.c === '[');
  if (!w.some(isMeta)) return null;
  const visible = w.filter((ch) => !ch.mark);
  const text = asText(visible);
  const slash = text.lastIndexOf('/');
  const dirPart = slash >= 0 ? text.slice(0, slash + 1) : '';
  const basePart = visible.slice(slash + 1);
  if (visible.slice(0, slash + 1).some(isMeta)) return null;
  let src = '^';
  for (let i = 0; i < basePart.length; i++) {
    const ch = basePart[i];
    if (isMeta(ch) && ch.c === '*') src += '[^/]*';
    else if (isMeta(ch) && ch.c === '?') src += '[^/]';
    else if (isMeta(ch) && ch.c === '[') {
      const close = basePart.findIndex((x, k) => k > i + 1 && x.c === ']');
      if (close < 0) {
        src += '\\[';
        continue;
      }
      let body = asText(basePart.slice(i + 1, close));
      if (body.startsWith('!')) body = '^' + body.slice(1);
      src += '[' + body.replace(/\\/g, '\\\\') + ']';
      i = close;
    } else src += ch.c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  const re = new RegExp(src + '$');
  const absDir = dirPart === '' ? env.cwd : dirPart.startsWith('/') ? dirPart.replace(/\/$/, '') || '/' : env.cwd + '/' + dirPart.replace(/\/$/, '');
  const list = env.files[absDir];
  if (!list) return [];
  const hidden = basePart[0] && basePart[0].c === '.';
  const hits = list
    .map((f) => f.replace(/\/$/, ''))
    .filter((f) => (hidden || !f.startsWith('.')) && re.test(f))
    .sort((a, b) => a.localeCompare(b, 'en'));
  return hits.map((f) => [...(dirPart + f)].map((c) => ({ c, q: 1 as const, exp: true })));
}

export type Step = { name: string; what: string; words: Word[]; changed: boolean; notes: string[] };

/** Run every expansion step bash performs, recording the words after each. */
export function expandLine(line: string, env0: Env = DEFAULT_ENV): Step[] {
  const env: Env = JSON.parse(JSON.stringify(env0));
  const snap = (ws: Word[]) => ws.map((w) => w.op || asText(w.ch)).join('\u0000');
  const steps: Step[] = [];
  let words = tokenize(line);
  steps.push({ name: 'Read the line', what: 'The shell splits the line into words at unquoted spaces. Quotes and backslashes are kept for now.', words, changed: true, notes: [] });
  const stage = (name: string, what: string, fn: (w: Word, notes: string[]) => Word[]) => {
    const notes: string[] = [];
    const before = snap(words);
    words = words.flatMap((w) => (w.op ? [w] : fn(w, notes)));
    steps.push({ name, what, words, changed: snap(words) !== before, notes });
  };
  stage('1. Brace expansion', '{a,b} and {1..5} turn one word into several. It is pure text: no files are checked.', (w) => braceExpand(w.ch).map((ch) => ({ ch, hadQuote: w.hadQuote })));
  stage('2. Tilde expansion', 'An unquoted ~ at the start of a word becomes a home directory.', (w) => [{ ch: tilde(w.ch, env), hadQuote: w.hadQuote }]);
  stage('3. Variables, $(commands), $((arithmetic))', 'Each $ is replaced by its value, left to right. Inside double quotes the result stays one word.', (w, notes) => [{ ch: expandParams(w.ch, env, notes), hadQuote: w.hadQuote }]);
  stage('4. Word splitting', 'Unquoted results of step 3 are split at spaces, tabs and newlines. An unquoted empty result vanishes.', (w) => splitWords(w.ch, !!w.hadQuote).map((ch) => ({ ch, hadQuote: w.hadQuote })));
  stage('5. Globbing', 'Unquoted * ? [ ] are matched against file names. No match: the pattern stays as it is.', (w) => {
    const g = glob(w.ch, env);
    return g && g.length ? g.map((ch) => ({ ch })) : [w];
  });
  stage('6. Quote removal', 'Finally the quote characters and backslashes that did the quoting are removed.', (w) => [{ ch: w.ch.filter((c) => !c.mark) }]);
  return steps;
}

/* ======================= redirection ======================= */
export type Target = { kind: 'tty' | 'kbd' | 'file' | 'null' | 'pipe-in' | 'pipe-out' | 'closed'; name?: string; append?: boolean; peer?: string };
export type Stage = { cmd: string; fds: Record<number, Target>; steps: { op: string; text: string }[]; warn: string[] };

export function describe(t: Target): string {
  switch (t.kind) {
    case 'tty':
      return 'the terminal';
    case 'kbd':
      return 'the keyboard (terminal)';
    case 'null':
      return '/dev/null (thrown away)';
    case 'file':
      return `file ${t.name}${t.append ? ' (appended)' : t.name ? ' (emptied first)' : ''}`;
    case 'pipe-in':
      return `the pipe from ${t.peer}`;
    case 'pipe-out':
      return `the pipe to ${t.peer}`;
    case 'closed':
      return 'closed';
  }
}

/** Work out where each file descriptor of each command in a pipeline points. */
export function redirect(line: string): { stages: Stage[]; error?: string } {
  const toks = tokenize(line);
  const parts: { words: Word[]; amp: boolean }[] = [{ words: [], amp: false }];
  for (const t of toks) {
    if (t.op === '|' || t.op === '|&') {
      parts[parts.length - 1].amp = t.op === '|&';
      parts.push({ words: [], amp: false });
    } else if (t.op && ['&&', '||', ';', '&'].includes(t.op)) return { stages: [], error: `This model follows one pipeline; "${t.op}" starts another command.` };
    else parts[parts.length - 1].words.push(t);
  }
  const names = parts.map((p) => {
    const w = p.words.find((x) => !x.op);
    return w ? asText(w.ch.filter((c) => !c.mark)) : '?';
  });
  const stages: Stage[] = [];
  for (let k = 0; k < parts.length; k++) {
    const fds: Record<number, Target> = {
      0: k === 0 ? { kind: 'kbd' } : { kind: 'pipe-in', peer: names[k - 1] },
      1: k === parts.length - 1 ? { kind: 'tty' } : { kind: 'pipe-out', peer: names[k + 1] },
      2: { kind: 'tty' },
    };
    const steps: { op: string; text: string }[] = [];
    const warn: string[] = [];
    if (k > 0 || parts.length > 1) {
      if (k > 0) steps.push({ op: '|', text: `stdin (0) is connected to the pipe from ${names[k - 1]}.` });
      if (k < parts.length - 1) steps.push({ op: '|', text: `stdout (1) is connected to the pipe to ${names[k + 1]}. The pipe is set up before any redirection on this command.` });
    }
    const ws = parts[k].words;
    const args: string[] = [];
    const files = new Set<string>();
    let readFrom = '';
    for (let i = 0; i < ws.length; i++) {
      const w = ws[i];
      if (!w.op) {
        args.push(asText(w.ch.filter((c) => !c.mark)));
        continue;
      }
      const m = w.op.match(/^(\d*)(>>|>&|<&|&>>|&>|>|<)(\d*)$/);
      if (!m) return { stages: [], error: `Unknown operator "${w.op}".` };
      let [, fdS, op, dupS] = m;
      let word = '';
      if (dupS === '' && (op === '>&' || op === '<&')) {
        const nx = ws[i + 1];
        const t = nx && !nx.op ? asText(nx.ch.filter((c) => !c.mark)) : '';
        if (/^\d+$/.test(t) || t === '-') (dupS = t), i++;
        else if (op === '>&' && t && fdS === '') {
          op = '&>';
          word = t;
          i++;
        } else return { stages: [], error: `"${w.op}" needs a file descriptor number after it.` };
      } else if (!['>&', '<&'].includes(op)) {
        const nx = ws[i + 1];
        if (!nx || nx.op) return { stages: [], error: `"${w.op}" needs a file name after it.` };
        word = asText(nx.ch.filter((c) => !c.mark));
        i++;
      }
      const fileT = (append: boolean): Target => (word === '/dev/null' ? { kind: 'null' } : word === '/dev/stderr' ? { ...fds[2] } : word === '/dev/stdout' ? { ...fds[1] } : { kind: 'file', name: word, append });
      const label = w.op + (word ? ' ' + word : dupS && !/\d$/.test(w.op) ? ' ' + dupS : '');
      if (op === '>' || op === '>>') {
        const fd = fdS === '' ? 1 : Number(fdS);
        fds[fd] = fileT(op === '>>');
        if (fds[fd].kind === 'file') files.add(word);
        steps.push({ op: label, text: `fd ${fd} (${fdName(fd)}) now points to ${describe(fds[fd])}.` });
      } else if (op === '&>' || op === '&>>') {
        fds[1] = fileT(op === '&>>');
        fds[2] = { ...fds[1] };
        if (fds[1].kind === 'file') files.add(word);
        steps.push({ op: label, text: `stdout and stderr both point to ${describe(fds[1])}.` });
      } else if (op === '<') {
        const fd = fdS === '' ? 0 : Number(fdS);
        fds[fd] = word === '/dev/null' ? { kind: 'null' } : { kind: 'file', name: word };
        readFrom = word;
        steps.push({ op: label, text: `fd ${fd} (${fdName(fd)}) now reads from ${word}.` });
      } else {
        const fd = fdS === '' ? (op === '>&' ? 1 : 0) : Number(fdS);
        if (dupS === '-') {
          fds[fd] = { kind: 'closed' };
          steps.push({ op: label, text: `fd ${fd} is closed.` });
        } else {
          const src = Number(dupS);
          if (!fds[src] || fds[src].kind === 'closed') return { stages: [], error: `${dupS}: Bad file descriptor (fd ${dupS} is not open at this point).` };
          fds[fd] = { ...fds[src], append: fds[src].append };
          steps.push({ op: label, text: `fd ${fd} (${fdName(fd)}) becomes a copy of fd ${src}: it now points to ${describe(fds[src])}. Later changes to fd ${src} do not move it.` });
        }
      }
    }
    if (parts[k].amp) {
      fds[2] = { ...fds[1] };
      steps.push({ op: '|&', text: `|& adds 2>&1 after the other redirections: stderr also goes into the pipe to ${names[k + 1]}.` });
    }
    // the classic ordering trap
    const ops = ws.filter((w) => w.op).map((w) => w.op!);
    const dupAt = ops.findIndex((o) => /^2>&1$/.test(o));
    const fileAt = ops.findIndex((o) => /^1?>>?$/.test(o));
    if (dupAt >= 0 && fileAt > dupAt) {
      if (fds[2].kind === 'tty') warn.push('2>&1 comes before > file, so stderr copied stdout while stdout still pointed at the terminal. Errors stay on screen. Write > file 2>&1 instead.');
      else warn.push(`2>&1 comes before >, so stderr kept the old stdout (${describe(fds[2])}) and only stdout moved. A deliberate trick when you want only the errors to go on.`);
    }
    if (readFrom && files.has(readFrom)) warn.push(`${readFrom} is emptied by > before the command starts, so the command reads an empty file. Write to a new file, then move it (or use sponge).`);
    stages.push({ cmd: args.join(' ') || '?', fds, steps, warn });
  }
  return { stages };
}
export const fdName = (fd: number) => (fd === 0 ? 'stdin' : fd === 1 ? 'stdout' : fd === 2 ? 'stderr' : `fd ${fd}`);
