// Networking widgets for ```explore blocks.
//   vlantrace: follow one frame through access ports, trunks and a router on
//   a stick, with the 802.1Q tag on every link, and see where it is dropped.
import { ico } from './icons';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Mode = 'access' | 'trunk';
type Port = { sw: 'sw1' | 'sw2'; name: string; to: string; mode: Mode; vlan: number; allowed: string; native: number };
type Host = { name: string; ip: string; sw: 'sw1' | 'sw2'; port: string };
type Cfg = Record<string, Port>;

const HOSTS: Host[] = [
  { name: 'PC-A', ip: '10.0.10.11', sw: 'sw1', port: 'Gi1/0/1' },
  { name: 'PC-B', ip: '10.0.20.12', sw: 'sw1', port: 'Gi1/0/2' },
  { name: 'PC-C', ip: '10.0.10.13', sw: 'sw2', port: 'Gi1/0/1' },
  { name: 'PC-D', ip: '10.0.20.14', sw: 'sw2', port: 'Gi1/0/2' },
];
// Router on a stick: one subinterface per VLAN, no native VLAN configured.
const ROUTER: Record<number, string> = { 10: '10.0.10.1', 20: '10.0.20.1' };

const BASE = (): Cfg => ({
  'sw1 Gi1/0/1': { sw: 'sw1', name: 'Gi1/0/1', to: 'PC-A', mode: 'access', vlan: 10, allowed: '', native: 1 },
  'sw1 Gi1/0/2': { sw: 'sw1', name: 'Gi1/0/2', to: 'PC-B', mode: 'access', vlan: 20, allowed: '', native: 1 },
  'sw1 Gi1/0/24': { sw: 'sw1', name: 'Gi1/0/24', to: 'sw2', mode: 'trunk', vlan: 1, allowed: '10,20', native: 99 },
  'sw2 Gi1/0/24': { sw: 'sw2', name: 'Gi1/0/24', to: 'sw1', mode: 'trunk', vlan: 1, allowed: '10,20', native: 99 },
  'sw2 Gi1/0/1': { sw: 'sw2', name: 'Gi1/0/1', to: 'PC-C', mode: 'access', vlan: 10, allowed: '', native: 1 },
  'sw2 Gi1/0/2': { sw: 'sw2', name: 'Gi1/0/2', to: 'PC-D', mode: 'access', vlan: 20, allowed: '', native: 1 },
  'sw2 Gi1/0/23': { sw: 'sw2', name: 'Gi1/0/23', to: 'router', mode: 'trunk', vlan: 1, allowed: '10,20', native: 99 },
});

const PRESETS: { label: string; src: string; dst: string; change: (c: Cfg) => void; say: string }[] = [
  { label: 'Same VLAN, across the trunk', src: 'PC-A', dst: 'PC-C', change: () => {}, say: 'Both PCs are in VLAN 10 on different switches.' },
  { label: 'Between VLANs, via the router', src: 'PC-A', dst: 'PC-D', change: () => {}, say: 'Different subnets: the frame goes to the gateway, which routes it into VLAN 20.' },
  { label: 'VLAN missing from the trunk', src: 'PC-B', dst: 'PC-D', change: (c) => { c['sw1 Gi1/0/24'].allowed = '10'; }, say: 'Someone typed "switchport trunk allowed vlan 10" instead of "add 10".' },
  { label: 'Native VLAN mismatch', src: 'PC-A', dst: 'PC-C', change: (c) => { c['sw1 Gi1/0/24'].native = 10; c['sw2 Gi1/0/24'].native = 20; }, say: 'The two ends of the trunk disagree on the native VLAN.' },
  { label: 'Port in the wrong VLAN', src: 'PC-C', dst: 'PC-A', change: (c) => { c['sw2 Gi1/0/1'].vlan = 20; }, say: 'PC-C was moved to a port configured for VLAN 20.' },
];

const allowedSet = (p: Port) => {
  const s = p.allowed.trim().toLowerCase();
  if (!s || s === 'all') return null;
  const out = new Set<number>();
  for (const part of s.split(',')) { const [a, b] = part.split('-').map((x) => parseInt(x, 10)); if (!isNaN(a)) for (let v = a; v <= (isNaN(b) ? a : b); v++) out.add(v); }
  return out;
};
const carries = (p: Port, v: number) => (p.mode === 'access' ? p.vlan === v : (allowedSet(p)?.has(v) ?? true));
const subnet = (ip: string) => ip.split('.').slice(0, 3).join('.');

type Step = { level: 'ok' | 'warn' | 'bad' | ''; text: string };
type Hop = { link: string; tag: string };

function trace(cfg: Cfg, srcName: string, dstName: string) {
  const steps: Step[] = [];
  const hops: Hop[] = [];
  const src = HOSTS.find((h) => h.name === srcName)!;
  const dst = HOSTS.find((h) => h.name === dstName)!;
  if (src === dst) return { steps: [{ level: 'warn' as const, text: 'Pick two different PCs.' }], hops, ok: false };
  const same = subnet(src.ip) === subnet(dst.ip);
  const gw = `${subnet(src.ip)}.1`;
  steps.push({ level: '', text: same
    ? `${src.name} (${src.ip}) and ${dst.name} (${dst.ip}) are in the same subnet, so ${src.name} sends the frame straight to ${dst.name}'s MAC address.`
    : `${dst.name} (${dst.ip}) is in another subnet, so ${src.name} sends the frame to its default gateway ${gw}, the router. Frames from a PC are always untagged.` });

  // Carry one frame from a switch port into the network until it reaches `target` (a host name or 'router').
  function l2(sw: 'sw1' | 'sw2', inPort: string, tag: number | null, target: string): number | null {
    for (let guard = 0; guard < 4; guard++) {
      const p = cfg[`${sw} ${inPort}`];
      let vlan: number;
      if (p.mode === 'access') {
        if (tag !== null) { steps.push({ level: 'bad', text: `${sw} ${inPort} is an access port and received a tagged frame: dropped.` }); return null; }
        vlan = p.vlan;
        steps.push({ level: '', text: `${sw} ${inPort} is an access port in VLAN ${vlan}: the frame now belongs to VLAN ${vlan} inside the switch.` });
      } else {
        vlan = tag ?? p.native;
        if (tag === null) steps.push({ level: '', text: `${sw} ${inPort} (trunk) received an untagged frame, so it goes into this port's native VLAN, ${vlan}.` });
        else steps.push({ level: '', text: `${sw} ${inPort} (trunk) received a frame tagged ${tag}: VLAN ${vlan}.` });
        if (!carries(p, vlan)) { steps.push({ level: 'bad', text: `VLAN ${vlan} is not in ${sw} ${inPort}'s allowed list (${p.allowed}): dropped on arrival.` }); return null; }
      }
      const tgtSw = target === 'router' ? 'sw2' : HOSTS.find((h) => h.name === target)!.sw;
      const outName = tgtSw === sw ? (target === 'router' ? 'Gi1/0/23' : HOSTS.find((h) => h.name === target)!.port) : 'Gi1/0/24';
      const out = cfg[`${sw} ${outName}`];
      if (!carries(out, vlan)) {
        steps.push({ level: 'bad', text: out.mode === 'access'
          ? `${target} is on ${sw} ${outName}, which is in VLAN ${out.vlan}, not ${vlan}. The switch only floods VLAN ${vlan} frames to VLAN ${vlan} ports, so ${target} never sees it (in real life the ARP request already fails).`
          : `VLAN ${vlan} is not allowed on ${sw} ${outName} (allowed: ${out.allowed}): the switch has nowhere to send the frame. It is dropped.` });
        return null;
      }
      const outTag = out.mode === 'trunk' && vlan !== out.native ? vlan : null;
      if (out.mode === 'trunk') steps.push({ level: '', text: `It leaves ${sw} ${outName} (trunk, towards ${out.to}) ${outTag === null ? `untagged, because VLAN ${vlan} is this port's native VLAN` : `with an 802.1Q tag ${outTag}`}.` });
      else steps.push({ level: '', text: `It leaves ${sw} ${outName} (access, VLAN ${vlan}) untagged, as end devices expect.` });
      hops.push({ link: `${sw}:${outName}`, tag: outTag === null ? 'untagged' : `tag ${outTag}` });
      if (out.mode === 'access') { steps.push({ level: 'ok', text: `${target} receives the frame.` }); return vlan; }
      if (out.to === 'router') return outTag ?? 0; // the tag the router sees; 0 = untagged
      // over the inter-switch trunk
      const other = sw === 'sw1' ? 'sw2' : 'sw1';
      const far = cfg[`${other} Gi1/0/24`];
      if (outTag === null && far.mode === 'trunk' && far.native !== out.native) steps.push({ level: 'warn', text: `Native VLAN mismatch: ${sw} sends VLAN ${vlan} untagged, ${other} reads untagged frames as VLAN ${far.native}. The frame silently changes VLAN: broadcasts from VLAN ${vlan} on ${sw} now reach the VLAN ${far.native} devices on ${other}, so traffic leaks between the VLANs. CDP logs "%CDP-4-NATIVE_VLAN_MISMATCH"; this is also how VLAN hopping works.` });
      sw = other; inPort = 'Gi1/0/24'; tag = outTag;
    }
    return null;
  }

  hops.push({ link: `${src.sw}:${src.port}`, tag: 'untagged' });
  let ok = false;
  if (same) ok = l2(src.sw, src.port, null, dst.name) !== null;
  else {
    const t = l2(src.sw, src.port, null, 'router');
    if (t === 0) steps.push({ level: 'bad', text: 'The router has no subinterface for untagged frames (no native VLAN configured on it): dropped.' });
    else if (t !== null) {
      if (!ROUTER[t]) steps.push({ level: 'bad', text: `The router has no subinterface for VLAN ${t}: dropped.` });
      else {
        const dv = Number(Object.keys(ROUTER).find((v) => subnet(ROUTER[Number(v)]) === subnet(dst.ip)));
        steps.push({ level: '', text: `The router receives it on Gi0/0/1.${t} (encapsulation dot1Q ${t}, ${ROUTER[t]}), routes it to ${dst.ip}, and sends it back down the same cable from Gi0/0/1.${dv}, tagged ${dv}.` });
        hops.push({ link: 'router', tag: `tag ${dv}` });
        ok = l2('sw2', 'Gi1/0/23', dv, dst.name) !== null;
      }
    }
  }
  if (ok) steps.push({ level: 'ok', text: same ? 'Delivered without any router: one VLAN is one broadcast domain, however many switches it spans.' : 'Delivered. Every packet between the VLANs crosses the router\'s link twice, which is why that link is often the bottleneck.' });
  return { steps, hops, ok };
}

function svg(hops: Hop[]) {
  const tagOf = (k: string) => hops.find((h) => h.link === k)?.tag;
  const L = (x1: number, y1: number, x2: number, y2: number, key: string, lx: number, ly: number) => {
    const t = tagOf(key);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${t ? 'vt-on' : ''}"/>${t ? `<text x="${lx}" y="${ly}" class="vt-tag">${t}</text>` : ''}`;
  };
  const N = (x: number, y: number, label: string, sub: string, kind: string) =>
    `<g class="vt-${kind}"><rect x="${x - 38}" y="${y - 16}" width="76" height="32" rx="6"/><text x="${x}" y="${y - 1}">${label}</text><text x="${x}" y="${y + 11}" class="vt-sub">${sub}</text></g>`;
  return `<svg class="ex-vt-svg" viewBox="0 0 560 230" role="img" aria-label="Topology: PC-A and PC-B on sw1, PC-C and PC-D on sw2, a trunk between the switches, and a router on sw2">
    ${L(70, 50, 200, 120, 'sw1:Gi1/0/1', 150, 76)}${L(70, 190, 200, 120, 'sw1:Gi1/0/2', 150, 172)}
    ${L(200, 120, 360, 120, 'sw1:Gi1/0/24', 280, 110)}${L(360, 120, 200, 120, 'sw2:Gi1/0/24', 280, 144)}
    ${L(360, 120, 490, 50, 'sw2:Gi1/0/1', 410, 76)}${L(360, 120, 490, 190, 'sw2:Gi1/0/2', 410, 172)}
    ${L(360, 120, 360, 28, 'sw2:Gi1/0/23', 405, 70)}${tagOf('router') ? `<text x="405" y="86" class="vt-tag">back: ${tagOf('router')}</text>` : ''}
    ${N(60, 40, 'PC-A', '10.0.10.11', 'host')}${N(60, 200, 'PC-B', '10.0.20.12', 'host')}
    ${N(500, 40, 'PC-C', '10.0.10.13', 'host')}${N(500, 200, 'PC-D', '10.0.20.14', 'host')}
    ${N(200, 120, 'sw1', '', 'sw')}${N(360, 120, 'sw2', '', 'sw')}${N(360, 22, 'router', '.10 .20', 'sw')}
  </svg>`;
}

function vlanTraceExplorer(el: HTMLElement) {
  let cfg = BASE();
  el.innerHTML = `
    <div class="ex-head">VLAN frame tracer <span class="muted">pick a scenario or change the ports, then follow one frame and its tag</span></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Scenarios">${PRESETS.map((p, i) => `<button type="button" data-i="${i}">${esc(p.label)}</button>`).join('')}</div>
    <div class="ex-row">
      <label class="ex-field">from <select class="ex-vt-src">${HOSTS.map((h) => `<option>${h.name}</option>`).join('')}</select></label>
      <label class="ex-field">to <select class="ex-vt-dst">${HOSTS.map((h) => `<option>${h.name}</option>`).join('')}</select></label>
    </div>
    <div class="ex-vt-pic"></div>
    <p class="ex-note ex-vt-say"></p>
    <div class="ex-vt-out" aria-live="polite"></div>
    <div class="ex-we-wrap"><table class="ex-we-tab ex-vt-cfg"><thead><tr><th>Port</th><th>To</th><th>Mode</th><th>Access VLAN</th><th>Allowed</th><th>Native</th></tr></thead><tbody></tbody></table></div>
    <p class="ex-note muted">Same rules as Cisco IOS: an access port belongs to one VLAN and sends untagged; a trunk tags every VLAN except its native VLAN; an untagged frame arriving on a trunk joins that port's native VLAN; a VLAN missing from the allowed list is dropped.</p>`;
  const srcIn = el.querySelector<HTMLSelectElement>('.ex-vt-src')!;
  const dstIn = el.querySelector<HTMLSelectElement>('.ex-vt-dst')!;
  const tbody = el.querySelector<HTMLElement>('.ex-vt-cfg tbody')!;
  const btns = [...el.querySelectorAll<HTMLButtonElement>('.ex-presets [data-i]')];
  function table() {
    tbody.innerHTML = Object.entries(cfg).map(([k, p]) => `<tr><td><code>${esc(k)}</code></td><td>${esc(p.to)}</td>
      <td><select data-k="${k}" data-f="mode"><option${p.mode === 'access' ? ' selected' : ''}>access</option><option${p.mode === 'trunk' ? ' selected' : ''}>trunk</option></select></td>
      <td><input type="number" min="1" max="4094" data-k="${k}" data-f="vlan" value="${p.vlan}" ${p.mode === 'trunk' ? 'disabled' : ''} aria-label="${k} access VLAN"></td>
      <td><input type="text" data-k="${k}" data-f="allowed" value="${esc(p.allowed)}" placeholder="all" ${p.mode === 'access' ? 'disabled' : ''} aria-label="${k} allowed VLANs"></td>
      <td><input type="number" min="1" max="4094" data-k="${k}" data-f="native" value="${p.native}" ${p.mode === 'access' ? 'disabled' : ''} aria-label="${k} native VLAN"></td></tr>`).join('');
    tbody.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((i) => i.addEventListener('change', () => {
      const p = cfg[i.dataset.k!] as any;
      p[i.dataset.f!] = i.dataset.f === 'mode' || i.dataset.f === 'allowed' ? i.value : parseInt(i.value, 10) || 1;
      btns.forEach((b) => b.classList.remove('on'));
      el.querySelector('.ex-vt-say')!.textContent = '';
      if (i.dataset.f === 'mode') table();
      render();
    }));
  }
  function render() {
    const r = trace(cfg, srcIn.value, dstIn.value);
    el.querySelector('.ex-vt-pic')!.innerHTML = svg(r.hops);
    el.querySelector('.ex-vt-out')!.innerHTML = `<ol class="ex-we-flags ex-vt-steps">${r.steps.map((s) => `<li class="${s.level}"><b>${s.level ? ico(s.level === 'bad' ? 'close' : s.level === 'warn' ? 'priority' : 'check') : ico('circle')}</b> ${esc(s.text)}</li>`).join('')}</ol>`;
  }
  const load = (i: number) => {
    cfg = BASE(); PRESETS[i].change(cfg);
    srcIn.value = PRESETS[i].src; dstIn.value = PRESETS[i].dst;
    btns.forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i));
    el.querySelector('.ex-vt-say')!.textContent = PRESETS[i].say;
    table(); render();
  };
  btns.forEach((b) => b.addEventListener('click', () => load(Number(b.dataset.i))));
  [srcIn, dstIn].forEach((s) => s.addEventListener('change', () => { btns.forEach((b) => b.classList.remove('on')); render(); }));
  load(0);
}

export const NET_WIDGETS: Record<string, (el: HTMLElement, args: string[], data: string) => void> = {
  vlantrace: vlanTraceExplorer,
};
