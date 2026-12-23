// Interactive explorers inside notes: ```explore <name> blocks (see diagrams.mjs).
// Change an option, see the result. Everything runs in the page; nothing is sent anywhere.

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* ---------- chmod: bits, octal, ls -l, and what each person can do ---------- */
function chmodExplorer(el: HTMLElement) {
  const who = ['Owner (u)', 'Group (g)', 'Others (o)'];
  const what = ['r', 'w', 'x'];
  el.innerHTML = `
    <div class="ex-head">Permissions explorer <span class="muted">click the bits or type a mode</span></div>
    <div class="ex-row">
      <label class="ex-field">chmod <input type="text" class="ex-mode" value="750" spellcheck="false" aria-label="Mode, octal or symbolic"></label>
      <div class="ex-seg" role="group" aria-label="File type"><button type="button" data-t="f" class="on">File</button><button type="button" data-t="d">Directory</button></div>
    </div>
    <table class="ex-grid"><thead><tr><th></th>${what.map((w) => `<th>${w}</th>`).join('')}<th>octal</th></tr></thead><tbody>
      ${who.map((w, i) => `<tr><th scope="row">${w}</th>${what.map((_, j) => `<td><input type="checkbox" data-b="${8 - (i * 3 + j)}" aria-label="${w} ${what[j]}"></td>`).join('')}<td class="ex-oct" data-o="${i}"></td></tr>`).join('')}
    </tbody></table>
    <div class="ex-row ex-special">
      <label><input type="checkbox" data-b="11"> setuid (4)</label>
      <label><input type="checkbox" data-b="10"> setgid (2)</label>
      <label><input type="checkbox" data-b="9"> sticky (1)</label>
    </div>
    <pre class="ex-out"></pre>
    <ul class="ex-explain"></ul>`;
  let mode = 0o750;
  let dir = false;
  const input = el.querySelector<HTMLInputElement>('.ex-mode')!;
  const boxes = [...el.querySelectorAll<HTMLInputElement>('input[data-b]')];

  const lsString = (m: number) => {
    const t = dir ? 'd' : '-';
    const c = (bit: number, ch: string) => (m & (1 << bit) ? ch : '-');
    const x = (bit: number, special: number, on: string, off: string) => (m & (1 << special) ? (m & (1 << bit) ? on : off) : c(bit, 'x'));
    return t + c(8, 'r') + c(7, 'w') + x(6, 11, 's', 'S') + c(5, 'r') + c(4, 'w') + x(3, 10, 's', 'S') + c(2, 'r') + c(1, 'w') + x(0, 9, 't', 'T');
  };
  const can = (m: number, shift: number) => {
    const r = m & (4 << shift), w = m & (2 << shift), x = m & (1 << shift);
    if (dir) {
      const out: string[] = [];
      if (r) out.push('list the names inside');
      if (x) out.push('enter it and reach files by name');
      if (w && x) out.push('create, rename and delete files in it');
      else if (w) out.push('nothing more from w: writing to a directory needs x too');
      if (r && !x) out.push('(names only: no sizes or owners without x)');
      return out.length ? out.join(', ') : 'nothing';
    }
    const out = [r && 'read it', w && 'change its contents', x && 'run it as a program'].filter(Boolean) as string[];
    return out.length ? out.join(', ') : 'nothing';
  };

  function parseMode(v: string): number | null {
    v = v.trim();
    if (/^[0-7]{1,4}$/.test(v)) return parseInt(v, 8);
    // symbolic: u+x,go-w,a=r ...
    let m = mode;
    for (const part of v.split(',')) {
      const p = part.match(/^([ugoa]*)([+\-=])([rwxst]*)$/);
      if (!p) return null;
      const targets = (p[1] || 'a').replace('a', 'ugo');
      let bits = 0;
      for (const t of targets) {
        const sh = t === 'u' ? 6 : t === 'g' ? 3 : 0;
        for (const ch of p[3]) {
          if (ch === 'r') bits |= 4 << sh;
          if (ch === 'w') bits |= 2 << sh;
          if (ch === 'x') bits |= 1 << sh;
          if (ch === 's' && t === 'u') bits |= 0o4000;
          if (ch === 's' && t === 'g') bits |= 0o2000;
          if (ch === 't') bits |= 0o1000;
        }
      }
      if (p[2] === '+') m |= bits;
      else if (p[2] === '-') m &= ~bits;
      else {
        let mask = 0;
        for (const t of targets) mask |= t === 'u' ? 0o4700 : t === 'g' ? 0o2070 : 0o1007;
        m = (m & ~mask) | bits;
      }
    }
    return m;
  }

  function render(fromInput = false) {
    boxes.forEach((b) => (b.checked = !!(mode & (1 << Number(b.dataset.b)))));
    el.querySelectorAll<HTMLElement>('.ex-oct').forEach((o) => (o.textContent = String((mode >> (6 - 3 * Number(o.dataset.o))) & 7)));
    const oct = (mode & 0o7000 ? (mode >> 9).toString() : '') + ((mode >> 6) & 7) + ((mode >> 3) & 7) + (mode & 7);
    if (!fromInput) input.value = oct;
    el.querySelector('.ex-out')!.textContent = `$ chmod ${oct} ${dir ? 'shared/' : 'deploy.sh'}\n$ ls -l${dir ? 'd shared' : ' deploy.sh'}\n${lsString(mode)}. ${dir ? 2 : 1} alice devs 4096 Dec 18 09:14 ${dir ? 'shared' : 'deploy.sh'}`;
    const lines = [
      `<li><b>alice</b> (owner): ${can(mode, 6)}</li>`,
      `<li><b>members of devs</b> (group): ${can(mode, 3)}</li>`,
      `<li><b>everyone else</b>: ${can(mode, 0)}</li>`,
    ];
    if (mode & 0o4000) lines.push(dir ? '<li>setuid on a directory is ignored on Linux.</li>' : '<li><b>setuid</b>: the program runs with alice\'s identity, whoever starts it (like <code>passwd</code> runs as root). Ignored on scripts.</li>');
    if (mode & 0o2000) lines.push(dir ? '<li><b>setgid</b> on a directory: new files inside get the group <code>devs</code>, not the creator\'s group. The usual setting for shared folders.</li>' : '<li><b>setgid</b>: the program runs with the group <code>devs</code>.</li>');
    if (mode & 0o1000) lines.push(dir ? '<li><b>sticky</b>: in this directory only a file\'s owner (or root) can delete or rename it, as in <code>/tmp</code>.</li>' : '<li>sticky on a file has no effect on Linux.</li>');
    if (((mode >> 6) & 7) < ((mode >> 3) & 7) || ((mode >> 6) & 7) < (mode & 7)) lines.push('<li class="ex-warn">The owner has fewer rights than the group or others. The kernel checks only the first class that matches: alice gets the owner bits and nothing else, even though "others" could do more.</li>');
    if (!dir && mode & 0o002) lines.push('<li class="ex-warn">World-writable file: anyone on the system can change it.</li>');
    el.querySelector('.ex-explain')!.innerHTML = lines.join('');
  }

  boxes.forEach((b) => b.addEventListener('change', () => { mode ^= 1 << Number(b.dataset.b); render(); }));
  input.addEventListener('input', () => {
    const m = parseMode(input.value);
    input.classList.toggle('bad', m === null);
    if (m !== null) (mode = m & 0o7777, render(true));
  });
  el.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => b.addEventListener('click', () => {
    dir = b.dataset.t === 'd';
    el.querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('on', x === b));
    render();
  }));
  render();
}

/* ---------- text tools: sort, cut, uniq, grep on sample data ---------- */
type Opts = Record<string, string | boolean>;
const TOOLS: Record<string, { opts: [string, string, 'flag' | 'text', string?][]; run: (lines: string[], o: Opts) => string[]; cmd: (o: Opts) => string; note?: string }> = {
  sort: {
    opts: [['n', '-n numeric', 'flag'], ['r', '-r reverse', 'flag'], ['u', '-u unique', 'flag'], ['t', '-t separator', 'text', ''], ['k', '-k key field', 'text', '']],
    cmd: (o) => `sort${o.n ? ' -n' : ''}${o.r ? ' -r' : ''}${o.u ? ' -u' : ''}${o.t ? ` -t'${o.t}'` : ''}${o.k ? ` -k${o.k}` : ''}`,
    run: (lines, o) => {
      // -kN = from field N to the end of the line; -kN,M = fields N to M
      const [kFrom, kTo] = String(o.k || '').split(',').map((x) => Number(x) || 0);
      const sep = String(o.t || '');
      const key = (l: string) => {
        if (!kFrom) return l;
        const f = sep ? l.split(sep) : l.trim().split(/\s+/);
        return f.slice(kFrom - 1, kTo ? kTo : undefined).join(sep || ' ');
      };
      const num = (s: string) => { const m = s.trim().match(/^-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : 0; };
      const byKey = (a: string, b: string) => {
        const ka = key(a), kb = key(b);
        return o.n ? num(ka) - num(kb) : ka < kb ? -1 : ka > kb ? 1 : 0;
      };
      // like GNU sort: equal keys fall back to the whole line, except with -u
      const cmp = (a: string, b: string) => byKey(a, b) || (o.u ? 0 : a < b ? -1 : a > b ? 1 : 0);
      let out = [...lines].sort(cmp);
      if (o.r) out.reverse();
      if (o.u) out = out.filter((l, i) => i === 0 || byKey(out[i - 1], l) !== 0);
      return out;
    },
    note: 'Sorted in byte order (as with LC_ALL=C). Without -n, "10" comes before "9".',
  },
  cut: {
    opts: [['d', '-d delimiter', 'text', ':'], ['f', '-f fields', 'text', '1']],
    cmd: (o) => `cut -d'${o.d || '\t'}' -f${o.f || '1'}`,
    run: (lines, o) => {
      const d = String(o.d || '\t');
      const want = new Set<number>();
      for (const part of String(o.f || '1').split(',')) {
        const [a, b] = part.split('-');
        const from = Number(a) || 1, to = part.includes('-') ? Number(b) || 99 : from;
        for (let i = from; i <= to; i++) want.add(i);
      }
      return lines.map((l) => (l.includes(d) ? l.split(d).filter((_, i) => want.has(i + 1)).join(d) : l));
    },
    note: 'cut splits on exactly one character: two spaces in a row make an empty field. For columns separated by runs of spaces use awk.',
  },
  uniq: {
    opts: [['s', 'sort first (| sort |)', 'flag'], ['c', '-c count', 'flag'], ['d', '-d only repeated', 'flag'], ['i', '-i ignore case', 'flag']],
    cmd: (o) => `${o.s ? 'sort | ' : ''}uniq${o.c ? ' -c' : ''}${o.d ? ' -d' : ''}${o.i ? ' -i' : ''}`,
    run: (lines, o) => {
      const src = o.s ? [...lines].sort() : lines;
      const groups: [string, number][] = [];
      for (const l of src) {
        const last = groups[groups.length - 1];
        if (last && (o.i ? last[0].toLowerCase() === l.toLowerCase() : last[0] === l)) last[1]++;
        else groups.push([l, 1]);
      }
      return groups.filter(([, n]) => !o.d || n > 1).map(([l, n]) => (o.c ? `${String(n).padStart(7)} ${l}` : l));
    },
    note: 'uniq only merges lines that are next to each other. Untick "sort first" and watch the duplicates come back.',
  },
  grep: {
    opts: [['p', 'pattern', 'text', 'error'], ['i', '-i ignore case', 'flag'], ['v', '-v invert', 'flag'], ['c', '-c count', 'flag'], ['n', '-n line numbers', 'flag'], ['w', '-w whole word', 'flag']],
    cmd: (o) => `grep${o.i ? ' -i' : ''}${o.v ? ' -v' : ''}${o.c ? ' -c' : ''}${o.n ? ' -n' : ''}${o.w ? ' -w' : ''} -E '${o.p || ''}'`,
    run: (lines, o) => {
      let re: RegExp;
      try {
        const src = String(o.p || '');
        re = new RegExp(o.w ? `(^|[^\\w])(${src})($|[^\\w])` : src, o.i ? 'i' : '');
      } catch {
        return ['grep: invalid regular expression'];
      }
      const hits = lines.map((l, i) => [l, i + 1] as const).filter(([l]) => re.test(l) !== !!o.v);
      if (o.c) return [String(hits.length)];
      return hits.map(([l, n]) => (o.n ? `${n}:${l}` : l));
    },
    note: 'Patterns here are extended regular expressions (grep -E): try ^alice, fail(ed)?, [0-9]{3}.',
  },
};

function textExplorer(el: HTMLElement, data: string, which: string[]) {
  const lines = data.replace(/\n+$/, '').split('\n');
  const state: Record<string, Opts> = {};
  for (const t of which) state[t] = Object.fromEntries(TOOLS[t].opts.map(([k, , type, def]) => [k, type === 'text' ? def || '' : false]));
  let tool = which[0];
  el.innerHTML = `
    <div class="ex-head">Try the options <span class="muted">on the sample data below</span></div>
    <div class="ex-seg ex-tools" role="tablist">${which.map((t) => `<button type="button" role="tab" data-tool="${t}">${t}</button>`).join('')}</div>
    <div class="ex-opts"></div>
    <div class="ex-cols">
      <div><div class="ex-cap">Input</div><pre class="ex-in">${esc(lines.join('\n'))}</pre></div>
      <div><div class="ex-cap ex-cmd"></div><pre class="ex-out"></pre></div>
    </div>
    <p class="ex-note muted"></p>`;
  const optsBox = el.querySelector<HTMLElement>('.ex-opts')!;
  function drawOpts() {
    el.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
    const o = state[tool];
    optsBox.innerHTML = TOOLS[tool].opts.map(([k, label, type]) => type === 'flag'
      ? `<label class="ex-chip"><input type="checkbox" data-k="${k}" ${o[k] ? 'checked' : ''}> ${esc(label)}</label>`
      : `<label class="ex-field">${esc(label)} <input type="text" data-k="${k}" value="${esc(String(o[k]))}" spellcheck="false" size="8"></label>`).join('');
    optsBox.querySelectorAll<HTMLInputElement>('input').forEach((i) => i.addEventListener('input', () => {
      o[i.dataset.k!] = i.type === 'checkbox' ? i.checked : i.value;
      run();
    }));
    el.querySelector('.ex-note')!.textContent = TOOLS[tool].note || '';
    run();
  }
  function run() {
    const t = TOOLS[tool];
    el.querySelector('.ex-cmd')!.textContent = `$ ${t.cmd(state[tool])} sample.txt`.replace(/^\$ sort \| uniq(.*) sample\.txt$/, '$ sort sample.txt | uniq$1');
    el.querySelector('.ex-out')!.textContent = t.run(lines, state[tool]).join('\n');
  }
  el.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.addEventListener('click', () => { tool = b.dataset.tool!; drawOpts(); }));
  drawOpts();
}


/* ---------- umask: what new files and directories get ---------- */
function umaskExplorer(el: HTMLElement) {
  el.innerHTML = `
    <div class="ex-head">umask explorer <span class="muted">type a umask and see what new files get</span></div>
    <div class="ex-row"><label class="ex-field">umask <input type="text" class="ex-mode" value="022" spellcheck="false" aria-label="umask"></label>
    <div class="ex-seg" role="group" aria-label="Common values"><button type="button" data-u="022">022</button><button type="button" data-u="002">002</button><button type="button" data-u="027">027</button><button type="button" data-u="077">077</button></div></div>
    <pre class="ex-out"></pre><ul class="ex-explain"></ul>`;
  const input = el.querySelector<HTMLInputElement>('.ex-mode')!;
  const rwx = (m: number) => [6, 3, 0].map((sh) => ((m >> sh) & 4 ? 'r' : '-') + ((m >> sh) & 2 ? 'w' : '-') + ((m >> sh) & 1 ? 'x' : '-')).join('');
  const o3 = (m: number) => m.toString(8).padStart(3, '0');
  function render() {
    const v = input.value.trim();
    const ok = /^[0-7]{1,4}$/.test(v);
    input.classList.toggle('bad', !ok);
    if (!ok) return;
    const u = parseInt(v, 8) & 0o777;
    const f = 0o666 & ~u, d = 0o777 & ~u;
    el.querySelectorAll<HTMLElement>('[data-u]').forEach((b) => b.classList.toggle('on', b.dataset.u === o3(u)));
    el.querySelector('.ex-out')!.textContent = `$ umask ${o3(u)}\n$ touch notes.txt; mkdir reports\n$ ls -ld notes.txt reports\n-${rwx(f)}. 1 alice alice    0 Dec 18 09:14 notes.txt\nd${rwx(d)}. 2 alice alice 4096 Dec 18 09:14 reports`;
    el.querySelector('.ex-explain')!.innerHTML = [
      `<li>Files start from <code>666</code> (programs never create files executable by default), directories from <code>777</code>. The umask <b>removes</b> bits: file <code>${o3(f)}</code>, directory <code>${o3(d)}</code>.</li>`,
      `<li>It is a mask, not a subtraction: <code>666</code> with umask <code>033</code> gives <code>644</code>, not <code>633</code>.</li>`,
      u & 0o002 ? '' : '<li>Others cannot write: the usual safe default.</li>',
      (u & 0o070) === 0o070 && (u & 0o007) === 0o007 ? '<li>Private: only the owner can open anything new. Good for root and for service accounts holding secrets.</li>' : '',
      (u & 0o020) === 0 ? '<li>The group can write: suits shared project directories (often combined with a setgid directory).</li>' : '',
    ].join('');
  }
  input.addEventListener('input', render);
  el.querySelectorAll<HTMLButtonElement>('[data-u]').forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.u!; render(); }));
  render();
}

/* ---------- cron: read a schedule, see the next runs ---------- */
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NAMES: Record<string, string> = { sun: '0', mon: '1', tue: '2', wed: '3', thu: '4', fri: '5', sat: '6', jan: '1', feb: '2', mar: '3', apr: '4', may: '5', jun: '6', jul: '7', aug: '8', sep: '9', oct: '10', nov: '11', dec: '12' };
const MACROS: Record<string, string> = { '@hourly': '0 * * * *', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@weekly': '0 0 * * 0', '@monthly': '0 0 1 * *', '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *' };
export function cronField(src: string, lo: number, hi: number): Set<number> | null {
  const out = new Set<number>();
  for (let part of src.toLowerCase().split(',')) {
    part = part.replace(/[a-z]{3}/g, (m) => NAMES[m] ?? m);
    const m = part.match(/^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/);
    if (!m) return null;
    let a = m[1] === '*' ? lo : Number(m[1]);
    let b = m[2] !== undefined ? Number(m[2]) : m[1] === '*' || m[3] ? hi : a;
    const step = m[3] ? Number(m[3]) : 1;
    if (hi === 7 && a === 7 && b === 7) { a = 0; b = 0; }
    if (a < lo || b > hi || a > b || step < 1) return null;
    for (let i = a; i <= b; i += step) out.add(hi === 7 && i === 7 ? 0 : i);
  }
  return out;
}
export function cronNext(expr: string, from: Date, n: number): Date[] | null {
  const f = (MACROS[expr.trim()] || expr).trim().split(/\s+/);
  if (f.length !== 5) return null;
  const [mi, ho, dm, mo, dw] = [cronField(f[0], 0, 59), cronField(f[1], 0, 23), cronField(f[2], 1, 31), cronField(f[3], 1, 12), cronField(f[4], 0, 7)];
  if (!mi || !ho || !dm || !mo || !dw) return null;
  // like Vixie cron and cronie: if both day fields are restricted (neither starts with *),
  // a day matches when EITHER matches; otherwise both must match
  const domStar = f[2].startsWith('*'), dowStar = f[4].startsWith('*');
  const dayOk = (d: Date) => {
    const a = dm.has(d.getDate()), b = dw.has(d.getDay());
    return domStar || dowStar ? a && b : a || b;
  };
  const out: Date[] = [];
  const t = new Date(from.getTime());
  t.setSeconds(0, 0);
  t.setMinutes(t.getMinutes() + 1);
  for (let guard = 0; guard < 600000 && out.length < n; guard++) {
    if (!mo.has(t.getMonth() + 1) || !dayOk(t)) { t.setDate(t.getDate() + 1); t.setHours(0, 0, 0, 0); continue; }
    if (!ho.has(t.getHours())) { t.setHours(t.getHours() + 1, 0, 0, 0); continue; }
    if (mi.has(t.getMinutes())) out.push(new Date(t.getTime()));
    t.setMinutes(t.getMinutes() + 1);
  }
  return out;
}

/* ---------- systemd OnCalendar: parse, next runs, convert from and to cron ---------- */
const SD_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SD_SHORT: Record<string, string> = { minutely: '*-*-* *:*:00', hourly: '*-*-* *:00:00', daily: '*-*-* 00:00:00', weekly: 'Mon *-*-* 00:00:00', monthly: '*-*-01 00:00:00', yearly: '*-01-01 00:00:00', annually: '*-01-01 00:00:00', quarterly: '*-01,04,07,10-01 00:00:00', semiannually: '*-01,07-01 00:00:00' };
type SdCal = { dow: Set<number> | null; year: Set<number> | null; mon: Set<number>; day: Set<number>; hour: Set<number>; min: Set<number>; sec: Set<number>; norm: string; tz: string };
function sdField(src: string, lo: number, hi: number, wide = false): Set<number> | null {
  if (src === '*') return new Set(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i));
  const out = new Set<number>();
  for (const part of src.split(',')) {
    const m = part.match(/^(\*|\d+)(?:\.\.(\d+))?(?:\/(\d+))?$/);
    if (!m) return null;
    const a = m[1] === '*' ? lo : Number(m[1]);
    const b = m[2] !== undefined ? Number(m[2]) : m[3] ? hi : a;
    const step = m[3] ? Number(m[3]) : 1;
    if ((!wide && (a < lo || b > hi)) || a > b || step < 1) return null;
    for (let i = a; i <= Math.min(b, hi); i += step) out.add(i);
  }
  return out;
}
const pad2 = (s: string) => s.replace(/(^|[,.])(\d)(?=$|[,./])/g, '$10$2'); // 5 -> 05, but a /6 step stays as written
export function sdParse(raw: string): SdCal | string {
  let t = raw.trim().replace(/\s+/g, ' ');
  if (!t) return 'Empty.';
  const low = t.toLowerCase();
  if (SD_SHORT[low]) t = SD_SHORT[low];
  const tok = t.split(' ');
  let dowTok = '', dateTok = '*-*-*', timeTok = '00:00:00', tz = '';
  let i = 0;
  if (tok[i] && /^[A-Za-z]/.test(tok[i]) && !/\//.test(tok[i]) && /^(mon|tue|wed|thu|fri|sat|sun)/i.test(tok[i])) dowTok = tok[i++];
  if (tok[i] && tok[i].includes('-')) dateTok = tok[i++];
  if (tok[i] && tok[i].includes(':')) timeTok = tok[i++];
  if (tok[i] && (/^UTC$/i.test(tok[i]) || /^[A-Z][A-Za-z_]+\/[A-Za-z_]+$/.test(tok[i]))) tz = tok[i++];
  if (i < tok.length) return `Did not understand "${tok.slice(i).join(' ')}". The form is [weekday] [year-month-day] [hour:minute[:second]] [time zone].`;
  let dow: Set<number> | null = null;
  if (dowTok) {
    dow = new Set();
    for (const part of dowTok.split(',')) {
      const m = part.match(/^([A-Za-z]{3})[a-z]*(?:\.\.([A-Za-z]{3})[a-z]*)?$/);
      if (!m) return `Did not understand the weekday "${part}". Use Mon, Mon..Fri or Sat,Sun.`;
      const a = SD_DOW.findIndex((d) => d.toLowerCase() === m[1].toLowerCase()), b = m[2] ? SD_DOW.findIndex((d) => d.toLowerCase() === m[2].toLowerCase()) : a;
      if (a < 0 || b < 0) return `Unknown weekday in "${part}".`;
      for (let d = a; ; d = (d + 1) % 7) { dow.add(d); if (d === b) break; }
    }
  }
  const dp = dateTok.split('-');
  if (dp.length === 2) dp.unshift('*');
  if (dp.length !== 3) return `The date part "${dateTok}" should look like *-*-*, *-*-01 or 2027-01-15.`;
  const tp = timeTok.split(':');
  if (tp.length === 2) tp.push('00');
  if (tp.length !== 3) return `The time part "${timeTok}" should look like 02:30 or 02:30:00.`;
  const year = dp[0] === '*' ? null : sdField(dp[0], 1970, 2199);
  const mon = sdField(dp[1], 1, 12), day = sdField(dp[2], 1, 31), hour = sdField(tp[0], 0, 23), min = sdField(tp[1], 0, 59), sec = sdField(tp[2], 0, 59);
  if ((dp[0] !== '*' && !year) || !mon || !day || !hour || !min || !sec) return 'One of the values is out of range or not in the form 5, 1..5, 1,3 or 0/15.';
  const dowNorm = dowTok ? dowTok.replace(/([A-Za-z]{3})[a-z]*/g, (_, d: string) => d[0].toUpperCase() + d.slice(1, 3).toLowerCase()) + ' ' : '';
  const norm = `${dowNorm}${dp[0]}-${pad2(dp[1])}-${pad2(dp[2])} ${pad2(tp[0])}:${pad2(tp[1])}:${pad2(tp[2])}${tz ? ' ' + tz : ''}`;
  return { dow, year, mon, day, hour, min, sec, norm, tz };
}
export function sdNext(c: SdCal, from: Date, n: number): Date[] {
  const out: Date[] = [];
  const t = new Date(from.getTime()); t.setSeconds(0, 0); t.setMinutes(t.getMinutes() + 1);
  const firstSec = Math.min(...c.sec);
  for (let guard = 0; guard < 2000000 && out.length < n; guard++) {
    if ((c.year && !c.year.has(t.getFullYear())) || !c.mon.has(t.getMonth() + 1) || !c.day.has(t.getDate()) || (c.dow && !c.dow.has(t.getDay()))) {
      if (c.year && t.getFullYear() > Math.max(...c.year)) break;
      t.setDate(t.getDate() + 1); t.setHours(0, 0, 0, 0); continue;
    }
    if (!c.hour.has(t.getHours())) { t.setHours(t.getHours() + 1, 0, 0, 0); continue; }
    if (c.min.has(t.getMinutes())) { const d = new Date(t.getTime()); d.setSeconds(firstSec); out.push(d); }
    t.setMinutes(t.getMinutes() + 1);
  }
  return out;
}
/** cron field to an OnCalendar component: 1-5 -> 1..5, *\/15 -> 0/15 (a range with a step is listed out). */
function cronToSdField(f: string, lo: number, hi: number, names?: string[]): string {
  if (f === '*') return '*';
  const set = cronField(f, lo, hi);
  if (!set) return '?';
  const m = f.match(/^\*\/(\d+)$/);
  if (m && !names) return `${String(lo).padStart(2, '0')}/${m[1]}`;
  const v = [...set].sort((a, b) => a - b);
  // compress into ranges
  const parts: string[] = [];
  for (let i = 0; i < v.length; ) {
    let j = i; while (j + 1 < v.length && v[j + 1] === v[j] + 1) j++;
    const a = names ? names[v[i]] : String(v[i]).padStart(2, '0'), b = names ? names[v[j]] : String(v[j]).padStart(2, '0');
    parts.push(j - i >= 2 ? `${a}..${b}` : j > i ? `${a},${b}` : a);
    i = j + 1;
  }
  return parts.join(',');
}
export function cronToOnCalendar(raw: string): { lines: string[]; notes: string[] } | null {
  const r = raw.trim();
  if (r === '@reboot') return { lines: [], notes: ['@reboot has no OnCalendar= form: a timer uses OnBootSec=1min (time after boot) instead.'] };
  const f = (MACROS[r] || r).split(/\s+/);
  if (f.length !== 5 || !cronNext(r, new Date(), 1)) return null;
  const [mi, ho, dm, mo, dw] = f;
  const time = `${cronToSdField(ho, 0, 23)}:${cronToSdField(mi, 0, 59)}:00`;
  const date = (d: string) => `*-${cronToSdField(mo, 1, 12)}-${cronToSdField(d, 1, 31)}`;
  const wd = dw === '*' ? '' : cronToSdField(dw, 0, 7, SD_DOW) + ' ';
  const notes: string[] = [];
  let lines: string[];
  if (!dm.startsWith('*') && !dw.startsWith('*')) {
    lines = [`${date(dm)} ${time}`, `${wd}${date('*')} ${time}`];
    notes.push('Both day fields are set. cron runs when either matches; inside one OnCalendar= line both must match, so the timer needs two OnCalendar= lines.');
  } else lines = [`${dw.startsWith('*') ? '' : wd}${date(dm)} ${time}`];
  if (r === '@weekly') notes.push('Careful: cron\'s @weekly is Sunday at midnight, but systemd\'s "weekly" means Monday at midnight. The line above keeps Sunday.');
  if (MACROS[r] && r !== '@weekly') notes.push(`systemd also has a short form: OnCalendar=${r.slice(1) === 'midnight' ? 'daily' : r.slice(1) === 'annually' ? 'yearly' : r.slice(1)}.`);
  return { lines, notes };
}
export function onCalendarToCron(c: SdCal): string | null {
  if (c.year || c.sec.size !== 1 || !c.sec.has(0)) return null;
  const f = (set: Set<number>, lo: number, hi: number) => {
    if (set.size === hi - lo + 1) return '*';
    const v = [...set].sort((a, b) => a - b);
    const parts: string[] = [];
    for (let i = 0; i < v.length; ) { let j = i; while (j + 1 < v.length && v[j + 1] === v[j] + 1) j++; parts.push(j - i >= 2 ? `${v[i]}-${v[j]}` : j > i ? `${v[i]},${v[j]}` : String(v[i])); i = j + 1; }
    return parts.join(',');
  };
  if (c.dow && c.day.size !== 31) return null; // cron would OR the two day fields
  return [f(c.min, 0, 59), f(c.hour, 0, 23), f(c.day, 1, 31), f(c.mon, 1, 12), c.dow ? f(c.dow, 0, 6) : '*'].join(' ');
}

function cronExplorer(el: HTMLElement) {
  let mode: 'cron' | 'sd' = 'cron';
  const CRON_EX = ['*/15 * * * *', '0 3 * * 0', '30 2 * * 1-5', '0 0 1 * *', '0 9,17 * * *', '@weekly', '0 4 1 * 1'];
  const SD_EX = ['Mon..Fri 02:30', '*-*-01 00:00:00', 'Sat,Sun 10:00', '*:0/15', 'weekly', '*-*-* 03:00:00 Europe/Berlin', '2027-01-15 09:00'];
  el.innerHTML = `
    <div class="ex-head">cron and timer explorer <span class="muted">type a crontab schedule or an OnCalendar= value</span></div>
    <div class="ex-seg ex-cron-mode" role="group" aria-label="Format"><button type="button" data-m="cron">crontab</button><button type="button" data-m="sd">systemd OnCalendar=</button></div>
    <div class="ex-row"><label class="ex-field">schedule <input type="text" class="ex-cron" value="30 2 * * 1-5" spellcheck="false" aria-label="schedule"></label></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Examples"></div>
    <table class="ex-grid ex-cronf"><thead></thead><tbody><tr></tr></tbody></table>
    <p class="ex-say"></p><div class="ex-cap">Next runs (your time zone)</div><pre class="ex-out"></pre>
    <div class="ex-cap ex-cron-other-h"></div><pre class="ex-out ex-cron-other"></pre><ul class="ex-explain ex-cron-notes"></ul>`;
  const input = el.querySelector<HTMLInputElement>('.ex-cron')!;
  const presets = el.querySelector<HTMLElement>('.ex-presets')!;
  const list = (set: Set<number>, names?: string[]) => { const a = [...set].sort((x, y) => x - y); return a.map((v) => (names ? names[v] : String(v))).join(', '); };
  const fmt = (d: Date, sec = false) => d.toLocaleString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', ...(sec ? { second: '2-digit' } : {}), hour12: false });
  function say(f: string[]) {
    const [mi, ho, dm, mo, dw] = f;
    const mS = cronField(mi, 0, 59)!, hS = cronField(ho, 0, 23)!;
    let time = '';
    if (mi === '*' && ho === '*') time = 'every minute';
    else if (mi.startsWith('*/') && ho === '*') time = `every ${mi.slice(2)} minutes`;
    else if (ho === '*') time = `at minute ${list(mS)} of every hour`;
    else if (mS.size === 1 && hS.size <= 4 && !ho.includes('/') ) time = 'at ' + [...hS].sort((a, b) => a - b).map((h) => `${String(h).padStart(2, '0')}:${String([...mS][0]).padStart(2, '0')}`).join(' and ');
    else time = `at minute ${list(mS)} past hour ${list(hS)}`;
    const parts = [time];
    if (dm !== '*') parts.push(`on day ${list(cronField(dm, 1, 31)!)} of the month`);
    if (dw !== '*') parts.push(`${!dm.startsWith('*') && !dw.startsWith('*') ? 'or ' : ''}on ${list(cronField(dw, 0, 7)!, DOW)}`);
    if (mo !== '*') parts.push(`in ${list(cronField(mo, 1, 12)!, ['', ...MON])}`);
    return parts.join(', ') + '.';
  }
  const timerUnit = (lines: string[]) => `# /etc/systemd/system/backup.timer  (backup.service does the work)\n[Unit]\nDescription=Run backup.service on a schedule\n\n[Timer]\n${lines.map((l) => `OnCalendar=${l}`).join('\n')}\nPersistent=true\nRandomizedDelaySec=5min\n\n[Install]\nWantedBy=timers.target\n\n# check it, then turn it on\nsystemd-analyze calendar '${lines[0]}'\nsystemctl enable --now backup.timer\nsystemctl list-timers backup.timer`;
  const TIMER_NOTES = ['<code>Persistent=true</code>: if the machine was off at the scheduled time, the job runs once at the next boot. cron simply skips it (anacron exists for that).', '<code>RandomizedDelaySec=</code> spreads many machines over a few minutes so they do not all hit the backup server at once. Leave it out when the exact minute matters.', 'Output and exit codes land in the journal: <code>journalctl -u backup.service</code>, not in a mail to root.'];
  function renderPresets() {
    el.querySelectorAll<HTMLButtonElement>('.ex-cron-mode button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    presets.innerHTML = (mode === 'cron' ? CRON_EX : SD_EX).map((p) => `<button type="button" data-c="${esc(p)}">${esc(p)}</button>`).join('');
    presets.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.c!; render(); }));
    el.querySelector('.ex-cronf thead')!.innerHTML = mode === 'cron' ? '<tr><th>minute</th><th>hour</th><th>day of month</th><th>month</th><th>day of week</th></tr>' : '<tr><th>weekday</th><th>year</th><th>month</th><th>day</th><th>hour</th><th>minute</th><th>second</th></tr>';
  }
  function render() {
    const raw = input.value.trim();
    presets.querySelectorAll<HTMLElement>('[data-c]').forEach((b) => b.classList.toggle('on', b.dataset.c === raw));
    const other = el.querySelector<HTMLElement>('.ex-cron-other')!, otherH = el.querySelector<HTMLElement>('.ex-cron-other-h')!, notes = el.querySelector<HTMLElement>('.ex-cron-notes')!;
    const fail = (msg: string) => { input.classList.add('bad'); el.querySelector('.ex-say')!.textContent = msg; el.querySelector('.ex-out')!.textContent = ''; other.textContent = ''; otherH.textContent = ''; notes.innerHTML = ''; el.querySelector('.ex-cronf tbody tr')!.innerHTML = ''; };
    if (mode === 'cron') {
      if (raw === '@reboot') {
        input.classList.remove('bad');
        el.querySelector('.ex-cronf tbody tr')!.innerHTML = '<td colspan="5"><code>@reboot</code></td>';
        el.querySelector('.ex-say')!.innerHTML = '<b>Runs once, when the cron daemon starts after a boot.</b>';
        el.querySelector('.ex-out')!.textContent = '(at the next boot)';
        otherH.textContent = 'As a systemd timer';
        other.textContent = '[Timer]\nOnBootSec=1min\n\n[Install]\nWantedBy=timers.target';
        notes.innerHTML = '<li>A timer can also wait for the network or another service first, through the service\'s <code>After=</code> and <code>Wants=</code>.</li>';
        return;
      }
      const expr = MACROS[raw] || raw;
      const f = expr.split(/\s+/);
      const next = cronNext(raw, new Date(), 5);
      if (!next) return fail('Not a valid schedule: five fields, minute hour day-of-month month day-of-week.');
      input.classList.remove('bad');
      el.querySelector('.ex-cronf tbody tr')!.innerHTML = f.map((x) => `<td><code>${esc(x)}</code></td>`).join('');
      el.querySelector('.ex-say')!.innerHTML = `<b>Runs ${esc(say(f))}</b>${!f[2].startsWith('*') && !f[4].startsWith('*') ? ' <span class="ex-warn">Both day fields are set, so cron runs when <i>either</i> matches, not both.</span>' : ''}`;
      el.querySelector('.ex-out')!.textContent = next.map((d) => fmt(d)).join('\n');
      const conv = cronToOnCalendar(raw)!;
      otherH.textContent = 'The same schedule as a systemd timer';
      other.textContent = timerUnit(conv.lines);
      notes.innerHTML = [...conv.notes.map((n) => esc(n)), ...TIMER_NOTES].map((n) => `<li>${n}</li>`).join('');
    } else {
      const c = sdParse(raw);
      if (typeof c === 'string') return fail(c);
      input.classList.remove('bad');
      const shown = (set: Set<number> | null, lo: number, hi: number, names?: string[]) => (!set || set.size === hi - lo + 1 ? '*' : list(set, names));
      const n = c.norm.split(' ');
      el.querySelector('.ex-cronf tbody tr')!.innerHTML = [shown(c.dow, 0, 6, SD_DOW), c.year ? list(c.year) : '*', shown(c.mon, 1, 12), shown(c.day, 1, 31), shown(c.hour, 0, 23), shown(c.min, 0, 59), shown(c.sec, 0, 59)].map((x) => `<td><code>${esc(x)}</code></td>`).join('');
      void n;
      const next = sdNext(c, new Date(), 5);
      el.querySelector('.ex-say')!.innerHTML = `<b>Normalized form: <code>${esc(c.norm)}</code></b> <span class="muted">(what <code>systemd-analyze calendar</code> prints)</span>${c.dow && c.day.size !== 31 ? ` <span class="ex-warn">Weekday and day are both set: in OnCalendar= both must match (in cron, either).${c.dow.size === 1 && c.day.size === 7 && Math.min(...c.day) % 7 === 1 ? ` Here that means: the ${['first', 'second', 'third', 'fourth', 'fifth'][Math.floor(Math.min(...c.day) / 7)]} ${DOW[[...c.dow][0]]} of the month.` : ''}</span>` : ''}${c.tz ? ` <span class="muted">Times are in ${esc(c.tz)}; the list below uses your time zone's clock for simplicity.</span>` : ''}`;
      el.querySelector('.ex-out')!.textContent = next.length ? next.map((d) => fmt(d, c.sec.size !== 1 || !c.sec.has(0))).join('\n') : '(never again: the year is in the past)';
      const cron = onCalendarToCron(c);
      otherH.textContent = 'As a crontab line';
      other.textContent = cron ? `${cron}  /usr/local/bin/backup.sh` : (c.year ? 'No crontab equivalent: cron has no year field. For a one-off job use at, for example: echo /usr/local/bin/backup.sh | at 09:00 2027-01-15' : c.dow && c.day.size !== 31 ? 'No single crontab line: with both day fields set, cron runs when either matches, not both.' : 'No crontab equivalent: cron works in whole minutes, so it cannot start at a given second.');
      notes.innerHTML = [`Check any value the same way on a real system: <code>systemd-analyze calendar '${esc(raw)}' --iterations=5</code>.`, ...TIMER_NOTES].map((x) => `<li>${x}</li>`).join('');
    }
  }
  el.querySelectorAll<HTMLButtonElement>('.ex-cron-mode button').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.m as 'cron' | 'sd'; input.value = mode === 'cron' ? '30 2 * * 1-5' : 'Mon..Fri 02:30'; renderPresets(); render(); }));
  input.addEventListener('input', render);
  renderPresets();
  render();
}


/* ---------- IPv6: address type and prefix info (parsing lives in ip6.ts) ---------- */
export function ip6Type(n: bigint): [string, string] {
  const in6 = (net: string, p: number) => (n & ip6Mask(p)) === (ip6Parse(net)! & ip6Mask(p));
  if (n === 0n) return ['unspecified', 'the "no address yet" value, like 0.0.0.0'];
  if (n === 1n) return ['loopback', 'this host itself, like 127.0.0.1'];
  if (in6('::ffff:0:0', 96)) return ['IPv4-mapped', 'an IPv4 address written as IPv6; Windows logs show ::ffff:10.20.6.31 for plain IPv4 clients'];
  if (in6('2001:db8::', 32)) return ['documentation', 'reserved for examples and books, never routed'];
  if (in6('fe80::', 10)) return ['link-local', 'every interface has one; valid only on its own link, so routes and pings need the interface, as in fe80::1%eth0'];
  if (in6('fc00::', 7)) return ['unique local (ULA)', 'private addressing like 10.0.0.0/8, not routed on the internet; use fd00::/8 with a random 40-bit global ID'];
  if (in6('ff00::', 8)) return ['multicast', 'one-to-many; IPv6 has no broadcast, ff02::1 reaches all nodes on the link'];
  if (in6('2000::', 3)) return ['global unicast', 'a public, routable address'];
  return ['reserved', 'not assigned for normal use'];
}
export function cidr6Info(v: string) {
  const m = v.trim().match(/^([0-9a-fA-F:.]+)(?:%\S+)?\/(\d{1,3})$/);
  if (!m) return null;
  const ip = ip6Parse(m[1]); const p = Number(m[2]);
  if (ip === null || p > 128) return null;
  const mask = ip6Mask(p); const net = ip & mask; const last = net | (~mask & M128);
  const iid = ip & ((1n << 64n) - 1n);
  const ig = ip6Groups(iid << 64n).slice(0, 4);
  const eui = (ig[1] & 0xff) === 0xff && (ig[2] >> 8) === 0xfe;
  const mac = eui ? [ig[0] >> 8 ^ 0x02, ig[0] & 0xff, ig[1] >> 8, ig[2] & 0xff, ig[3] >> 8, ig[3] & 0xff].map((x) => x.toString(16).padStart(2, '0')).join(':') : '';
  return { ip, p, net, last, type: ip6Type(ip), mac };
}

/* ---------- CIDR: network, broadcast, usable range ---------- */
export function cidrInfo(v: string) {
  const m = v.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
  if (!m) return null;
  const oct = m.slice(1, 5).map(Number);
  const p = Number(m[5]);
  if (oct.some((o) => o > 255) || p > 32) return null;
  const ip = ((oct[0] << 24) >>> 0) + (oct[1] << 16) + (oct[2] << 8) + oct[3];
  const mask = p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0;
  const net = (ip & mask) >>> 0, bc = (net | (~mask >>> 0)) >>> 0;
  const s = (n: number) => [24, 16, 8, 0].map((sh) => (n >>> sh) & 255).join('.');
  const bin = (n: number) => [24, 16, 8, 0].map((sh) => ((n >>> sh) & 255).toString(2).padStart(8, '0')).join('.');
  const total = 2 ** (32 - p);
  const hosts = p >= 31 ? total : total - 2;
  return { ip: s(ip), p, mask: s(mask), net: s(net), bc: s(bc), first: s(p >= 31 ? net : net + 1), last: s(p >= 31 ? bc : bc - 1), hosts, bip: bin(ip), bmask: bin(mask) };
}
function cidrExplorer(el: HTMLElement) {
  const EX = ['192.168.10.37/26', '10.0.0.1/31', '2001:db8:acad:10::37/64', '2001:db8:acad::/48', 'fd3a:91c2:7e04:20::1/64', 'fe80::a00:27ff:fe4e:66a1/64'];
  el.innerHTML = `
    <div class="ex-head">Subnet explorer <span class="muted">type an IPv4 or IPv6 address with a prefix</span></div>
    <div class="ex-row"><label class="ex-field">address <input type="text" class="ex-cidr" value="192.168.10.37/26" spellcheck="false" aria-label="IPv4 or IPv6 address with prefix"></label>
    <label class="ex-field">prefix <input type="range" min="8" max="32" class="ex-pfx" aria-label="Prefix length"></label></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Examples">${EX.map((x) => `<button type="button" data-x="${x}">${x}</button>`).join('')}</div>
    <pre class="ex-out"></pre><ul class="ex-explain"></ul>`;
  const input = el.querySelector<HTMLInputElement>('.ex-cidr')!;
  const range = el.querySelector<HTMLInputElement>('.ex-pfx')!;
  const pow2 = (e: number) => (e <= 40 ? (2 ** e).toLocaleString('en') : `2^${e}`);
  function render() {
    el.querySelectorAll<HTMLElement>('[data-x]').forEach((b) => b.classList.toggle('on', b.dataset.x === input.value.trim()));
    if (input.value.includes(':')) return render6();
    const r = cidrInfo(input.value);
    input.classList.toggle('bad', !r);
    if (!r) return;
    range.min = '8'; range.max = '32'; range.value = String(r.p);
    const cut = r.p + Math.floor(r.p / 8);
    const split = (b: string) => `${b.slice(0, cut)}|${b.slice(cut)}`;
    el.querySelector('.ex-out')!.textContent =
      `address    ${r.ip.padEnd(16)} ${split(r.bip)}\nmask       ${r.mask.padEnd(16)} ${split(r.bmask)}\n` +
      `network    ${r.net}/${r.p}\nbroadcast  ${r.p >= 31 ? '(none)' : r.bc}\nhosts      ${r.first} - ${r.last}  (${r.hosts.toLocaleString()} usable)`;
    el.querySelector('.ex-explain')!.innerHTML = [
      `<li>The first <b>${r.p}</b> bits (left of <code>|</code>) are the network; the other ${32 - r.p} bits number the hosts.</li>`,
      r.p < 31 ? '<li>The all-zeros host part is the network address and the all-ones host part is the broadcast: neither can be given to a machine.</li>' : `<li>/${r.p} is a special case: ${r.p === 31 ? 'two addresses for a point-to-point link, no broadcast' : 'a single host route'}.</li>`,
      `<li>Two machines talk directly only if they are in the same network; otherwise traffic goes to the default gateway.</li>`,
    ].join('');
  }
  function render6() {
    const r = cidr6Info(input.value);
    input.classList.toggle('bad', !r);
    if (!r) { el.querySelector('.ex-out')!.textContent = 'Type an IPv6 address with a prefix, for example 2001:db8:acad:10::37/64.'; el.querySelector('.ex-explain')!.innerHTML = ''; return; }
    range.min = '16'; range.max = '128'; range.value = String(r.p);
    // hex digits of the prefix, with a | after the last full or partial nibble of the network part
    const full = ip6Full(r.ip); let cutAt = 0, nib = 0;
    for (let i = 0; i < full.length && nib < Math.ceil(r.p / 4); i++) { if (full[i] !== ':') nib++; cutAt = i + 1; }
    const marked = full.slice(0, cutAt) + '|' + full.slice(cutAt);
    const sub64 = r.p <= 64 ? `\n/64 LANs   ${pow2(64 - r.p)}` : '';
    el.querySelector('.ex-out')!.textContent =
      `address    ${ip6Str(r.ip)}\nexpanded   ${marked}\n` +
      `prefix     ${ip6Str(r.net)}/${r.p}\nrange      ${ip6Str(r.net)} - ${ip6Str(r.last)}\naddresses  ${pow2(128 - r.p)}${sub64}\ntype       ${r.type[0]}`;
    const lis = [
      `<li>The first <b>${r.p}</b> bits are the prefix (left of <code>|</code>; each hex digit is 4 bits${r.p % 4 ? `, so /${r.p} ends inside a digit` : ''}). IPv6 has <b>no broadcast</b> and no "usable host" count: every address in the range can be used.</li>`,
      `<li>${esc(r.type[0][0].toUpperCase() + r.type[0].slice(1))}: ${esc(r.type[1])}.</li>`,
      r.p < 64 ? `<li>A /${r.p} is what a site or ISP customer gets. It splits into ${pow2(64 - r.p)} /64 networks: ${[0, 1, 2].map((i) => `<code>${ip6Str(r.net | (BigInt(i) << 64n))}/64</code>`).join(', ')}, ...${r.p <= 56 ? ' Plan on nibble boundaries (/48, /52, /56, /60) so prefixes stay readable.' : ''}</li>`
        : r.p === 64 ? '<li>/64 is the standard size for every LAN: SLAAC, where hosts pick their own address from the router\'s prefix, only works with a /64.</li>'
        : r.p === 127 ? '<li>/127 is used for point-to-point links between routers (RFC 6164), like /31 in IPv4.</li>'
        : r.p === 128 ? '<li>/128 is a single address: a loopback or a host route.</li>'
        : `<li>Prefixes longer than /64 break SLAAC; use them only for point-to-point links (/127) or with static or DHCPv6 addressing.</li>`,
      r.mac ? `<li>The interface ID contains <code>ff:fe</code> in the middle: it was built from the MAC address <code>${r.mac}</code> (EUI-64, with one bit flipped). That makes a device trackable, so clients now use random or stable-private interface IDs instead.</li>` : '',
      `<li>Write it the short way: leading zeros dropped, the longest run of zero groups replaced by <code>::</code> once (RFC 5952). <code>ip -6 addr</code> and <code>ip -6 route</code> show IPv6.</li>`,
    ];
    el.querySelector('.ex-explain')!.innerHTML = lis.join('');
  }
  input.addEventListener('input', render);
  range.addEventListener('input', () => { input.value = input.value.replace(/\/\d*$/, '') + '/' + range.value; render(); });
  el.querySelectorAll<HTMLButtonElement>('[data-x]').forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.x!; render(); }));
  render();
}

/* ---------- find: which files match ---------- */
type FEntry = { path: string; type: 'f' | 'd' | 'l'; size: number; age: number; mode: string; user: string };
const FTREE: FEntry[] = [
  { path: '.', type: 'd', size: 4096, age: 0, mode: '755', user: 'alice' },
  { path: './app.log', type: 'f', size: 2400000, age: 0, mode: '644', user: 'alice' },
  { path: './app.log.1', type: 'f', size: 5200000, age: 3, mode: '644', user: 'alice' },
  { path: './app.log.2.gz', type: 'f', size: 380000, age: 9, mode: '644', user: 'alice' },
  { path: './backup.sh', type: 'f', size: 1200, age: 40, mode: '755', user: 'root' },
  { path: './config', type: 'd', size: 4096, age: 12, mode: '755', user: 'alice' },
  { path: './config/app.conf', type: 'f', size: 900, age: 12, mode: '600', user: 'alice' },
  { path: './config/old.conf', type: 'f', size: 850, age: 200, mode: '666', user: 'alice' },
  { path: './current', type: 'l', size: 11, age: 1, mode: '777', user: 'alice' },
  { path: './tmp', type: 'd', size: 4096, age: 2, mode: '777', user: 'alice' },
  { path: './tmp/cache.bin', type: 'f', size: 120000000, age: 2, mode: '644', user: 'bob' },
  { path: './tmp/empty.txt', type: 'f', size: 0, age: 6, mode: '644', user: 'bob' },
];
function globRe(g: string, i: boolean) {
  return new RegExp('^' + g.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\[!/g, '[^') + '$', i ? 'i' : '');
}
export function findMatch(e: FEntry, o: Record<string, string>) {
  const base = e.path.split('/').pop()!;
  if (o.type && e.type !== o.type) return false;
  if (o.name && !globRe(o.name, false).test(base)) return false;
  if (o.size) {
    const m = o.size.match(/^([+-]?)(\d+)([ckMG]?)$/);
    if (!m) return false;
    const unit = { c: 1, k: 1024, M: 1024 ** 2, G: 1024 ** 3, '': 512 }[m[3] as 'c'];
    const n = Number(m[2]);
    const units = Math.ceil(e.size / unit); // find rounds sizes up to whole units
    if (m[1] === '+' ? !(units > n) : m[1] === '-' ? !(units < n) : units !== n) return false;
  }
  if (o.mtime) {
    const m = o.mtime.match(/^([+-]?)(\d+)$/);
    if (!m) return false;
    const n = Number(m[2]);
    if (m[1] === '+' ? !(e.age > n) : m[1] === '-' ? !(e.age < n) : e.age !== n) return false;
  }
  if (o.perm) {
    const m = o.perm.match(/^([-/]?)([0-7]{3})$/);
    if (!m) return false;
    const want = parseInt(m[2], 8), have = parseInt(e.mode, 8);
    if (m[1] === '-' ? (have & want) !== want : m[1] === '/' ? !(have & want) : have !== want) return false;
  }
  if (o.user && e.user !== o.user) return false;
  return true;
}
function findExplorer(el: HTMLElement) {
  const F: [string, string, string][] = [['type', '-type', 'f'], ['name', '-name', ''], ['size', '-size', ''], ['mtime', '-mtime', ''], ['perm', '-perm', ''], ['user', '-user', '']];
  el.innerHTML = `
    <div class="ex-head">find explorer <span class="muted">fill in tests; files that match light up</span></div>
    <div class="ex-opts">${F.map(([k, l, d]) => `<label class="ex-field">${l} <input type="text" data-k="${k}" value="${d}" spellcheck="false" placeholder="${{ type: 'f d l', name: '*.log', size: '+1M', mtime: '-7', perm: '-002', user: 'bob' }[k]}"></label>`).join('')}</div>
    <div class="ex-cap ex-cmd"></div>
    <div class="ex-find-wrap"><table class="ex-grid ex-find"><thead><tr><th>path</th><th>type</th><th>size</th><th>age (days)</th><th>mode</th><th>owner</th></tr></thead><tbody></tbody></table></div>
    <p class="ex-note muted">Sizes round <b>up</b> to whole units, so <code>-size -1M</code> only matches empty files. <code>-mtime -7</code> means "changed less than 7 full days ago". <code>-perm -002</code>: all these bits set; <code>/022</code>: any of them.</p>`;
  const o: Record<string, string> = Object.fromEntries(F.map(([k, , d]) => [k, d]));
  const hsize = (n: number) => (n >= 1024 ** 2 ? (n / 1024 ** 2).toFixed(1) + 'M' : n >= 1024 ? (n / 1024).toFixed(1) + 'K' : n + 'B');
  function render() {
    el.querySelector('.ex-cmd')!.textContent = '$ find .' + F.filter(([k]) => o[k]).map(([k, l]) => ` ${l} ${k === 'name' ? `'${o[k]}'` : o[k]}`).join('');
    el.querySelector('.ex-find tbody')!.innerHTML = FTREE.map((e) => `<tr class="${findMatch(e, o) ? 'hit' : ''}"><td><code>${e.path}</code></td><td>${e.type}</td><td>${hsize(e.size)}</td><td>${e.age}</td><td>${e.mode}</td><td>${e.user}</td></tr>`).join('');
  }
  el.querySelectorAll<HTMLInputElement>('input[data-k]').forEach((i) => i.addEventListener('input', () => { o[i.dataset.k!] = i.value.trim(); render(); }));
  render();
}

/* ---------- wire up ---------- */
import { SHELL_WIDGETS } from './ex-ui-shell.ts';
import { ip6Parse, ip6Full, ip6Str, ip6Mask, ip6Groups, M128 } from './ip6.ts';
export { ip6Parse, ip6Str };
import { SYS_WIDGETS } from './ex-ui-sys.ts';
import { OPS_WIDGETS } from './ex-ui-ops.ts';
import { SEC_WIDGETS } from './ex-ui-sec.ts';
import { SEC2_WIDGETS } from './ex-ui-sec2.ts';
import { NET_WIDGETS } from './ex-ui-net.ts';
const MORE: Record<string, (el: HTMLElement, args: string[], data: string) => void> = { ...SHELL_WIDGETS, ...SYS_WIDGETS, ...OPS_WIDGETS, ...SEC_WIDGETS, ...SEC2_WIDGETS, ...NET_WIDGETS };
for (const el of document.querySelectorAll<HTMLElement>('.explore[data-explore]')) {
  const [name, ...args] = (el.dataset.explore || '').split(/\s+/);
  const data = el.querySelector('.explore-data')?.textContent || '';
  try {
    if (name === 'chmod') chmodExplorer(el);
    else if (name === 'umask') umaskExplorer(el);
    else if (name === 'cron') cronExplorer(el);
    else if (name === 'cidr') cidrExplorer(el);
    else if (name === 'find') findExplorer(el);
    else if (name === 'text') textExplorer(el, data, (args.length ? args : ['sort', 'cut', 'uniq', 'grep']).filter((t) => TOOLS[t]));
    else if (MORE[name]) MORE[name](el, args, data);
    else el.innerHTML = '';
  } catch {
    el.innerHTML = '<p class="muted">This interactive example could not start.</p>';
  }
}
