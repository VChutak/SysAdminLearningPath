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

/* =====================================================================
   acl: Cisco IOS ACL evaluator, first match, wildcards, shadowed lines
   ===================================================================== */

const PORTS: Record<string, number> = { ftp: 21, ssh: 22, telnet: 23, smtp: 25, domain: 53, bootps: 67, bootpc: 68, tftp: 69, www: 80, http: 80, pop3: 110, ntp: 123, snmp: 161, bgp: 179, ldap: 389, https: 443, isakmp: 500, syslog: 514, 'non500-isakmp': 4500 };
const PROTO_NUM: Record<string, number> = { icmp: 1, tcp: 6, udp: 17, gre: 47, esp: 50, ospf: 89 };
const ICMP_TYPES: Record<string, number> = { 'echo-reply': 0, unreachable: 3, echo: 8, 'time-exceeded': 11 };
type Range = [number, number];
type Addr = { a: number; w: number; text: string };
type Ace = { seq: string; raw: string; action: 'permit' | 'deny'; proto: string; src: Addr; sport: Range; dst: Addr; dport: Range; icmp: number | null; established: boolean; log: boolean; standard: boolean };
type Pkt = { proto: string; src: number; dst: number; sport: number; dport: number; icmp: number; ack: boolean };

const ip2n = (s: string) => { const m = s.trim().match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/); if (!m) return NaN; const o = m.slice(1).map(Number); if (o.some((x) => x > 255)) return NaN; return ((o[0] << 24) >>> 0) + (o[1] << 16) + (o[2] << 8) + o[3]; };
const n2ip = (n: number) => [24, 16, 8, 0].map((b) => (n >>> b) & 255).join('.');
const ANY: Range = [0, 65535];

function parseAcl(text: string) {
  const aces: Ace[] = [];
  const errors: string[] = [];
  let standard = false;
  let name = '';
  text.split('\n').forEach((line, ln) => {
    let t = line.trim().replace(/\s+/g, ' ');
    if (!t || t.startsWith('!')) return;
    let m = t.match(/^ip access-list (standard|extended) (\S+)$/i);
    if (m) { standard = m[1].toLowerCase() === 'standard'; name = m[2]; return; }
    let seq = '';
    m = t.match(/^access-list (\d+) (.*)$/i);
    if (m) { const n = Number(m[1]); standard = n < 100 || (n >= 1300 && n < 2000); name = m[1]; t = m[2]; }
    m = t.match(/^(\d+) (.*)$/);
    if (m) { seq = m[1]; t = m[2]; }
    if (/^remark\b/i.test(t)) return;
    const w = t.toLowerCase().split(' ');
    let i = 0;
    const fail = (why: string) => errors.push(`line ${ln + 1}: ${why}`);
    const action = w[i++];
    if (action !== 'permit' && action !== 'deny') return fail(`expected permit, deny or remark, found "${action}"`);
    const addr = (): Addr | null => {
      const x = w[i];
      if (x === 'any') { i++; return { a: 0, w: 0xffffffff, text: 'any' }; }
      if (x === 'host') { const a = ip2n(w[i + 1] || ''); i += 2; return isNaN(a) ? null : { a, w: 0, text: `host ${n2ip(a)}` }; }
      const a = ip2n(x || '');
      if (isNaN(a)) return null;
      i++;
      const wm = ip2n(w[i] || '');
      if (!isNaN(wm)) { i++; return { a: (a & ~wm) >>> 0, w: wm >>> 0, text: `${n2ip(a)} ${n2ip(wm)}` }; }
      return standard ? { a, w: 0, text: n2ip(a) } : null;
    };
    const port = (): Range | null => {
      const op = w[i];
      const pv = (v: string) => (/^\d+$/.test(v) ? Number(v) : PORTS[v] ?? NaN);
      if (op === 'eq' || op === 'neq' || op === 'lt' || op === 'gt') {
        const v = pv(w[i + 1] || ''); i += 2;
        if (isNaN(v)) return null;
        return op === 'eq' ? [v, v] : op === 'lt' ? [0, v - 1] : op === 'gt' ? [v + 1, 65535] : [-v - 1, -v - 1]; // neq encoded as negative
      }
      if (op === 'range') { const a = pv(w[i + 1] || ''), b = pv(w[i + 2] || ''); i += 3; return isNaN(a) || isNaN(b) ? null : [a, b]; }
      return ANY;
    };
    let proto = 'ip';
    if (!standard) { proto = w[i++]; if (proto !== 'ip' && PROTO_NUM[proto] === undefined && !/^\d+$/.test(proto)) return fail(`unknown protocol "${proto}"`); }
    const src = addr(); if (!src) return fail('could not read the source address (any, host A.B.C.D, or address and wildcard)');
    let sport = ANY, dport = ANY, dst: Addr = { a: 0, w: 0xffffffff, text: 'any' }, icmp: number | null = null, established = false, log = false;
    if (!standard) {
      if (proto === 'tcp' || proto === 'udp') { const p = port(); if (!p) return fail('could not read the source port'); sport = p; }
      const d = addr(); if (!d) return fail('could not read the destination address'); dst = d;
      if (proto === 'tcp' || proto === 'udp') { const p = port(); if (!p) return fail('could not read the destination port'); dport = p; }
      if (proto === 'icmp' && w[i] && ICMP_TYPES[w[i]] !== undefined) icmp = ICMP_TYPES[w[i++]];
    }
    while (i < w.length) {
      if (w[i] === 'established' && proto === 'tcp') established = true;
      else if (w[i] === 'log' || w[i] === 'log-input') log = true;
      else return fail(`did not understand "${w.slice(i).join(' ')}"`);
      i++;
    }
    aces.push({ seq, raw: t, action, proto, src, sport, dst, dport, icmp, established, log, standard });
  });
  return { aces, errors, name, standard };
}
const inAddr = (x: Addr, n: number) => ((x.a ^ n) & ~x.w) >>> 0 === 0;
const inPort = (r: Range, p: number) => (r[0] < 0 ? p !== -r[0] - 1 : p >= r[0] && p <= r[1]);
const portTxt = (r: Range) => (r[0] < 0 ? `not ${-r[0] - 1}` : r[0] === r[1] ? `${r[0]}` : r[0] === 0 && r[1] === 65535 ? 'any' : `${r[0]}-${r[1]}`);
function addrRange(x: Addr) {
  if (x.w === 0xffffffff) return 'any address';
  if (x.w === 0) return `only ${n2ip(x.a)}`;
  const contiguous = ((x.w + 1) & x.w) === 0;
  let count = 1; for (let b = 0; b < 32; b++) if (x.w & (1 << b)) count *= 2;
  return contiguous ? `${n2ip(x.a)} - ${n2ip((x.a | x.w) >>> 0)} (/${32 - Math.log2(x.w + 1)}, ${count.toLocaleString('en')} addresses)` : `${count.toLocaleString('en')} addresses, not one block: the 1 bits of ${n2ip(x.w)} are not all at the end`;
}
function why(e: Ace, p: Pkt): string | null {
  if (e.proto !== 'ip') {
    const num = PROTO_NUM[e.proto] ?? Number(e.proto);
    if (PROTO_NUM[p.proto] !== num) return `protocol is ${p.proto}, the line wants ${e.proto}`;
  }
  if (!inAddr(e.src, p.src)) return `source ${n2ip(p.src)} is outside ${e.src.text}`;
  if (e.standard) return null;
  if ((e.proto === 'tcp' || e.proto === 'udp') && !inPort(e.sport, p.sport)) return `source port ${p.sport} is not ${portTxt(e.sport)}`;
  if (!inAddr(e.dst, p.dst)) return `destination ${n2ip(p.dst)} is outside ${e.dst.text}`;
  if ((e.proto === 'tcp' || e.proto === 'udp') && !inPort(e.dport, p.dport)) return `destination port ${p.dport} is not ${portTxt(e.dport)}`;
  if (e.icmp !== null && p.icmp !== e.icmp) return `ICMP type ${p.icmp}, the line wants ${e.icmp}`;
  if (e.established && !p.ack) return 'established matches only packets with ACK or RST set (replies); this one starts a connection';
  return null;
}
// Does an earlier line match every packet a later one could match?
const covers = (x: Addr, y: Addr) => ((~x.w & y.w) >>> 0) === 0 && (((x.a ^ y.a) & ~x.w) >>> 0) === 0;
const coversPort = (r: Range, q: Range) => r[0] >= 0 && q[0] >= 0 && r[0] <= q[0] && r[1] >= q[1];
function shadowOf(list: Ace[], j: number) {
  const b = list[j];
  for (let k = 0; k < j; k++) {
    const a = list[k];
    if (a.proto !== 'ip' && a.proto !== b.proto) continue;
    if (!covers(a.src, b.src) || !covers(a.dst, b.dst)) continue;
    if (a.proto === b.proto && (a.proto === 'tcp' || a.proto === 'udp') && (!coversPort(a.sport, b.sport) || !coversPort(a.dport, b.dport))) continue;
    if (a.proto === 'tcp' && b.proto === 'tcp' && a.established && !b.established) continue;
    if (a.icmp !== null && a.icmp !== b.icmp) continue;
    return k;
  }
  return -1;
}
const bits = (n: number) => [24, 16, 8, 0].map((b) => ((n >>> b) & 255).toString(2).padStart(8, '0')).join('.');

const ACL_PRESETS: { label: string; acl: string; pkt: Partial<Record<string, string | boolean>>; say: string }[] = [
  { label: 'Users to the web server', say: 'The note\'s USERS-IN list, applied inbound on the users\' interface. A user opens the intranet site.',
    acl: `ip access-list extended USERS-IN
 10 permit tcp 10.20.10.0 0.0.0.255 host 10.20.20.10 eq 80
 20 deny   ip  10.20.10.0 0.0.0.255 10.20.20.0 0.0.0.255 log
 30 permit udp 10.20.10.0 0.0.0.255 any eq 53`,
    pkt: { proto: 'tcp', src: '10.20.10.55', sport: '51544', dst: '10.20.20.10', dport: '80', ack: false } },
  { label: 'A shadowed rule', say: 'The first attempt from the lab: the broad deny was written above the web rule.',
    acl: `ip access-list extended USERS-IN
 10 deny   ip  10.20.10.0 0.0.0.255 10.20.20.0 0.0.0.255 log
 20 permit tcp 10.20.10.0 0.0.0.255 host 10.20.20.10 eq 80
 30 permit udp 10.20.10.0 0.0.0.255 any eq 53`,
    pkt: { proto: 'tcp', src: '10.20.10.55', sport: '51544', dst: '10.20.20.10', dport: '80', ack: false } },
  { label: 'Replies and established', say: 'WAN-IN from the branch router: a reply from a web server on the internet comes back to a user. Untick "reply" to see a new connection from outside.',
    acl: `ip access-list extended WAN-IN
 10 permit udp host 203.0.113.1 host 198.51.100.10 eq isakmp
 20 permit udp host 203.0.113.1 host 198.51.100.10 eq non500-isakmp
 30 permit esp host 203.0.113.1 host 198.51.100.10
 35 permit tcp any host 198.51.100.10 established
 40 permit icmp any host 198.51.100.10 echo-reply
 50 deny ip any any`,
    pkt: { proto: 'tcp', src: '93.184.215.14', sport: '443', dst: '198.51.100.10', dport: '51544', ack: true } },
  { label: 'Standard ACL on vty', say: 'A standard ACL checks only the source. Here it decides who may SSH to the router (line vty access-class).',
    acl: `access-list 10 remark management networks only
access-list 10 permit 10.10.99.0 0.0.0.255
access-list 10 permit host 10.20.99.5`,
    pkt: { proto: 'tcp', src: '10.20.10.77', sport: '50122', dst: '10.20.99.1', dport: '22', ack: false } },
  { label: 'Odd wildcards', say: 'Wildcards need not be one block. 0.0.254.255 ignores every bit of the third octet except the lowest, so it matches every even third octet.',
    acl: `ip access-list extended EVEN-SUBNETS
 10 permit ip 10.20.0.0 0.0.254.255 any
 20 permit ip 10.30.8.0 0.0.3.255 any
 30 deny ip any any log`,
    pkt: { proto: 'udp', src: '10.20.3.7', sport: '40000', dst: '192.0.2.8', dport: '53', ack: false } },
];

function aclExplorer(el: HTMLElement) {
  el.innerHTML = `
    <div class="ex-head">ACL evaluator <span class="muted">paste a Cisco IOS ACL, describe a packet, and see which line decides</span></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Samples">${ACL_PRESETS.map((p, i) => `<button type="button" data-i="${i}">${esc(p.label)}</button>`).join('')}</div>
    <p class="ex-note ex-acl-say"></p>
    <textarea class="ex-we-in" rows="8" spellcheck="false" aria-label="ACL lines"></textarea>
    <div class="ex-row ex-acl-pkt">
      <label class="ex-field">protocol <select data-p="proto">${['tcp', 'udp', 'icmp', 'esp', 'gre', 'ospf'].map((x) => `<option>${x}</option>`).join('')}</select></label>
      <label class="ex-field">source <input type="text" data-p="src" spellcheck="false"></label>
      <label class="ex-field ex-acl-l4">port <input type="number" data-p="sport" min="0" max="65535"></label>
      <label class="ex-field">destination <input type="text" data-p="dst" spellcheck="false"></label>
      <label class="ex-field ex-acl-l4">port <input type="number" data-p="dport" min="0" max="65535"></label>
      <label class="ex-field ex-acl-icmp">ICMP type <select data-p="icmp"><option value="8">echo (8)</option><option value="0">echo-reply (0)</option><option value="3">unreachable (3)</option><option value="11">time-exceeded (11)</option></select></label>
      <label class="ex-acl-tcp"><input type="checkbox" data-p="ack"> reply (ACK set)</label>
    </div>
    <div class="ex-acl-out" aria-live="polite"></div>`;
  const ta = el.querySelector<HTMLTextAreaElement>('textarea')!;
  const f = (k: string) => el.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-p="${k}"]`)!;
  const out = el.querySelector<HTMLElement>('.ex-acl-out')!;
  const btns = [...el.querySelectorAll<HTMLButtonElement>('.ex-presets [data-i]')];
  function render() {
    const proto = f('proto').value;
    el.querySelectorAll<HTMLElement>('.ex-acl-l4').forEach((x) => (x.hidden = proto !== 'tcp' && proto !== 'udp'));
    el.querySelector<HTMLElement>('.ex-acl-icmp')!.hidden = proto !== 'icmp';
    el.querySelector<HTMLElement>('.ex-acl-tcp')!.hidden = proto !== 'tcp';
    const src = ip2n(f('src').value), dst = ip2n(f('dst').value);
    f('src').classList.toggle('bad', isNaN(src)); f('dst').classList.toggle('bad', isNaN(dst));
    const { aces, errors } = parseAcl(ta.value);
    const flags: { level: string; text: string }[] = errors.map((e) => ({ level: 'bad', text: esc(e) }));
    if (isNaN(src) || isNaN(dst)) { out.innerHTML = `<ul class="ex-we-flags"><li class="warn"><b>${ico('priority')}</b> Type the source and destination as IPv4 addresses.</li></ul>`; return; }
    const p: Pkt = { proto, src, dst, sport: Number(f('sport').value) || 0, dport: Number(f('dport').value) || 0, icmp: Number(f('icmp').value), ack: (f('ack') as HTMLInputElement).checked };
    let hit = -1;
    const reasons = aces.map((e, k) => { const r = why(e, p); if (r === null && hit < 0) hit = k; return r; });
    const verdict = hit >= 0 ? aces[hit].action : 'deny';
    flags.unshift({ level: verdict === 'permit' ? 'ok' : 'bad', text: hit >= 0
      ? `<b>${verdict === 'permit' ? 'Permitted' : 'Denied'}</b> by line ${esc(aces[hit].seq || String(hit + 1))}: <code>${esc(aces[hit].raw)}</code>.${aces[hit].log ? ' The router also logs it (log keyword).' : ''} ${aces.length - hit - 1 ? `The ${aces.length - hit - 1} line(s) below it are never read for this packet.` : ''}`
      : `<b>Denied</b> by the implicit <code>deny ip any any</code> at the end: no line matched. It does not show in the config, and its drops are not counted or logged unless you write it out with <code>log</code>.` });
    const shadows = aces.map((_, j) => shadowOf(aces, j));
    shadows.forEach((k, j) => { if (k >= 0) flags.push({ level: 'warn', text: `Line ${esc(aces[j].seq || String(j + 1))} can never match: line ${esc(aces[k].seq || String(k + 1))} above it catches every packet it would (a shadowed rule). Its counter will stay at 0.${aces[k].action !== aces[j].action ? ' And the two do opposite things, so the list does not do what it says.' : ''}` }); });
    if (proto === 'tcp' && !p.ack && aces.some((e) => e.established)) flags.push({ level: 'ok', text: 'This packet starts a connection (no ACK), so <code>established</code> lines skip it. Stateless ACLs use <code>established</code> to let replies in without allowing new connections from outside.' });
    const d = hit >= 0 ? aces[hit] : aces[0];
    const bitView = d ? `<p class="ex-we-title"><b>Source check, bit by bit</b> <span class="muted">line ${esc(d.seq || String((hit >= 0 ? hit : 0) + 1))}: 0 in the wildcard = must match, 1 = ignore</span></p>
      <pre class="ex-out">packet   ${bits(src)}  ${n2ip(src)}\nrule     ${bits(d.src.a)}  ${n2ip(d.src.a)}\nwildcard ${bits(d.src.w)}  ${n2ip(d.src.w)}\nresult   ${inAddr(d.src, src) ? 'every must-match bit agrees: match' : 'a must-match bit differs: no match'}</pre>` : '';
    out.innerHTML = `<ul class="ex-we-flags">${flags.map((x) => `<li class="${x.level}"><b>${ico(x.level === 'bad' ? 'close' : x.level === 'warn' ? 'priority' : 'circle')}</b> ${x.text}</li>`).join('')}</ul>
      <div class="ex-we-wrap"><table class="ex-we-tab"><thead><tr><th>Line</th><th>Rule</th><th>For this packet</th><th>Source matches</th></tr></thead><tbody>
      ${aces.map((e, k) => `<tr class="ex-lv-${k === hit ? (e.action === 'permit' ? 'ok' : 'bad') : shadows[k] >= 0 ? 'warn' : 'none'}"><td>${esc(e.seq || String(k + 1))}</td><td class="ex-we-v">${esc(e.raw)}</td><td>${k === hit ? `<b>match: ${e.action}</b>` : hit >= 0 && k > hit ? '<span class="muted">not read</span>' : esc(reasons[k] || '')}</td><td>${esc(addrRange(e.src))}</td></tr>`).join('')}
      <tr class="ex-lv-${hit < 0 ? 'bad' : 'none'}"><td>-</td><td class="ex-we-v muted">deny ip any any (implicit)</td><td>${hit < 0 ? '<b>match: deny</b>' : '<span class="muted">not read</span>'}</td><td>any address</td></tr>
      </tbody></table></div>${bitView}`;
  }
  const load = (i: number) => {
    const pr = ACL_PRESETS[i];
    ta.value = pr.acl;
    for (const [k, v] of Object.entries(pr.pkt)) { const x = f(k); if (x instanceof HTMLInputElement && x.type === 'checkbox') x.checked = !!v; else x.value = String(v); }
    btns.forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i));
    el.querySelector('.ex-acl-say')!.textContent = pr.say;
    render();
  };
  btns.forEach((b) => b.addEventListener('click', () => load(Number(b.dataset.i))));
  const touched = () => { btns.forEach((b) => b.classList.remove('on')); el.querySelector('.ex-acl-say')!.textContent = ''; render(); };
  ta.addEventListener('input', touched);
  el.querySelectorAll('[data-p]').forEach((x) => x.addEventListener('input', touched));
  load(0);
}

export const NET_WIDGETS: Record<string, (el: HTMLElement, args: string[], data: string) => void> = {
  vlantrace: vlanTraceExplorer,
  acl: aclExplorer,
};
