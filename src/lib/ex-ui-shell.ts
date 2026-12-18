// Interactive widgets for shell skills: regex tester, sed/awk playground,
// expansion stepper, redirection visualizer.
import { grepRun, type Flavor } from './ex-regex.ts';
import { runSed } from './ex-sed.ts';
import { runAwk } from './ex-awk.ts';
import { expandLine, redirect, describe, fdName, type Ch } from './ex-shell.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const q1 = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

const LOG = `Dec 18 09:14:02 web01 sshd[812]: Failed password for root from 203.0.113.9 port 51022 ssh2
Dec 18 09:14:07 web01 sshd[812]: Failed password for invalid user admin from 203.0.113.9 port 51040 ssh2
Dec 18 09:15:30 web01 sshd[901]: Accepted publickey for alice from 192.168.1.20 port 50211 ssh2
Dec 18 09:20:11 web01 kernel: EXT4-fs (sdb1): mounted filesystem
Dec 18 09:21:45 web01 nginx[455]: 404 GET /admin.php 0.002s
Dec 18 09:22:03 web01 nginx[455]: 500 POST /api/orders 1.284s
error: disk /dev/sdb1 is 91% full
ERROR could not connect to db01:5432
user=bob action=login status=ok
user=carla action=delete status=denied`;

const ACCESS = `203.0.113.9 GET /index.html 200 5120
198.51.100.4 GET /login 200 2301
203.0.113.9 POST /login 401 512
192.0.2.77 GET /admin 403 199
203.0.113.9 GET /missing 404 0
198.51.100.4 GET /index.html 200 5120`;

/* ---------- regex tester ---------- */
function regexExplorer(el: HTMLElement, _args: string[], data: string) {
  const FL: [Flavor, string, string][] = [['bre', 'grep', 'basic (BRE)'], ['ere', 'grep -E', 'extended (ERE)'], ['pcre', 'grep -P', 'Perl (PCRE)']];
  const PRESETS: [Flavor, string][] = [
    ['ere', 'Failed|Accepted'],
    ['bre', '\\(Failed\\|Accepted\\) password'],
    ['bre', '^Dec 18 09:1[45]'],
    ['ere', '([0-9]{1,3}\\.){3}[0-9]{1,3}'],
    ['ere', 'status=(ok|denied)$'],
    ['ere', '[[:digit:]]+%'],
    ['pcre', '(?<=user=)\\w+'],
    ['pcre', '\\d+\\.\\d+s$'],
  ];
  let fl: Flavor = 'ere';
  const o: Record<string, boolean> = { i: false, v: false, o: false, w: false, c: false, n: false };
  el.innerHTML = `
    <div class="ex-head">Regex tester <span class="muted">type a pattern; matching text lights up</span></div>
    <div class="ex-row"><label class="ex-field ex-wide">pattern <input type="text" class="ex-pat" spellcheck="false" autocomplete="off" aria-label="Regular expression"></label></div>
    <div class="ex-row"><div class="ex-seg" role="group" aria-label="Regex flavour">${FL.map(([k, l, t]) => `<button type="button" data-fl="${k}" title="${t}">${l}</button>`).join('')}</div>
    <div class="ex-opts ex-flags">${Object.keys(o).map((k) => `<label class="ex-chip"><input type="checkbox" data-o="${k}"> -${k}</label>`).join('')}</div></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Examples">${PRESETS.map(([f, p], i) => `<button type="button" data-p="${i}">${esc(p)}</button>`).join('')}</div>
    <div class="ex-cap ex-cmd"></div>
    <div class="ex-hl" aria-live="polite"></div>
    <p class="ex-warn ex-err" hidden></p>
    <div class="ex-cap">grep prints</div><pre class="ex-out"></pre>
    <div class="ex-cap">What the pattern says</div><ol class="ex-toks"></ol>
    <ul class="ex-explain ex-warns"></ul>
    <details class="ex-more"><summary>Edit the sample text</summary><textarea class="ex-data" rows="8" spellcheck="false" aria-label="Sample text"></textarea></details>`;
  const pat = el.querySelector<HTMLInputElement>('.ex-pat')!;
  const ta = el.querySelector<HTMLTextAreaElement>('.ex-data')!;
  ta.value = data.trim() || LOG;
  pat.value = PRESETS[0][1];
  function render() {
    const lines = ta.value.replace(/\n+$/, '').split('\n');
    const r = grepRun(lines, pat.value, fl, o);
    el.querySelectorAll<HTMLElement>('[data-fl]').forEach((b) => b.classList.toggle('on', b.dataset.fl === fl));
    el.querySelectorAll<HTMLElement>('[data-p]').forEach((b) => b.classList.toggle('on', PRESETS[Number(b.dataset.p)][1] === pat.value && PRESETS[Number(b.dataset.p)][0] === fl));
    const flags = Object.keys(o).filter((k) => o[k]).map((k) => '-' + k).join(' ');
    el.querySelector('.ex-cmd')!.textContent = `$ ${FL.find((f) => f[0] === fl)![1]}${flags ? ' ' + flags : ''} ${q1(pat.value)} sample.log`;
    const err = el.querySelector<HTMLElement>('.ex-err')!;
    err.hidden = !r.error;
    err.textContent = r.error || '';
    pat.classList.toggle('bad', !!r.error);
    el.querySelector('.ex-hl')!.innerHTML = r.error
      ? ''
      : r.lines
          .map((l) => {
            let html = '';
            let pos = 0;
            for (const [a, b] of l.ranges) {
              html += esc(l.text.slice(pos, a)) + `<mark>${esc(l.text.slice(a, b))}</mark>`;
              pos = b;
            }
            html += esc(l.text.slice(pos));
            return `<div class="${l.hit ? 'hit' : ''}">${html || '&nbsp;'}</div>`;
          })
          .join('');
    el.querySelector('.ex-out')!.textContent = r.error ? '' : r.out.join('\n') || '(nothing: exit status 1)';
    el.querySelector('.ex-toks')!.innerHTML = r.toks.map((t) => `<li><code>${esc(t.t)}</code> ${esc(t.d)}</li>`).join('');
    el.querySelector('.ex-warns')!.innerHTML = [
      ...r.warn.map((w) => `<li class="ex-warn">${esc(w)}</li>`),
      fl === 'bre' && /[+?|(){}]/.test(pat.value.replace(/\\./g, '')) ? '<li>In basic regex (plain grep), <code>+ ? | ( ) { }</code> are ordinary characters. Use <code>\\+ \\? \\| \\( \\) \\{ \\}</code>, or switch to grep -E.</li>' : '',
      fl === 'ere' && /\\[+?|(){}]/.test(pat.value) ? '<li>In extended regex (grep -E) a backslash makes <code>+ ? | ( ) { }</code> ordinary characters.</li>' : '',
    ].join('');
  }
  pat.addEventListener('input', render);
  ta.addEventListener('input', render);
  el.querySelectorAll<HTMLButtonElement>('[data-fl]').forEach((b) => b.addEventListener('click', () => ((fl = b.dataset.fl as Flavor), render())));
  el.querySelectorAll<HTMLInputElement>('[data-o]').forEach((b) => b.addEventListener('change', () => ((o[b.dataset.o!] = b.checked), render())));
  el.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) =>
    b.addEventListener('click', () => {
      const [f, p] = PRESETS[Number(b.dataset.p)];
      fl = f;
      pat.value = p;
      render();
    }),
  );
  render();
}

/* ---------- sed and awk playground ---------- */
const SED_PRESETS: [string, boolean, boolean][] = [
  ['s/GET/FETCH/', false, false],
  ['s/0/O/g', false, false],
  ['/ 40[0-9] /p', true, false],
  ['s/^([0-9.]+) .*/\\1/', false, true],
  ['2,4d', false, false],
  ['/admin/!d', false, false],
  ['$a # end of log', false, false],
  ['s/ /\\t/g', false, false],
];
const AWK_PRESETS: [string, string][] = [
  ['{ print $1 }', ''],
  ['$4 >= 400 { print $1, $3, $4 }', ''],
  ['{ bytes += $5 } END { print bytes " bytes" }', ''],
  ['{ hits[$1]++ } END { for (ip in hits) print hits[ip], ip }', ''],
  ['!seen[$3]++', ''],
  ['{ printf "%-15s %6d\\n", $1, $5 }', ''],
  ['NR % 2 == 0 { print NR": "$0 }', ''],
  ['{ print $NF, NF }', ''],
];
function scriptExplorer(el: HTMLElement, args: string[], data: string) {
  const tools = args.filter((a) => a === 'sed' || a === 'awk');
  if (!tools.length) tools.push('awk', 'sed');
  let tool = tools[0];
  const st: Record<string, { prog: string; n: boolean; E: boolean; F: string }> = {
    sed: { prog: SED_PRESETS[0][0], n: false, E: false, F: '' },
    awk: { prog: AWK_PRESETS[0][0], n: false, E: false, F: '' },
  };
  el.innerHTML = `
    <div class="ex-head">sed and awk playground <span class="muted">edit the program; the output updates as you type</span></div>
    ${tools.length > 1 ? `<div class="ex-seg ex-tools" role="tablist">${tools.map((t) => `<button type="button" role="tab" data-t="${t}">${t}</button>`).join('')}</div>` : ''}
    <div class="ex-row"><label class="ex-field ex-wide">program <input type="text" class="ex-prog" spellcheck="false" autocomplete="off" aria-label="Program"></label></div>
    <div class="ex-row ex-sopts"></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Examples"></div>
    <div class="ex-cols"><div><div class="ex-cap">access.log</div><pre class="ex-in"></pre></div><div><div class="ex-cap ex-cmd"></div><pre class="ex-out"></pre><p class="ex-warn ex-err" hidden></p></div></div>
    <p class="ex-note muted"></p>`;
  const lines = (data.trim() || ACCESS).split('\n');
  el.querySelector('.ex-in')!.textContent = lines.join('\n');
  const prog = el.querySelector<HTMLInputElement>('.ex-prog')!;
  function setupTool() {
    const s = st[tool];
    prog.value = s.prog;
    el.querySelectorAll<HTMLElement>('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === tool));
    el.querySelector('.ex-sopts')!.innerHTML =
      tool === 'sed'
        ? `<label class="ex-chip"><input type="checkbox" data-k="n" ${s.n ? 'checked' : ''}> -n (print only what p prints)</label><label class="ex-chip"><input type="checkbox" data-k="E" ${s.E ? 'checked' : ''}> -E (extended regex)</label>`
        : `<label class="ex-field">-F <input type="text" class="ex-fs" value="${esc(s.F)}" placeholder="spaces" spellcheck="false" size="6" aria-label="Field separator"></label>`;
    el.querySelectorAll<HTMLInputElement>('[data-k]').forEach((c) => c.addEventListener('change', () => (((st.sed as any)[c.dataset.k!] = c.checked), render())));
    el.querySelector<HTMLInputElement>('.ex-fs')?.addEventListener('input', (e) => ((st.awk.F = (e.target as HTMLInputElement).value), render()));
    el.querySelector('.ex-presets')!.innerHTML = (tool === 'sed' ? SED_PRESETS.map((p) => p[0]) : AWK_PRESETS.map((p) => p[0])).map((p, i) => `<button type="button" data-p="${i}">${esc(p)}</button>`).join('');
    el.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.p);
        if (tool === 'sed') [st.sed.prog, st.sed.n, st.sed.E] = SED_PRESETS[i];
        else [st.awk.prog, st.awk.F] = AWK_PRESETS[i];
        setupTool();
      }),
    );
    el.querySelector('.ex-note')!.innerHTML =
      tool === 'sed'
        ? 'sed runs the script on each line in turn and prints the result unless you use <code>-n</code>. Supported: addresses (<code>3</code>, <code>$</code>, <code>/re/</code>, ranges, <code>!</code>) and <code>s d p q y a i c =</code>.'
        : 'awk splits each line into fields <code>$1 $2 ...</code> (on spaces unless you set <code>-F</code>) and runs every <code>pattern { action }</code> that matches. <code>for (k in a)</code> order is not fixed in real awk either.';
    render();
  }
  function render() {
    const s = st[tool];
    s.prog = prog.value;
    const r = tool === 'sed' ? runSed(lines, s.prog, { n: s.n, E: s.E }) : runAwk(lines, s.prog, s.F ? { F: s.F } : {});
    el.querySelector('.ex-cmd')!.textContent = tool === 'sed' ? `$ sed${s.n ? ' -n' : ''}${s.E ? ' -E' : ''} ${q1(s.prog)} access.log` : `$ awk${s.F ? ` -F${q1(s.F)}` : ''} ${q1(s.prog)} access.log`;
    el.querySelector('.ex-out')!.textContent = r.out.join('\n');
    const err = el.querySelector<HTMLElement>('.ex-err')!;
    err.hidden = !r.error;
    err.textContent = r.error || '';
    prog.classList.toggle('bad', !!r.error);
    el.querySelectorAll<HTMLElement>('[data-p]').forEach((b) => b.classList.toggle('on', b.textContent === s.prog));
  }
  prog.addEventListener('input', render);
  el.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => b.addEventListener('click', () => ((tool = b.dataset.t!), setupTool())));
  setupTool();
}

/* ---------- expansion stepper ---------- */
function chips(words: { op?: string; ch: Ch[] }[], showMarks = true) {
  return words
    .map((w) => {
      if (w.op) return `<span class="ex-word op">${esc(w.op)}</span>`;
      const inner = w.ch.map((c) => (c.brk ? '' : c.mark ? (showMarks ? `<i>${esc(c.c)}</i>` : '') : c.exp ? `<b>${esc(c.c)}</b>` : esc(c.c))).join('');
      return `<span class="ex-word">${inner || '<span class="muted">(empty)</span>'}</span>`;
    })
    .join('');
}
function expandExplorer(el: HTMLElement) {
  const PRESETS = ['ls $file', 'ls "$file"', 'echo $greeting', 'echo *.log "*.log"', 'cp notes.{txt,bak}', 'echo ~/backup-$(date +%F).tar', 'echo $empty end "$empty"', 'echo ${file%.txt}.pdf', 'echo $((count * 2)) items', 'printf "%s\\n" "$@"'];
  el.innerHTML = `
    <div class="ex-head">Shell expansion, step by step <span class="muted">type a command line</span></div>
    <div class="ex-row"><label class="ex-field ex-wide">$ <input type="text" class="ex-line" spellcheck="false" autocomplete="off" aria-label="Command line"></label></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Examples">${PRESETS.map((p) => `<button type="button">${esc(p)}</button>`).join('')}</div>
    <ol class="ex-steps"></ol>
    <p class="ex-say"></p>
    <details class="ex-more"><summary>Variables and files in this example</summary>
      <pre class="ex-env">file="my report.txt"   greeting="hello   world"   empty=""   count=3
pattern="*.log"   dir=/var/log   HOME=/home/alice   $1="first arg"   $2=second
files here: app.log  error.log  my report.txt  notes.txt  old.log.gz  script.sh  .env  data/
$(whoami)=alice   $(hostname)=web01   $(date +%F)=2026-12-18</pre></details>
    <p class="ex-note muted"><b>Bold</b> text came from an expansion; <i>slanted</i> characters are quoting that will be removed in step 6.</p>`;
  const input = el.querySelector<HTMLInputElement>('.ex-line')!;
  input.value = PRESETS[0];
  function render() {
    const steps = expandLine(input.value);
    el.querySelectorAll<HTMLElement>('.ex-presets button').forEach((b) => b.classList.toggle('on', b.textContent === input.value));
    el.querySelector('.ex-steps')!.innerHTML = steps
      .map((s, i) => `<li class="${s.changed || i === 0 ? '' : 'same'}"><div class="ex-step-h"><b>${esc(s.name)}</b>${s.changed || i === 0 ? '' : ' <span class="muted">nothing to do</span>'}</div><div class="ex-step-w">${esc(s.what)}</div><div class="ex-words">${chips(s.words, i < steps.length - 1)}</div>${s.notes.map((n) => `<div class="ex-warn">${esc(n)}</div>`).join('')}</li>`)
      .join('');
    const fin = steps[steps.length - 1].words;
    const cut = fin.findIndex((w) => w.op);
    const argv = (cut < 0 ? fin : fin.slice(0, cut)).map((w) => w.ch.map((c) => c.c).join(''));
    el.querySelector('.ex-say')!.innerHTML = argv.length ? `<b>${esc(argv[0])}</b> receives ${argv.length - 1} argument${argv.length === 2 ? '' : 's'}: ${argv.slice(1).map((a) => `<code>${esc(a) || '&nbsp;'}</code>`).join(' ') || '(none)'}` : '';
  }
  input.addEventListener('input', render);
  el.querySelectorAll<HTMLButtonElement>('.ex-presets button').forEach((b) => b.addEventListener('click', () => ((input.value = b.textContent!), render())));
  render();
}

/* ---------- redirection visualizer ---------- */
function redirectExplorer(el: HTMLElement) {
  const PRESETS = ['cmd > out.txt 2>&1', 'cmd 2>&1 > out.txt', 'cmd 2> errors.txt', 'cmd &> all.log', 'cmd >> out.txt', 'cmd 2>/dev/null | grep x', 'cmd 2>&1 | grep x', 'cmd |& tee run.log', 'sort < names.txt > names.txt', 'cmd 3>&1 1>&2 2>&3'];
  el.innerHTML = `
    <div class="ex-head">Where do stdout and stderr go? <span class="muted">type a command with redirections</span></div>
    <div class="ex-row"><label class="ex-field ex-wide">$ <input type="text" class="ex-line" spellcheck="false" autocomplete="off" aria-label="Command line"></label></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Examples">${PRESETS.map((p) => `<button type="button">${esc(p)}</button>`).join('')}</div>
    <div class="ex-stages"></div>
    <p class="ex-note muted">Redirections are applied <b>left to right</b>, after the pipes are connected. <code>2&gt;&amp;1</code> copies where fd 1 points <i>at that moment</i>; it does not follow fd 1 later.</p>`;
  const input = el.querySelector<HTMLInputElement>('.ex-line')!;
  input.value = PRESETS[0];
  function render() {
    const r = redirect(input.value);
    el.querySelectorAll<HTMLElement>('.ex-presets button').forEach((b) => b.classList.toggle('on', b.textContent === input.value));
    input.classList.toggle('bad', !!r.error);
    if (r.error) {
      el.querySelector('.ex-stages')!.innerHTML = `<p class="ex-warn">${esc(r.error)}</p>`;
      return;
    }
    el.querySelector('.ex-stages')!.innerHTML = r.stages
      .map((s) => {
        const fds = Object.keys(s.fds).map(Number).sort((a, b) => a - b);
        const dest = (fd: number) => `<span class="ex-dest k-${s.fds[fd].kind}">${esc(describe(s.fds[fd]))}</span>`;
        return `<div class="ex-stage"><div class="ex-stage-h"><code>${esc(s.cmd)}</code></div>
          ${s.steps.length ? `<ol class="ex-rsteps">${s.steps.map((x) => `<li><code>${esc(x.op)}</code> ${esc(x.text)}</li>`).join('')}</ol>` : '<p class="muted ex-rsteps">No redirections: the defaults apply.</p>'}
          <table class="ex-grid ex-fds"><thead><tr><th>fd</th><th></th><th>points to</th></tr></thead><tbody>${fds.map((fd) => `<tr><td><code>${fd}</code></td><td>${fdName(fd)}</td><td>${dest(fd)}</td></tr>`).join('')}</tbody></table>
          ${s.warn.map((w) => `<p class="ex-warn">${esc(w)}</p>`).join('')}</div>`;
      })
      .join('<div class="ex-pipe" aria-hidden="true">|</div>');
  }
  input.addEventListener('input', render);
  el.querySelectorAll<HTMLButtonElement>('.ex-presets button').forEach((b) => b.addEventListener('click', () => ((input.value = b.textContent!), render())));
  render();
}

export const SHELL_WIDGETS: Record<string, (el: HTMLElement, args: string[], data: string) => void> = {
  regex: regexExplorer,
  script: scriptExplorer,
  expand: expandExplorer,
  redirect: redirectExplorer,
};
