// Interactive widgets: systemd dependencies, routing decision, LVM console.
import { systemdModel, parseRoutes, routeGet, lvmInit, lvmRun, fmtSize, type SdOpts, type LvmState } from './ex-sys.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ---------- systemd ---------- */
function systemdExplorer(el: HTMLElement) {
  const o: SdOpts = { wants: false, requires: false, after: true, appEnabled: true, dbEnabled: false, dbFails: false, action: 'boot' };
  const PRESETS: [string, Partial<SdOpts>][] = [
    ['After= alone', { wants: false, requires: false, after: true, dbEnabled: false, dbFails: false }],
    ['Wants= without After=', { wants: true, requires: false, after: false, dbEnabled: false, dbFails: false }],
    ['Wants= + After=', { wants: true, requires: false, after: true, dbEnabled: false, dbFails: false }],
    ['Requires= + After=, database fails', { wants: false, requires: true, after: true, dbFails: true }],
    ['Wants= + After=, database fails', { wants: true, requires: false, after: true, dbFails: true }],
  ];
  const box = (k: keyof SdOpts, label: string) => `<label class="ex-chip"><input type="checkbox" data-k="${k}"> ${label}</label>`;
  el.innerHTML = `
    <div class="ex-head">systemd dependency explorer <span class="muted">app.service needs PostgreSQL. Tick directives and see what happens</span></div>
    <div class="ex-seg" role="group" aria-label="What happens">${[
      ['boot', 'The server boots'],
      ['start', 'systemctl start app.service'],
    ]
      .map(([k, l]) => `<button type="button" data-a="${k}">${l}</button>`)
      .join('')}</div>
    <div class="ex-sd">
      <div><div class="ex-cap">app.service</div>
        <div class="ex-opts ex-col">${box('wants', 'Wants=postgresql.service')}${box('requires', 'Requires=postgresql.service')}${box('after', 'After=postgresql.service')}${box('appEnabled', 'enabled (WantedBy=multi-user.target)')}</div></div>
      <div><div class="ex-cap">postgresql.service</div>
        <div class="ex-opts ex-col">${box('dbEnabled', 'enabled (WantedBy=multi-user.target)')}${box('dbFails', 'its start fails (bad config)')}</div></div>
    </div>
    <div class="ex-seg ex-presets" role="group" aria-label="Scenarios">${PRESETS.map(([l], i) => `<button type="button" data-p="${i}">${esc(l)}</button>`).join('')}</div>
    <div class="ex-cols"><div><div class="ex-cap">/etc/systemd/system/app.service</div><pre class="ex-out ex-unit"></pre></div>
    <div><div class="ex-cap">Result</div><table class="ex-grid ex-sdres"><tbody></tbody></table><p class="ex-say ex-order"></p></div></div>
    <ul class="ex-explain"></ul>`;
  function render() {
    el.querySelectorAll<HTMLInputElement>('[data-k]').forEach((c) => (c.checked = !!o[c.dataset.k as keyof SdOpts]));
    el.querySelectorAll<HTMLElement>('[data-a]').forEach((b) => b.classList.toggle('on', b.dataset.a === o.action));
    el.querySelectorAll<HTMLElement>('[data-p]').forEach((b) => {
      const p = PRESETS[Number(b.dataset.p)][1];
      b.classList.toggle('on', Object.entries(p).every(([k, v]) => o[k as keyof SdOpts] === v));
    });
    const deps = [o.wants && 'Wants=postgresql.service', o.requires && 'Requires=postgresql.service', o.after && 'After=postgresql.service'].filter(Boolean);
    el.querySelector('.ex-unit')!.textContent = `[Unit]\nDescription=Orders API\n${deps.join('\n')}${deps.length ? '\n' : ''}\n[Service]\nExecStart=/opt/app/bin/server\n\n[Install]\nWantedBy=multi-user.target${o.appEnabled ? '' : '\n# not enabled: no link in multi-user.target.wants/'}`;
    const r = systemdModel(o);
    const label = { active: 'active (running)', failed: 'failed', inactive: 'inactive (dead)', skipped: 'not started', race: 'sometimes fails' };
    el.querySelector('.ex-sdres tbody')!.innerHTML = r.rows.map((x) => `<tr><th scope="row"><code>${x.unit}</code></th><td><span class="ex-state s-${x.state}">${label[x.state]}</span></td><td class="ex-why">${esc(x.why)}</td></tr>`).join('');
    el.querySelector('.ex-order')!.innerHTML = `<b>Start order:</b> ${esc(r.order)}`;
    el.querySelector('.ex-explain')!.innerHTML = r.notes.map((n) => `<li>${esc(n)}</li>`).join('');
  }
  el.querySelectorAll<HTMLInputElement>('[data-k]').forEach((c) => c.addEventListener('change', () => (((o as any)[c.dataset.k!] = c.checked), render())));
  el.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) => b.addEventListener('click', () => ((o.action = b.dataset.a as SdOpts['action']), render())));
  el.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => b.addEventListener('click', () => (Object.assign(o, PRESETS[Number(b.dataset.p)][1]), render())));
  render();
}

/* ---------- routing ---------- */
const ROUTES = `default via 192.168.1.1 dev eth0 proto dhcp src 192.168.1.50 metric 100
default via 192.168.2.1 dev wlan0 proto dhcp src 192.168.2.31 metric 600
10.0.0.0/8 via 192.168.1.254 dev eth0 metric 100
10.20.0.0/16 dev wg0 proto kernel scope link src 10.20.0.2
10.20.5.0/24 via 10.20.0.1 dev wg0
192.168.1.0/24 dev eth0 proto kernel scope link src 192.168.1.50 metric 100
192.168.2.0/24 dev wlan0 proto kernel scope link src 192.168.2.31 metric 600
blackhole 10.66.0.0/16
# ip -6 route
2001:db8:acad:10::/64 dev eth0 proto ra metric 100 pref medium
2001:db8:acad:99::/64 via 2001:db8:acad:10::fe dev eth0 metric 1024 pref medium
fd3a:91c2:7e04::/48 dev wg0 proto kernel metric 256 pref medium
fe80::/64 dev eth0 proto kernel metric 1024 pref medium
default via fe80::1 dev eth0 proto ra metric 100 expires 1795sec pref medium`;
function routeExplorer(el: HTMLElement, _args: string[], data: string) {
  const DESTS = ['8.8.8.8', '192.168.1.77', '10.20.5.9', '10.20.9.1', '10.5.5.5', '10.66.1.1', '192.168.2.10', '2001:4860:4860::8888', '2001:db8:acad:10::25', '2001:db8:acad:99::7', 'fd3a:91c2:7e04:20::1'];
  el.innerHTML = `
    <div class="ex-head">Routing decision explorer <span class="muted">which route does the kernel pick, for IPv4 and IPv6?</span></div>
    <div class="ex-row"><label class="ex-field">ip route get <input type="text" class="ex-dst" value="${DESTS[2]}" spellcheck="false" aria-label="Destination address"></label></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Destinations">${DESTS.map((d) => `<button type="button">${d}</button>`).join('')}</div>
    <div class="ex-cap ex-cmd"></div><pre class="ex-out ex-get"></pre>
    <p class="ex-say ex-why"></p>
    <div class="ex-find-wrap"><table class="ex-grid ex-find ex-routes"><thead><tr><th>route (ip route and ip -6 route)</th><th>prefix</th><th>metric</th><th>matches?</th></tr></thead><tbody></tbody></table></div>
    <ul class="ex-explain ex-errs"></ul>
    <details class="ex-more"><summary>Edit the routing table</summary><textarea class="ex-data" rows="15" spellcheck="false" aria-label="Routing table"></textarea></details>`;
  const dst = el.querySelector<HTMLInputElement>('.ex-dst')!;
  const ta = el.querySelector<HTMLTextAreaElement>('.ex-data')!;
  ta.value = data.trim() || ROUTES;
  function render() {
    const { routes, errors } = parseRoutes(ta.value);
    const g = routeGet(routes, dst.value.trim());
    el.querySelectorAll<HTMLElement>('.ex-presets button').forEach((b) => b.classList.toggle('on', b.textContent === dst.value.trim()));
    dst.classList.toggle('bad', !/^\d+\.\d+\.\d+\.\d+$/.test(dst.value.trim()) && !/^[0-9a-fA-F:.]+$/.test(dst.value.trim()));
    el.querySelector('.ex-cmd')!.textContent = `$ ip ${dst.value.includes(':') ? '-6 ' : ''}route get ${dst.value.trim()}`;
    const get = el.querySelector<HTMLElement>('.ex-get')!;
    get.textContent = g.line;
    get.classList.toggle('ex-bad', !g.ok);
    el.querySelector('.ex-why')!.textContent = g.why;
    el.querySelector('.ex-routes tbody')!.innerHTML = routes
      .map((r) => {
        const m = g.matches.includes(r);
        const fam6 = dst.value.includes(':');
        if ((r.fam === 6) !== fam6) return `<tr class="ex-dim"><td><code>${esc(r.raw)}</code></td><td>/${r.plen}</td><td>${r.metric}</td><td>other family</td></tr>`;
        const win = g.winner === r;
        return `<tr class="${win ? 'hit' : m ? 'maybe' : ''}"><td><code>${esc(r.raw)}</code></td><td>/${r.plen}</td><td>${r.metric}</td><td>${win ? 'chosen' : m ? (g.winner && r.plen === g.winner.plen ? 'matches, higher metric' : 'matches, less specific') : 'no'}</td></tr>`;
      })
      .join('');
    el.querySelector('.ex-errs')!.innerHTML = errors.map((e) => `<li class="ex-warn">${esc(e)}</li>`).join('');
  }
  dst.addEventListener('input', render);
  ta.addEventListener('input', render);
  el.querySelectorAll<HTMLButtonElement>('.ex-presets button').forEach((b) => b.addEventListener('click', () => ((dst.value = b.textContent!), render())));
  render();
}

/* ---------- LVM ---------- */
function lvmExplorer(el: HTMLElement) {
  const GUIDE = ['pvcreate /dev/sdb /dev/sdc', 'vgcreate vgdata /dev/sdb /dev/sdc', 'lvcreate -n web -L 6G vgdata', 'mkfs.xfs /dev/vgdata/web', 'mount /dev/vgdata/web /srv/web', 'lvextend -L +3G /dev/vgdata/web', 'df', 'xfs_growfs /srv/web', 'lvcreate -n logs -l 100%FREE vgdata', 'vgextend vgdata /dev/sdd', 'lvextend -r -L +2G /dev/vgdata/logs', 'lvreduce -r -L -1G /dev/vgdata/web', 'pvs', 'vgs', 'lvs', 'lvmdevices', 'vgimportdevices vgold', 'vgchange -ay vgold', 'mount /dev/vgold/archive /srv/archive', 'reset'];
  const st: LvmState = lvmInit();
  const hist: string[] = ['# Three empty disks: /dev/sdb (10G), /dev/sdc (10G), /dev/sdd (20G). /dev/sde (8G) came from an old server with its data. Type help for the commands.'];
  el.innerHTML = `
    <div class="ex-head">LVM lab <span class="muted">run real LVM commands on four virtual disks and watch the extents</span></div>
    <div class="ex-lvm"></div>
    <div class="ex-cap">Try these in order (click to run)</div>
    <div class="ex-seg ex-presets" role="group" aria-label="Commands">${GUIDE.map((c) => `<button type="button">${esc(c)}</button>`).join('')}</div>
    <pre class="ex-out ex-term" aria-live="polite"></pre>
    <div class="ex-row"><label class="ex-field ex-wide"># <input type="text" class="ex-line" spellcheck="false" autocomplete="off" placeholder="lvcreate -n data -L 2G vgdata" aria-label="Command"></label></div>`;
  const input = el.querySelector<HTMLInputElement>('.ex-line')!;
  const term = el.querySelector<HTMLElement>('.ex-term')!;
  const colors = new Map<string, number>();
  const color = (id: string) => {
    if (!colors.has(id)) colors.set(id, colors.size % 5);
    return colors.get(id)!;
  };
  function run(cmd: string) {
    const r = lvmRun(st, cmd);
    hist.push(`# ${cmd}`);
    if (r.out) hist.push(r.ok ? esc(r.out) : `<span class="ex-warn">${esc(r.out)}</span>`);
    if (cmd.trim() === 'reset') colors.clear();
    render();
  }
  function render() {
    term.innerHTML = hist.slice(-80).map((h) => (h.startsWith('# ') ? `<b>${esc(h)}</b>` : h)).join('\n');
    term.scrollTop = term.scrollHeight;
    const disks = Object.keys(st.disks);
    const rows = disks.map((d) => {
      const pv = st.pvs[d];
      const total = pv?.pe || 1;
      let bar = '';
      if (!pv && st.foreign?.pv.dev === d) bar = `<div class="ex-seg-raw">LVM data (VG ${esc(st.foreign.vg.name)}) from another server. Not in the devices file, so pvs, vgs and lvs do not show it</div>`;
      else if (!pv) bar = `<div class="ex-seg-raw">raw disk</div>`;
      else if (!pv.vg) bar = `<div class="ex-seg-raw pv">PV, not in a volume group yet</div>`;
      else {
        const segs = [...pv.segs].sort((a, b) => a.start - b.start);
        let at = 0;
        for (const s of segs) {
          if (s.start > at) bar += `<div class="ex-ext free" style="flex:${s.start - at}"></div>`;
          bar += `<div class="ex-ext c${color(s.lv)}" style="flex:${s.len}" title="${esc(s.lv)}: ${s.len} extents">${s.len / total > 0.12 ? esc(s.lv.split('/')[1]) : ''}</div>`;
          at = s.start + s.len;
        }
        if (at < total) bar += `<div class="ex-ext free" style="flex:${total - at}" title="free: ${total - at} extents">${(total - at) / total > 0.12 ? 'free' : ''}</div>`;
      }
      const info = pv?.vg ? `${pv.vg} · ${pv.pe} extents` : pv ? 'PV' : '';
      return `<div class="ex-disk"><div class="ex-disk-h"><code>${d}</code> <span class="muted">${fmtSize(st.disks[d]).replace('<', '')} ${info}</span></div><div class="ex-bar">${bar}</div></div>`;
    });
    const lvs = st.lvs.map((l) => {
      const pe = st.vgs[l.vg].pe;
      const fsPct = l.fs ? Math.round((100 * (l.fsExtents || 0)) / l.extents) : 0;
      return `<div class="ex-lv"><span class="ex-dot c${color(l.vg + '/' + l.name)}"></span><code>/dev/${l.vg}/${l.name}</code> ${fmtSize(l.extents * pe)} ${
        l.fs ? `<span class="ex-fsbar" title="filesystem ${fsPct}% of the volume"><span style="width:${fsPct}%"></span></span> ${l.fs} ${fmtSize((l.fsExtents || 0) * pe)}${fsPct < 100 ? ' <span class="ex-warn">filesystem smaller than the volume</span>' : ''}` : '<span class="muted">no filesystem</span>'
      }${l.mount ? ` on <code>${esc(l.mount)}</code>` : ''}</div>`;
    });
    el.querySelector('.ex-lvm')!.innerHTML = rows.join('') + (lvs.length ? `<div class="ex-lvs">${lvs.join('')}</div>` : '');
  }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) {
      run(input.value);
      input.value = '';
    }
  });
  el.querySelectorAll<HTMLButtonElement>('.ex-presets button').forEach((b) => b.addEventListener('click', () => run(b.textContent!)));
  render();
}

export const SYS_WIDGETS: Record<string, (el: HTMLElement, args: string[], data: string) => void> = {
  systemd: systemdExplorer,
  route: routeExplorer,
  lvm: lvmExplorer,
};
