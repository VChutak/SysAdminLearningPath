// Interactive widgets: PromQL rate()/histogram_quantile(), Kubernetes
// requests and limits, SLO error budget.
import { sampleCounter, promRate, promIrate, histQuantile, k8sModel, NODE, SIDECAR, sloModel, fmtDuration, BURN_RULES, type K8sIn, type Sample } from './ex-ops.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v: number, d = 2) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(d)).replace(/\.0+$/, '');

/* ---------- a small line chart with a crosshair tooltip ---------- */
type Pt = { x: number; y: number | null };
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v)!;
}
function lineChart(host: HTMLElement, pts: Pt[], o: { xMax: number; label: string; fmt: (v: number) => string; band?: [number, number]; dots?: Sample[]; marker?: number }) {
  const W = 640, H = 150, L = 46, R = 10, T = 10, B = 24;
  const ys = pts.map((p) => p.y).filter((y): y is number => y !== null);
  const yMax = niceMax(Math.max(...ys, 0) * 1.05);
  const X = (x: number) => L + (x / o.xMax) * (W - L - R);
  const Y = (y: number) => T + (1 - y / yMax) * (H - T - B);
  let path = '';
  let pen = false;
  for (const p of pts) {
    if (p.y === null) {
      pen = false;
      continue;
    }
    path += `${pen ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`;
    pen = true;
  }
  const grid = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${Y(yMax * f)}" y2="${Y(yMax * f)}" class="gr"/><text x="${L - 6}" y="${Y(yMax * f) + 4}" class="ax" text-anchor="end">${o.fmt(yMax * f)}</text>`).join('');
  const xt = [0, 5, 10, 15, 20].map((m) => `<text x="${X(m * 60)}" y="${H - 6}" class="ax" text-anchor="middle">${m}m</text>`).join('');
  const band = o.band ? `<rect x="${X(Math.max(0, o.band[0]))}" y="${T}" width="${X(o.band[1]) - X(Math.max(0, o.band[0]))}" height="${H - T - B}" class="band"/>` : '';
  const dots = (o.dots || []).map((s) => `<circle cx="${X(s.t)}" cy="${Y(s.v)}" r="4" class="dot"/>`).join('');
  const marker = o.marker !== undefined ? `<line x1="${X(o.marker)}" x2="${X(o.marker)}" y1="${T}" y2="${H - B}" class="mk"/>` : '';
  host.innerHTML = `<div class="ex-chart-t">${esc(o.label)}</div><svg viewBox="0 0 ${W} ${H}" class="ex-chart" role="img" aria-label="${esc(o.label)}">${grid}${xt}${band}<path d="${path}" class="ln"/>${dots}${marker}<line class="xh" y1="${T}" y2="${H - B}" visibility="hidden"/><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" class="hit"/></svg><div class="ex-tip" hidden></div>`;
  const svg = host.querySelector('svg')!;
  const xh = svg.querySelector<SVGLineElement>('.xh')!;
  const tip = host.querySelector<HTMLElement>('.ex-tip')!;
  const hit = svg.querySelector('.hit')!;
  hit.addEventListener('pointermove', (e) => {
    const ev = e as PointerEvent;
    const r = svg.getBoundingClientRect();
    const x = ((ev.clientX - r.left) / r.width) * W;
    const tx = ((x - L) / (W - L - R)) * o.xMax;
    const p = pts.reduce((a, b) => (Math.abs(b.x - tx) < Math.abs(a.x - tx) ? b : a));
    xh.setAttribute('x1', String(X(p.x)));
    xh.setAttribute('x2', String(X(p.x)));
    xh.setAttribute('visibility', 'visible');
    tip.hidden = false;
    const mm = Math.floor(p.x / 60), ss = p.x % 60;
    tip.innerHTML = `<b>${p.y === null ? 'no value' : esc(o.fmt(p.y))}</b> at ${mm}m${ss ? `${ss}s` : ''}`;
    const px = (X(p.x) / W) * r.width;
    tip.style.left = `${Math.min(Math.max(px, 60), r.width - 60)}px`;
  });
  hit.addEventListener('pointerleave', () => {
    xh.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  });
}

/* ---------- PromQL ---------- */
function promqlExplorer(el: HTMLElement, args: string[]) {
  const series = sampleCounter();
  let fn: 'rate' | 'increase' | 'irate' = 'rate';
  let range = 300;
  let at = 1020;
  let tab = args[0] === 'histogram' ? 'hist' : 'rate';
  const LES = [0.05, 0.1, 0.25, 0.5, 1, 2.5, Infinity];
  const counts = [420, 190, 180, 115, 55, 25, 15];
  let q = 0.9;
  el.innerHTML = `
    <div class="ex-head">PromQL explorer <span class="muted">what rate() and histogram_quantile() really compute</span></div>
    <div class="ex-seg ex-tools" role="tablist"><button type="button" data-tab="rate">rate() on a counter</button><button type="button" data-tab="hist">histogram_quantile()</button></div>
    <div class="ex-pane" data-pane="rate">
      <div class="ex-row"><div class="ex-seg" role="group" aria-label="Function">${['rate', 'increase', 'irate'].map((f) => `<button type="button" data-fn="${f}">${f}()</button>`).join('')}</div>
      <div class="ex-seg" role="group" aria-label="Range">${[60, 300, 600].map((r) => `<button type="button" data-r="${r}">[${r / 60}m]</button>`).join('')}</div></div>
      <div class="ex-row"><label class="ex-field">evaluated at <input type="range" class="ex-at" min="60" max="1200" step="15" aria-label="Evaluation time"></label><span class="ex-cap ex-atl"></span></div>
      <div class="ex-cap ex-cmd"></div>
      <div class="ex-chartbox ex-c1"></div>
      <div class="ex-chartbox ex-c2"></div>
      <pre class="ex-out ex-calc"></pre>
      <ul class="ex-explain ex-rnotes"></ul>
    </div>
    <div class="ex-pane" data-pane="hist">
      <div class="ex-row"><div class="ex-seg" role="group" aria-label="Quantile">${[0.5, 0.9, 0.95, 0.99].map((x) => `<button type="button" data-q="${x}">${x}</button>`).join('')}</div></div>
      <div class="ex-cap ex-hcmd"></div>
      <div class="ex-chartbox ex-hbars"></div>
      <div class="ex-find-wrap"><table class="ex-grid ex-hist"><thead><tr><th>bucket (seconds)</th><th>requests in it</th><th>le="…" (what Prometheus stores)</th></tr></thead><tbody></tbody></table></div>
      <pre class="ex-out ex-hcalc"></pre>
      <ul class="ex-explain ex-hnotes"></ul>
    </div>`;
  const atIn = el.querySelector<HTMLInputElement>('.ex-at')!;
  atIn.value = String(at);
  function renderRate() {
    el.querySelectorAll<HTMLElement>('[data-fn]').forEach((b) => b.classList.toggle('on', b.dataset.fn === fn));
    el.querySelectorAll<HTMLElement>('[data-r]').forEach((b) => b.classList.toggle('on', Number(b.dataset.r) === range));
    const mm = (s: number) => `${Math.floor(s / 60)}m${s % 60 ? `${s % 60}s` : ''}`;
    el.querySelector('.ex-atl')!.textContent = `${mm(at)} (window ${mm(Math.max(0, at - range))} to ${mm(at)})`;
    el.querySelector('.ex-cmd')!.textContent = `${fn}(http_requests_total[${range / 60}m])`;
    const calc = (t: number) => (fn === 'irate' ? promIrate(series, t, range) : promRate(series, t, range, fn));
    const r = calc(at);
    lineChart(el.querySelector('.ex-c1')!, series.map((s) => ({ x: s.t, y: s.v })), { xMax: 1200, label: 'http_requests_total (the raw counter, one sample every 15 s)', fmt: (v) => Math.round(v).toLocaleString('en'), band: [at - range, at], dots: r.used, marker: at });
    const pts = series.map((s) => ({ x: s.t, y: calc(s.t).value }));
    lineChart(el.querySelector('.ex-c2')!, pts, { xMax: 1200, label: `${fn}(…[${range / 60}m]) over time${fn === 'increase' ? '' : ', per second'}`, fmt: (v) => num(v, fn === 'increase' ? 0 : 1), marker: at });
    const lines: string[] = [];
    if (r.value === null) lines.push(r.why);
    else if (fn === 'irate') {
      const [a, b] = r.used;
      lines.push(`last two samples: ${b.v} at ${mm(b.t)}, ${a.v} at ${mm(a.t)}`);
      lines.push(r.resets ? `counter reset: the increase is just the new value, ${b.v}` : `increase between them: ${b.v} - ${a.v} = ${r.delta}`);
      lines.push(`irate = ${r.delta} / ${r.sampled}s = ${num(r.value, 3)} per second`);
    } else {
      const f = r.used[0], l = r.used[r.used.length - 1];
      lines.push(`${r.used.length} samples in the window, first ${f.v} at ${mm(f.t)}, last ${l.v} at ${mm(l.t)}`);
      lines.push(`raw increase: ${l.v} - ${f.v}${r.resets ? ` + ${r.delta - (l.v - f.v)} (value before the reset)` : ''} = ${r.delta}`);
      lines.push(`the samples cover ${r.sampled}s of the ${range}s window; extrapolated to ${num(r.extrapolated, 1)}s: ${r.delta} × ${num(r.extrapolated, 1)} / ${r.sampled} = ${num((r.delta * r.extrapolated) / r.sampled, 2)}`);
      if (fn === 'rate') lines.push(`rate = ${num((r.delta * r.extrapolated) / r.sampled, 2)} / ${range}s = ${num(r.value, 3)} per second`);
    }
    el.querySelector('.ex-calc')!.textContent = lines.join('\n');
    const reset = at >= 900 && at - range < 900;
    el.querySelector('.ex-rnotes')!.innerHTML = [
      fn === 'increase' && r.value !== null && !Number.isInteger(r.value) ? `<li>increase() gave a fraction (${num(r.value, 2)}) although requests are whole numbers: Prometheus extrapolates to the edges of the window.</li>` : '',
      reset ? '<li>The process restarted at 15m and the counter fell to 0. rate() treats the drop as a reset and adds the value before it, so there is no negative spike.</li>' : '',
      fn === 'irate' ? '<li>irate() looks only at the last two samples: it reacts instantly but jumps around. Use it for fast graphs, rate() for alerts and recording rules.</li>' : '',
      range === 60 ? '<li>A [1m] window holds only about 4 samples at a 15 s scrape interval. If one scrape fails, rate() has too little data; make the range at least 4 × the scrape interval.</li>' : '',
      '<li>Always rate() first, then sum(): <code>sum by (job) (rate(x[5m]))</code>. Summing raw counters first breaks reset handling.</li>',
    ].join('');
  }
  function renderHist() {
    el.querySelectorAll<HTMLElement>('[data-q]').forEach((b) => b.classList.toggle('on', Number(b.dataset.q) === q));
    const cum: number[] = [];
    counts.reduce((s, c, i) => ((cum[i] = s + c), s + c), 0);
    const r = histQuantile(q, LES, cum);
    el.querySelector('.ex-hcmd')!.textContent = `histogram_quantile(${q}, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))`;
    const lab = (i: number) => (i === 0 ? `0–${LES[0]}` : LES[i] === Infinity ? `> ${LES[i - 1]}` : `${LES[i - 1]}–${LES[i]}`);
    // bars
    const W = 640, H = 170, L = 46, R = 10, T = 12, B = 30;
    const max = niceMax(Math.max(...counts));
    const bw = (W - L - R) / counts.length;
    const Y = (v: number) => T + (1 - v / max) * (H - T - B);
    const bars = counts
      .map((c, i) => {
        const x = L + i * bw + 1, w = bw - 2, y = Y(c), h = H - B - y;
        const rr = Math.min(4, h, w / 2);
        const d = h <= 0 ? '' : `M${x},${H - B}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${H - B}Z`;
        return `<path d="${d}" class="bar${i === r.bucket ? ' on' : ''}" data-i="${i}"/><text x="${x + w / 2}" y="${H - 12}" class="ax" text-anchor="middle">${lab(i)}</text>`;
      })
      .join('');
    const grid = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${Y(max * f)}" y2="${Y(max * f)}" class="gr"/><text x="${L - 6}" y="${Y(max * f) + 4}" class="ax" text-anchor="end">${Math.round(max * f)}</text>`).join('');
    const hb = el.querySelector<HTMLElement>('.ex-hbars')!;
    hb.innerHTML = `<div class="ex-chart-t">Requests per latency bucket (seconds). The highlighted bucket holds the ${q} quantile.</div><svg viewBox="0 0 ${W} ${H}" class="ex-chart" role="img" aria-label="Requests per latency bucket">${grid}${bars}</svg><div class="ex-tip" hidden></div>`;
    const tip = hb.querySelector<HTMLElement>('.ex-tip')!;
    hb.querySelectorAll<SVGPathElement>('.bar').forEach((p) => {
      p.addEventListener('pointerenter', () => {
        const i = Number(p.dataset.i);
        tip.hidden = false;
        tip.innerHTML = `<b>${counts[i]}</b> requests took ${lab(i)} s`;
        const r2 = hb.querySelector('svg')!.getBoundingClientRect();
        tip.style.left = `${Math.min(Math.max(((L + (i + 0.5) * bw) / W) * r2.width, 60), r2.width - 60)}px`;
      });
      p.addEventListener('pointerleave', () => (tip.hidden = true));
    });
    el.querySelector('.ex-hist tbody')!.innerHTML = counts
      .map((c, i) => `<tr class="${i === r.bucket ? 'hit' : ''}"><td>${lab(i)}</td><td><input type="number" min="0" max="5000" value="${c}" data-c="${i}" aria-label="requests in bucket ${lab(i)}"></td><td><code>le="${LES[i] === Infinity ? '+Inf' : LES[i]}"</code> ${cum[i]}</td></tr>`)
      .join('');
    el.querySelectorAll<HTMLInputElement>('[data-c]').forEach((inp) =>
      inp.addEventListener('change', () => {
        counts[Number(inp.dataset.c)] = Math.max(0, Math.round(Number(inp.value) || 0));
        renderHist();
      }),
    );
    const total = cum[cum.length - 1];
    const lines: string[] = [];
    if (!total) lines.push('No requests: the result is NaN.');
    else {
      lines.push(`rank = ${q} × ${total} requests = ${num(r.rank, 1)}: the answer is the ${num(r.rank, 1)}th fastest request`);
      if (LES[r.bucket] === Infinity) lines.push(`it falls in the +Inf bucket, which has no upper edge: Prometheus returns the highest finite bound, ${LES[LES.length - 2]}`);
      else {
        const lo = r.bucket === 0 ? 0 : LES[r.bucket - 1];
        const below = r.bucket === 0 ? 0 : cum[r.bucket - 1];
        lines.push(`it falls in bucket ${lab(r.bucket)} s, which holds requests ${below + 1} to ${cum[r.bucket]}`);
        lines.push(`assuming they are spread evenly: ${lo} + (${LES[r.bucket]} - ${lo}) × (${num(r.rank - below, 1)} / ${counts[r.bucket]}) = ${num(r.value, 3)} s`);
      }
    }
    el.querySelector('.ex-hcalc')!.textContent = lines.join('\n');
    el.querySelector('.ex-hnotes')!.innerHTML = [
      total && LES[r.bucket] !== Infinity ? `<li>The real ${q} quantile is somewhere between ${r.bucket === 0 ? 0 : LES[r.bucket - 1]} and ${LES[r.bucket]} s. The estimate is only as precise as the bucket is narrow, so put bucket edges near your SLO threshold.</li>` : '',
      total && LES[r.bucket] === Infinity ? '<li>When a quantile lands in +Inf, the result is just the last bucket edge: add a larger bucket.</li>' : '',
      '<li>Prometheus stores buckets as cumulative counters (<code>le</code> means "less than or equal"): each row counts every request up to that edge.</li>',
      '<li>These are classic histograms, one <code>_bucket</code> series per edge. Since Prometheus 3.8 <b>native histograms</b> are stable too: many fine exponential buckets in one series, so you no longer guess the edges. The query drops <code>_bucket</code> and <code>le</code>: <code>histogram_quantile(0.95, sum(rate(http_request_duration_seconds[5m])))</code>. Scraping them must be switched on in the scrape config, and the application\'s client library has to expose them.</li>',
    ].join('');
  }
  function render() {
    el.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    el.querySelectorAll<HTMLElement>('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== tab));
    if (tab === 'rate') renderRate();
    else renderHist();
  }
  el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => ((tab = b.dataset.tab!), render())));
  el.querySelectorAll<HTMLButtonElement>('[data-fn]').forEach((b) => b.addEventListener('click', () => ((fn = b.dataset.fn as typeof fn), renderRate())));
  el.querySelectorAll<HTMLButtonElement>('[data-r]').forEach((b) => b.addEventListener('click', () => ((range = Number(b.dataset.r)), renderRate())));
  el.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b) => b.addEventListener('click', () => ((q = Number(b.dataset.q)), renderHist())));
  atIn.addEventListener('input', () => ((at = Number(atIn.value)), renderRate()));
  render();
}

/* ---------- Kubernetes requests and limits ---------- */
function k8sExplorer(el: HTMLElement) {
  const i: K8sIn = { cpuReq: 250, cpuLim: 500, memReq: 256, memLim: 512, cpuUse: 300, memUse: 300, replicas: 3, target: 70, sidecar: false };
  const PRESETS: [string, Partial<K8sIn>][] = [
    ['Burstable (typical)', { cpuReq: 250, cpuLim: 500, memReq: 256, memLim: 512, cpuUse: 300, memUse: 300, sidecar: false }],
    ['Guaranteed', { cpuReq: 500, cpuLim: 500, memReq: 512, memLim: 512, cpuUse: 300, memUse: 300, sidecar: false }],
    ['Guaranteed + sidecar', { cpuReq: 500, cpuLim: 500, memReq: 512, memLim: 512, cpuUse: 300, memUse: 300, sidecar: true }],
    ['BestEffort', { cpuReq: null, cpuLim: null, memReq: null, memLim: null, cpuUse: 300, memUse: 300, sidecar: false }],
    ['Memory leak', { cpuReq: 250, cpuLim: 500, memReq: 256, memLim: 512, cpuUse: 200, memUse: 600, sidecar: false }],
    ['CPU-starved', { cpuReq: 100, cpuLim: 200, memReq: 256, memLim: 512, cpuUse: 700, memUse: 300, sidecar: false }],
    ['Asks for too much', { cpuReq: 3000, cpuLim: 3000, memReq: 1024, memLim: 1024, cpuUse: 300, memUse: 300, sidecar: false }],
  ];
  const field = (k: keyof K8sIn, label: string, unit: string) => `<label class="ex-field">${label} <input type="number" min="0" step="${unit === 'm' ? 50 : 64}" data-k="${k}" placeholder="unset" aria-label="${label}"> ${unit}</label>`;
  el.innerHTML = `
    <div class="ex-head">Requests, limits and QoS <span class="muted">one container on a node with ${NODE.cpu}m CPU and ${NODE.mem / 1024}Gi memory (other pods already request ${NODE.otherCpu}m and ${NODE.otherMem / 1024}Gi)</span></div>
    <div class="ex-opts">${field('cpuReq', 'cpu request', 'm')}${field('cpuLim', 'cpu limit', 'm')}${field('memReq', 'memory request', 'Mi')}${field('memLim', 'memory limit', 'Mi')}</div>
    <div class="ex-row"><label class="ex-field">CPU it wants <input type="range" min="0" max="1500" step="25" data-u="cpuUse" aria-label="CPU usage"></label><span class="ex-cap ex-cu"></span>
    <label class="ex-field">memory it needs <input type="range" min="0" max="1200" step="16" data-u="memUse" aria-label="Memory usage"></label><span class="ex-cap ex-mu"></span></div>
    <label class="ex-field"><input type="checkbox" class="ex-sidecar"> add a log-shipping sidecar (requests ${SIDECAR.cpuReq}m and ${SIDECAR.memReq}Mi, no limits)</label>
    <div class="ex-seg ex-presets" role="group" aria-label="Examples">${PRESETS.map(([l], k) => `<button type="button" data-p="${k}">${esc(l)}</button>`).join('')}</div>
    <div class="ex-k8s"></div>
    <div class="ex-cols"><div><div class="ex-cap">the pod spec</div><pre class="ex-out ex-yaml"></pre></div><div class="ex-k8sres"></div></div>
    <ul class="ex-explain ex-knotes"></ul>`;
  const bar = (label: string, use: number, req: number | null, lim: number | null, unit: string, bad: boolean) => {
    const max = Math.max(use, req || 0, lim || 0, 1) * 1.15;
    const pct = (v: number) => `${(100 * v) / max}%`;
    return `<div class="ex-kbar"><div class="ex-cap">${label}</div><div class="ex-track"><span class="ex-use${bad ? ' bad' : ''}" style="width:${pct(lim !== null ? Math.min(use, lim * 1.15) : use)}"></span>${req !== null ? `<span class="ex-tick req" style="left:${pct(req)}" title="request ${req}${unit}"></span>` : ''}${lim !== null ? `<span class="ex-tick lim" style="left:${pct(lim)}" title="limit ${lim}${unit}"></span>` : ''}</div><div class="ex-klegend"><span>uses ${use}${unit}</span>${req !== null ? `<span class="req">request ${req}${unit}</span>` : '<span class="muted">no request</span>'}${lim !== null ? `<span class="lim">limit ${lim}${unit}</span>` : '<span class="muted">no limit</span>'}</div></div>`;
  };
  function render() {
    el.querySelectorAll<HTMLInputElement>('[data-k]').forEach((inp) => {
      const v = i[inp.dataset.k as keyof K8sIn];
      if (document.activeElement !== inp) inp.value = v === null ? '' : String(v);
    });
    el.querySelectorAll<HTMLInputElement>('[data-u]').forEach((inp) => (inp.value = String(i[inp.dataset.u as keyof K8sIn])));
    el.querySelector('.ex-cu')!.textContent = `${i.cpuUse}m`;
    el.querySelector('.ex-mu')!.textContent = `${i.memUse}Mi`;
    el.querySelectorAll<HTMLElement>('[data-p]').forEach((b) => b.classList.toggle('on', Object.entries(PRESETS[Number(b.dataset.p)][1]).every(([k, v]) => i[k as keyof K8sIn] === v)));
    const m = k8sModel(i);
    const yaml = ['resources:'];
    if (i.cpuReq !== null || i.memReq !== null) yaml.push('  requests:', ...(i.cpuReq !== null ? [`    cpu: ${i.cpuReq}m`] : []), ...(i.memReq !== null ? [`    memory: ${i.memReq}Mi`] : []));
    if (i.cpuLim !== null || i.memLim !== null) yaml.push('  limits:', ...(i.cpuLim !== null ? [`    cpu: ${i.cpuLim}m`] : []), ...(i.memLim !== null ? [`    memory: ${i.memLim}Mi`] : []));
    if (yaml.length === 1) yaml[0] = 'resources: {}';
    const body = ['containers:', '- name: web', ...yaml.map((l) => '  ' + l)];
    if (i.sidecar) body.unshift('initContainers:', '- name: log-shipper', '  restartPolicy: Always   # native sidecar', '  resources:', '    requests:', `      cpu: ${SIDECAR.cpuReq}m`, `      memory: ${SIDECAR.memReq}Mi`);
    el.querySelector('.ex-yaml')!.textContent = body.join('\n');
    el.querySelector<HTMLInputElement>('.ex-sidecar')!.checked = !!i.sidecar;
    el.querySelector('.ex-k8s')!.innerHTML = m.errors.length ? '' : bar('CPU', i.cpuUse, m.cpuReq, i.cpuLim, 'm', m.cpuState !== 'ok') + bar('Memory', i.memUse, m.memReq, i.memLim, 'Mi', m.memState === 'oom');
    el.querySelector('.ex-k8sres')!.innerHTML = m.errors.length
      ? `<div class="ex-cap">kubectl apply</div><p class="ex-warn">The Deployment "web" is invalid: ${esc(m.errors.join('; '))}</p>`
      : `<dl class="ex-kres"><dt>QoS class</dt><dd><b>${m.qos}</b>: ${esc(m.qosWhy)}</dd><dt>Scheduling</dt><dd class="${m.sched.startsWith('Pending') ? 'ex-warn' : ''}">${esc(m.sched)}${m.sched.startsWith('Pending') ? '' : ` Room for ${m.fit} pod${m.fit === 1 ? '' : 's'} like this on the node.`}</dd><dt>CPU</dt><dd class="${m.cpuState !== 'ok' ? 'ex-warn' : ''}">${esc(m.cpuRun)}</dd><dt>Memory</dt><dd class="${m.memState === 'oom' ? 'ex-warn' : ''}">${esc(m.memRun)}</dd><dt>HPA (target ${i.target}% CPU, ${i.replicas} replicas)</dt><dd>${esc(m.hpa)}</dd></dl>`;
    el.querySelector('.ex-knotes')!.innerHTML = m.notes.map((n) => `<li>${esc(n)}</li>`).join('');
  }
  el.querySelectorAll<HTMLInputElement>('[data-k]').forEach((inp) =>
    inp.addEventListener('input', () => {
      (i as any)[inp.dataset.k!] = inp.value === '' ? null : Math.max(0, Number(inp.value));
      render();
    }),
  );
  el.querySelectorAll<HTMLInputElement>('[data-u]').forEach((inp) => inp.addEventListener('input', () => (((i as any)[inp.dataset.u!] = Number(inp.value)), render())));
  el.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => b.addEventListener('click', () => (Object.assign(i, PRESETS[Number(b.dataset.p)][1]), render())));
  el.querySelector<HTMLInputElement>('.ex-sidecar')!.addEventListener('change', (e) => { i.sidecar = (e.target as HTMLInputElement).checked; render(); });
  render();
}

/* ---------- SLO error budget ---------- */
function sloExplorer(el: HTMLElement) {
  let slo = 99.9, days = 30, perDay = 1000000, err = 0.5;
  el.innerHTML = `
    <div class="ex-head">Error budget calculator <span class="muted">pick an SLO and an error rate</span></div>
    <div class="ex-row"><div class="ex-seg" role="group" aria-label="SLO">${[99, 99.5, 99.9, 99.95, 99.99].map((s) => `<button type="button" data-s="${s}">${s}%</button>`).join('')}</div>
    <div class="ex-seg" role="group" aria-label="Window">${[28, 30].map((d) => `<button type="button" data-d="${d}">${d} days</button>`).join('')}</div></div>
    <div class="ex-row"><label class="ex-field">requests per day <input type="number" class="ex-rpd" min="1" step="1000" value="${perDay}" aria-label="Requests per day"></label>
    <label class="ex-field">current error rate <input type="number" class="ex-err" min="0" max="100" step="0.01" value="${err}" aria-label="Error rate in percent"> %</label></div>
    <div class="ex-slo"></div>
    <div class="ex-find-wrap"><table class="ex-grid ex-find ex-burn"><thead><tr><th>alert</th><th>burn rate</th><th>error rate that means</th><th>budget gone in</th><th>fires on</th></tr></thead><tbody></tbody></table></div>
    <ul class="ex-explain ex-snotes"></ul>`;
  function render() {
    el.querySelectorAll<HTMLElement>('[data-s]').forEach((b) => b.classList.toggle('on', Number(b.dataset.s) === slo));
    el.querySelectorAll<HTMLElement>('[data-d]').forEach((b) => b.classList.toggle('on', Number(b.dataset.d) === days));
    const m = sloModel(slo, days, perDay, err);
    const pct = Math.min(100, (100 * m.lasts) / m.windowSec);
    el.querySelector('.ex-slo')!.innerHTML = `
      <div class="ex-tiles"><div><span class="ex-cap">error budget</span><b>${num(m.budget * 100, 3)}%</b><span class="muted">of requests may fail</span></div>
      <div><span class="ex-cap">allowed downtime</span><b>${fmtDuration(m.downtime)}</b><span class="muted">per ${days} days (${fmtDuration(m.perDayDown)} a day)</span></div>
      <div><span class="ex-cap">failed requests allowed</span><b>${Math.round(m.badReq).toLocaleString('en')}</b><span class="muted">in ${days} days</span></div>
      <div><span class="ex-cap">burn rate now</span><b class="${m.burn >= 1 ? 'ex-warn' : ''}">${isFinite(m.burn) ? num(m.burn, 2) + '×' : '∞'}</b><span class="muted">${m.burn > 0 ? `budget lasts ${fmtDuration(m.lasts)}` : 'no errors: no budget used'}</span></div></div>
      <div class="ex-meter" role="img" aria-label="At this error rate the budget lasts ${pct.toFixed(0)}% of the window"><span class="${pct < 100 ? 'bad' : ''}" style="width:${pct}%"></span></div>
      <div class="ex-cap">${pct >= 100 ? `At ${err}% errors the budget outlasts the ${days}-day window.` : `At ${err}% errors the whole budget is gone after ${fmtDuration(m.lasts)}, ${num(pct, 0)}% of the way through the window.`}</div>`;
    el.querySelector('.ex-burn tbody')!.innerHTML = BURN_RULES.map((r) => {
      const fires = m.burn >= r.burn;
      return `<tr class="${fires ? 'hit' : ''}"><td>${r.action === 'page' ? 'page' : 'ticket'}</td><td>${r.burn}×</td><td>${num(r.burn * m.budget * 100, 3)}%</td><td>${fmtDuration(m.windowSec / r.burn)}</td><td>${r.long} and ${r.short} windows both above it (${r.spent})${fires ? ' <b>fires now</b>' : ''}</td></tr>`;
    }).join('');
    el.querySelector('.ex-snotes')!.innerHTML = [
      '<li>Burn rate = error rate ÷ error budget. At 1× you use the budget exactly over the window; at 14.4× a 30-day budget lasts about 2 days.</li>',
      '<li>Each alert needs a long and a short window: the long one proves it matters, the short one makes the alert stop soon after the problem is fixed.</li>',
      slo >= 99.99 ? `<li>${slo}% leaves ${fmtDuration(m.perDayDown)} a day. A single slow deploy or restart can spend it, so make sure you can measure and react that fast.</li>` : '',
    ].join('');
  }
  el.querySelectorAll<HTMLButtonElement>('[data-s]').forEach((b) => b.addEventListener('click', () => ((slo = Number(b.dataset.s)), render())));
  el.querySelectorAll<HTMLButtonElement>('[data-d]').forEach((b) => b.addEventListener('click', () => ((days = Number(b.dataset.d)), render())));
  el.querySelector<HTMLInputElement>('.ex-rpd')!.addEventListener('input', (e) => ((perDay = Math.max(1, Number((e.target as HTMLInputElement).value) || 1)), render()));
  el.querySelector<HTMLInputElement>('.ex-err')!.addEventListener('input', (e) => ((err = Math.min(100, Math.max(0, Number((e.target as HTMLInputElement).value) || 0))), render()));
  render();
}

export const OPS_WIDGETS: Record<string, (el: HTMLElement, args: string[], data: string) => void> = {
  promql: promqlExplorer,
  k8sres: k8sExplorer,
  slo: sloExplorer,
};
