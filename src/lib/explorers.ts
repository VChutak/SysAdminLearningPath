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

/* ---------- wire up ---------- */
for (const el of document.querySelectorAll<HTMLElement>('.explore[data-explore]')) {
  const [name, ...args] = (el.dataset.explore || '').split(/\s+/);
  const data = el.querySelector('.explore-data')?.textContent || '';
  try {
    if (name === 'chmod') chmodExplorer(el);
    else if (name === 'text') textExplorer(el, data, (args.length ? args : ['sort', 'cut', 'uniq', 'grep']).filter((t) => TOOLS[t]));
    else el.innerHTML = '';
  } catch {
    el.innerHTML = '<p class="muted">This interactive example could not start.</p>';
  }
}
