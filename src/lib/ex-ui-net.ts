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

/* =====================================================================
   fwrules: one rule list, three platforms, a test matrix, reorder rules
   ===================================================================== */

type Iface = 'any' | 'lan' | 'guest' | 'srv' | 'wan';
type FwRule = { action: 'accept' | 'drop' | 'reject'; iface: Iface; proto: 'any' | 'tcp' | 'udp' | 'icmp'; src: string; dst: string; port: string; state: 'any' | 'new' | 'est'; log: boolean; note: string };
type FwPkt = { name: string; iface: Exclude<Iface, 'any'>; proto: 'tcp' | 'udp' | 'icmp'; src: string; dst: string; port: number; state: 'new' | 'est'; expect: 'allow' | 'block' };
type Platform = 'pfsense' | 'mikrotik' | 'nftables';

const NETS: Record<string, string> = { lan: '10.10.10.0/24 (staff)', guest: '10.10.50.0/24 (guests)', srv: '10.10.20.0/24 (servers)', wan: 'internet' };
const R = (action: FwRule['action'], iface: Iface, proto: FwRule['proto'], src: string, dst: string, port: string, state: FwRule['state'], note: string, log = false): FwRule => ({ action, iface, proto, src, dst, port, state, log, note });
const MATRIX: FwPkt[] = [
  { name: 'staff laptop to a website', iface: 'lan', proto: 'tcp', src: '10.10.10.21', dst: '93.184.215.14', port: 443, state: 'new', expect: 'allow' },
  { name: 'staff laptop to the file server', iface: 'lan', proto: 'tcp', src: '10.10.10.21', dst: '10.10.20.5', port: 445, state: 'new', expect: 'allow' },
  { name: 'guest phone to a website', iface: 'guest', proto: 'tcp', src: '10.10.50.33', dst: '93.184.215.14', port: 443, state: 'new', expect: 'allow' },
  { name: 'guest phone to the internal DNS', iface: 'guest', proto: 'udp', src: '10.10.50.33', dst: '10.10.20.53', port: 53, state: 'new', expect: 'allow' },
  { name: 'guest phone to the file server', iface: 'guest', proto: 'tcp', src: '10.10.50.33', dst: '10.10.20.5', port: 445, state: 'new', expect: 'block' },
  { name: 'website replying to the laptop', iface: 'wan', proto: 'tcp', src: '93.184.215.14', dst: '10.10.10.21', port: 51544, state: 'est', expect: 'allow' },
  { name: 'internet scanner to the file server SSH', iface: 'wan', proto: 'tcp', src: '203.0.113.9', dst: '10.10.20.5', port: 22, state: 'new', expect: 'block' },
];
const GOOD = (): FwRule[] => [
  R('accept', 'any', 'any', 'any', 'any', '', 'est', 'replies to allowed connections'),
  R('accept', 'guest', 'udp', '10.10.50.0/24', '10.10.20.53/32', '53', 'new', 'guests may use the internal DNS'),
  R('drop', 'guest', 'any', '10.10.50.0/24', '10.10.0.0/16', '', 'any', 'guests never reach internal networks', true),
  R('accept', 'guest', 'any', '10.10.50.0/24', 'any', '', 'new', 'guests to the internet'),
  R('accept', 'lan', 'any', '10.10.10.0/24', 'any', '', 'new', 'staff to anywhere'),
  R('drop', 'any', 'any', 'any', 'any', '', 'any', 'everything else', true),
];
const FW_PRESETS: { label: string; platform: Platform; policy: 'accept' | 'drop'; rules: () => FwRule[]; say: string }[] = [
  { label: 'A working guest network', platform: 'nftables', policy: 'drop', rules: GOOD, say: 'Narrow rules first, broad ones after, a final drop. Every packet in the matrix gets the expected result.' },
  { label: 'Broad rule on top', platform: 'nftables', policy: 'drop', rules: () => { const r = GOOD(); const g = r.splice(3, 1)[0]; r.splice(1, 0, g); return r; }, say: '"Guests to the internet" was added above the guest drop. Its destination is any, which includes the internal networks.' },
  { label: 'Forgot the replies', platform: 'nftables', policy: 'drop', rules: () => GOOD().slice(1), say: 'A stateless habit on a stateful firewall: no rule lets replies back in. Requests leave, answers are dropped. Switch the platform to pfSense and see why its users would never notice.' },
  { label: 'MikroTik without a final drop', platform: 'mikrotik', policy: 'accept', rules: () => GOOD().slice(0, -1), say: 'RouterOS accepts anything that no rule in the chain matched. Remove the last drop and the internet can reach the server network.' },
];

const cidr = (c: string): Addr | null => {
  const t = c.trim().toLowerCase();
  if (!t || t === 'any') return { a: 0, w: 0xffffffff, text: 'any' };
  const m = t.match(/^([\d.]+)(?:\/(\d+))?$/);
  if (!m) return null;
  const a = ip2n(m[1]); const len = m[2] === undefined ? 32 : Number(m[2]);
  if (isNaN(a) || len > 32) return null;
  const w = len === 0 ? 0xffffffff : (2 ** (32 - len) - 1) >>> 0;
  return { a: (a & ~w) >>> 0, w, text: t };
};
const portRange = (p: string): Range | null => {
  const t = p.trim();
  if (!t || t === 'any') return ANY;
  const m = t.match(/^(\d+)(?:-(\d+))?$/);
  return m ? [Number(m[1]), Number(m[2] ?? m[1])] : null;
};
function fwMatch(r: FwRule, k: FwPkt): string | null {
  if (r.iface !== 'any' && r.iface !== k.iface) return `arrives on ${k.iface}, not ${r.iface}`;
  if (r.proto !== 'any' && r.proto !== k.proto) return `${k.proto}, not ${r.proto}`;
  const s = cidr(r.src), d = cidr(r.dst), pr = portRange(r.port);
  if (!s || !d || !pr) return 'rule has an error';
  if (!inAddr(s, ip2n(k.src))) return `source not in ${r.src}`;
  if (!inAddr(d, ip2n(k.dst))) return `destination not in ${r.dst}`;
  if (r.proto !== 'any' && r.proto !== 'icmp' && !inPort(pr, k.port)) return `port ${k.port} not ${r.port}`;
  if (r.state !== 'any' && r.state !== k.state) return r.state === 'est' ? 'not a reply' : 'not a new connection';
  return null;
}
function fwShadow(rules: FwRule[], j: number) {
  const b = rules[j];
  for (let i = 0; i < j; i++) {
    const a = rules[i];
    if (a.iface !== 'any' && a.iface !== b.iface) continue;
    if (a.proto !== 'any' && a.proto !== b.proto) continue;
    const as = cidr(a.src), bs = cidr(b.src), ad = cidr(a.dst), bd = cidr(b.dst), ap = portRange(a.port), bp = portRange(b.port);
    if (!as || !bs || !ad || !bd || !ap || !bp) continue;
    if (!covers(as, bs) || !covers(ad, bd)) continue;
    if (a.proto !== 'any' && a.proto !== 'icmp' && !coversPort(ap, bp)) continue;
    if (a.state !== 'any' && a.state !== b.state) continue;
    return i;
  }
  return -1;
}
function fwEval(rules: FwRule[], k: FwPkt, platform: Platform, policy: 'accept' | 'drop') {
  if (platform === 'pfsense' && k.state === 'est') return { verdict: 'allow' as const, by: -2, how: 'state table: a reply to a connection a rule allowed passes before any rule is read' };
  for (let i = 0; i < rules.length; i++) {
    if (platform === 'pfsense' && rules[i].state === 'est') continue; // pfSense has no such rule; the state table does it
    if (fwMatch(rules[i], k) === null) return { verdict: rules[i].action === 'accept' ? ('allow' as const) : ('block' as const), by: i, how: '' };
  }
  const def = platform === 'pfsense' ? 'drop' : platform === 'mikrotik' ? 'accept' : policy;
  return { verdict: def === 'accept' ? ('allow' as const) : ('block' as const), by: -1, how: platform === 'pfsense' ? 'default deny: pfSense blocks what no rule passed' : platform === 'mikrotik' ? 'no rule matched, and RouterOS accepts by default' : `chain policy ${policy}` };
}
function fwConfig(rules: FwRule[], platform: Platform, policy: string) {
  const lines: string[] = [];
  if (platform === 'nftables') {
    lines.push('table inet filter {', '  chain forward {', `    type filter hook forward priority 0; policy ${policy};`);
    for (const r of rules) {
      const p: string[] = [];
      if (r.iface !== 'any') p.push(`iifname "${r.iface}"`);
      if (r.src !== 'any') p.push(`ip saddr ${r.src}`);
      if (r.dst !== 'any') p.push(`ip daddr ${r.dst}`);
      if (r.proto !== 'any') p.push(r.port && r.proto !== 'icmp' ? `${r.proto} dport ${r.port}` : `meta l4proto ${r.proto}`);
      if (r.state === 'est') p.push('ct state established,related'); else if (r.state === 'new') p.push('ct state new');
      if (r.log) p.push(`log prefix "fw ${r.action}: "`);
      p.push(r.action, `comment "${r.note}"`);
      lines.push('    ' + p.join(' '));
    }
    lines.push('  }', '}');
  } else if (platform === 'mikrotik') {
    lines.push('/ip firewall filter');
    for (const r of rules) {
      const p = [`add chain=forward action=${r.action}`];
      if (r.state === 'est') p.push('connection-state=established,related'); else if (r.state === 'new') p.push('connection-state=new');
      if (r.iface !== 'any') p.push(`in-interface=${r.iface}`);
      if (r.src !== 'any') p.push(`src-address=${r.src}`);
      if (r.dst !== 'any') p.push(`dst-address=${r.dst}`);
      if (r.proto !== 'any') p.push(`protocol=${r.proto}`);
      if (r.port && r.proto !== 'any' && r.proto !== 'icmp') p.push(`dst-port=${r.port}`);
      if (r.log) p.push('log=yes');
      p.push(`comment="${r.note}"`);
      lines.push(p.join(' '));
    }
  } else {
    lines.push('Interface  #  Action  Proto  Source            Destination       Port   Description');
    const groups: Iface[] = ['any', 'lan', 'guest', 'srv', 'wan'];
    for (const g of groups) {
      rules.filter((r) => r.iface === g && r.state !== 'est' && !(r.action !== 'accept' && r.iface === 'any' && r.src === 'any' && r.dst === 'any' && r.proto === 'any')).forEach((r, n) => {
        lines.push(`${(g === 'any' ? 'Floating' : g.toUpperCase()).padEnd(10)} ${String(n + 1).padEnd(2)} ${(r.action === 'accept' ? 'pass' : r.action === 'drop' ? 'block' : 'reject').padEnd(7)} ${(r.proto === 'any' ? '*' : r.proto).padEnd(6)} ${r.src.padEnd(17)} ${r.dst.padEnd(17)} ${(r.port || '*').padEnd(6)} ${r.note}${r.log ? ' [log]' : ''}`);
      });
    }
    if (rules.some((r) => r.action !== 'accept' && r.iface === 'any' && r.src === 'any' && r.dst === 'any' && r.proto === 'any')) lines.push('(the final drop-everything rule is not written: pfSense\'s default deny does that job)');
    lines.push('(replies: handled by the state table, no rule needed)', '(no match on an interface: blocked by the default deny)');
  }
  return lines.join('\n');
}

function fwExplorer(el: HTMLElement) {
  let rules = GOOD();
  let platform: Platform = 'nftables';
  let policy: 'accept' | 'drop' = 'drop';
  el.innerHTML = `
    <div class="ex-head">Firewall rule-order tester <span class="muted">reorder or edit the rules and watch the test matrix</span></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Scenarios">${FW_PRESETS.map((p, i) => `<button type="button" data-i="${i}">${esc(p.label)}</button>`).join('')}</div>
    <p class="ex-note ex-fw-say"></p>
    <div class="ex-row">
      <div class="ex-seg ex-fw-plat" role="group" aria-label="Platform"><button type="button" data-pl="nftables">nftables</button><button type="button" data-pl="mikrotik">MikroTik</button><button type="button" data-pl="pfsense">pfSense</button></div>
      <label class="ex-field ex-fw-pol">chain policy <select><option>drop</option><option>accept</option></select></label>
    </div>
    <p class="ex-note muted">Networks: ${Object.entries(NETS).map(([k, v]) => `<code>${k}</code> ${v}`).join(', ')}.</p>
    <div class="ex-we-wrap"><table class="ex-we-tab ex-vt-cfg ex-fw-rules"><thead><tr><th>#</th><th>Action</th><th>In</th><th>Proto</th><th>Source</th><th>Destination</th><th>Port</th><th>State</th><th>Description</th><th></th></tr></thead><tbody></tbody></table></div>
    <button type="button" class="ex-fw-add">Add a rule</button>
    <div class="ex-fw-out" aria-live="polite"></div>
    <p class="ex-we-title"><b>As configured on this platform</b></p>
    <pre class="ex-out ex-fw-conf"></pre>`;
  const tbody = el.querySelector<HTMLElement>('.ex-fw-rules tbody')!;
  const presetBtns = [...el.querySelectorAll<HTMLButtonElement>('.ex-presets [data-i]')];
  const polSel = el.querySelector<HTMLSelectElement>('.ex-fw-pol select')!;
  const sel = (k: string, v: string, opts: [string, string][]) => `<select data-f="${k}">${opts.map(([o, l]) => `<option value="${o}"${o === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  const edited = () => { presetBtns.forEach((b) => b.classList.remove('on')); el.querySelector('.ex-fw-say')!.textContent = ''; };
  function table() {
    tbody.innerHTML = rules.map((r, i) => `<tr data-r="${i}">
      <td>${i + 1}</td>
      <td>${sel('action', r.action, [['accept', 'accept'], ['drop', 'drop'], ['reject', 'reject']])}</td>
      <td>${sel('iface', r.iface, [['any', 'any'], ['lan', 'lan'], ['guest', 'guest'], ['srv', 'srv'], ['wan', 'wan']])}</td>
      <td>${sel('proto', r.proto, [['any', 'any'], ['tcp', 'tcp'], ['udp', 'udp'], ['icmp', 'icmp']])}</td>
      <td><input type="text" data-f="src" value="${esc(r.src)}" aria-label="rule ${i + 1} source"></td>
      <td><input type="text" data-f="dst" value="${esc(r.dst)}" aria-label="rule ${i + 1} destination"></td>
      <td><input type="text" data-f="port" value="${esc(r.port)}" placeholder="any" ${r.proto === 'tcp' || r.proto === 'udp' ? '' : 'disabled'} aria-label="rule ${i + 1} port"></td>
      <td>${sel('state', r.state, [['any', 'any'], ['new', 'new'], ['est', 'reply']])}</td>
      <td class="ex-fw-note">${esc(r.note)}</td>
      <td class="ex-fw-move"><button type="button" data-m="-1" aria-label="move rule ${i + 1} up" ${i ? '' : 'disabled'}>up</button><button type="button" data-m="1" aria-label="move rule ${i + 1} down" ${i < rules.length - 1 ? '' : 'disabled'}>down</button><button type="button" data-m="x" aria-label="delete rule ${i + 1}">${ico('close')}</button></td></tr>`).join('');
    tbody.querySelectorAll<HTMLElement>('tr').forEach((tr) => {
      const i = Number(tr.dataset.r);
      tr.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-f]').forEach((x) => x.addEventListener('change', () => {
        (rules[i] as any)[x.dataset.f!] = x.value.trim() || (x.dataset.f === 'port' ? '' : 'any');
        edited(); if (x.dataset.f === 'proto') table(); render();
      }));
      tr.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.m === 'x') rules.splice(i, 1);
        else { const j = i + Number(b.dataset.m); [rules[i], rules[j]] = [rules[j], rules[i]]; }
        edited(); table(); render();
      }));
    });
  }
  function render() {
    el.querySelectorAll<HTMLButtonElement>('.ex-fw-plat button').forEach((b) => b.classList.toggle('on', b.dataset.pl === platform));
    el.querySelector<HTMLElement>('.ex-fw-pol')!.hidden = platform !== 'nftables';
    polSel.value = policy;
    const bad = rules.map((r, i) => (!cidr(r.src) || !cidr(r.dst) || !portRange(r.port) ? i : -1)).filter((i) => i >= 0);
    const res = MATRIX.map((k) => ({ k, ...fwEval(rules, k, platform, policy) }));
    const wrong = res.filter((r) => r.verdict !== r.k.expect);
    const flags: { level: string; text: string }[] = [];
    flags.push(wrong.length ? { level: 'bad', text: `${wrong.length} of ${MATRIX.length} test packets get the wrong result: ${wrong.map((w) => esc(w.k.name)).join('; ')}.` } : { level: 'ok', text: `All ${MATRIX.length} test packets get the expected result. This matrix is how you check a rule change: not with one ping.` });
    bad.forEach((i) => flags.push({ level: 'bad', text: `Rule ${i + 1} has an address or port this tester cannot read (use any, 10.10.50.0/24, a single address, 443 or 1000-2000).` }));
    rules.forEach((_, j) => { const i = fwShadow(rules, j); if (i >= 0 && !(platform === 'pfsense' && rules[i].state === 'est')) flags.push({ level: 'warn', text: `Rule ${j + 1} ("${esc(rules[j].note)}") can never match: rule ${i + 1} above it catches all of its traffic.` }); });
    if (platform === 'mikrotik' && !rules.some((r) => r.action !== 'accept' && r.iface === 'any' && r.src === 'any' && r.dst === 'any' && r.proto === 'any' && r.state === 'any')) flags.push({ level: 'warn', text: 'No final drop rule: RouterOS accepts whatever the chain did not match. Add one at the end.' });
    if (platform === 'nftables' && policy === 'accept') flags.push({ level: 'warn', text: 'Chain policy accept: anything no rule matches passes. With policy drop, a forgotten rule fails closed instead.' });
    if (platform === 'pfsense') flags.push({ level: 'ok', text: 'pfSense keeps a state table: replies to allowed connections pass automatically, so it has no "reply" rule (rules marked reply are ignored here). Rules are grouped by the interface where traffic arrives.' });
    el.querySelector('.ex-fw-out')!.innerHTML = `<ul class="ex-we-flags">${flags.map((x) => `<li class="${x.level}"><b>${ico(x.level === 'bad' ? 'close' : x.level === 'warn' ? 'priority' : 'circle')}</b> ${x.text}</li>`).join('')}</ul>
      <div class="ex-we-wrap"><table class="ex-we-tab"><thead><tr><th>Test packet</th><th>Expected</th><th>Result</th><th>Decided by</th></tr></thead><tbody>
      ${res.map((r) => `<tr class="ex-lv-${r.verdict === r.k.expect ? 'ok' : 'bad'}"><td>${esc(r.k.name)}<br><span class="muted"><code>${r.k.iface}</code> ${r.k.proto} ${r.k.src} &rarr; ${r.k.dst}:${r.k.port}${r.k.state === 'est' ? ' (reply)' : ''}</span></td><td>${r.k.expect}</td><td><b>${r.verdict}</b></td><td>${r.by >= 0 ? `rule ${r.by + 1}: ${esc(rules[r.by].note)}` : esc(r.how)}</td></tr>`).join('')}
      </tbody></table></div>`;
    el.querySelector('.ex-fw-conf')!.textContent = fwConfig(rules, platform, policy);
  }
  const load = (i: number) => {
    const pr = FW_PRESETS[i];
    rules = pr.rules(); platform = pr.platform; policy = pr.policy;
    presetBtns.forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i));
    el.querySelector('.ex-fw-say')!.textContent = pr.say;
    table(); render();
  };
  presetBtns.forEach((b) => b.addEventListener('click', () => load(Number(b.dataset.i))));
  el.querySelectorAll<HTMLButtonElement>('.ex-fw-plat button').forEach((b) => b.addEventListener('click', () => { platform = b.dataset.pl as Platform; render(); }));
  polSel.addEventListener('change', () => { policy = polSel.value as 'accept' | 'drop'; edited(); render(); });
  el.querySelector('.ex-fw-add')!.addEventListener('click', () => { rules.push(R('accept', 'lan', 'tcp', 'any', 'any', '', 'new', 'new rule')); edited(); table(); render(); });
  load(0);
}

/* =====================================================================
   ospf: SPF (Dijkstra) step by step, cost, reference bandwidth, ECMP
   ===================================================================== */

type OLink = { a: number; b: number; bw: number; cost: string; up: boolean };
const OPOS: Record<number, [number, number]> = { 1: [70, 40], 2: [70, 190], 3: [300, 40], 4: [300, 190], 5: [510, 115] };
const BWS: [number, string][] = [[100, '100M'], [1000, '1G'], [10000, '10G'], [40000, '40G'], [100000, '100G']];
const LAN_BW = 10000;
const OL = (a: number, b: number, bw: number, cost = ''): OLink => ({ a, b, bw, cost, up: true });
const OSPF_PRESETS: { label: string; ref: number; src: number; dst: number; links: () => OLink[]; say: string }[] = [
  { label: 'The lab triangle', ref: 100000, src: 2, dst: 3, links: () => [OL(1, 2, 10000), OL(1, 3, 10000), OL(2, 3, 10000, '50')],
    say: 'The routers from lab/ospf: 10 Gbit/s links cost 10 with FRR\'s 100 Gbit/s reference, and r2-r3 is set to 50. r2 reaches r3\'s LAN through r1.' },
  { label: 'A link fails', ref: 100000, src: 2, dst: 3, links: () => { const l = [OL(1, 2, 10000), OL(1, 3, 10000), OL(2, 3, 10000, '50')]; l[0].up = false; return l; },
    say: 'r1-r2 is down. SPF runs again and the expensive direct link, the backup all along, carries the traffic.' },
  { label: 'Default reference bandwidth', ref: 100, src: 1, dst: 5, links: () => [OL(1, 3, 100), OL(3, 5, 100), OL(1, 2, 10000), OL(2, 4, 10000), OL(4, 5, 10000)],
    say: 'Cisco\'s default reference is 100 Mbit/s, so a 100 Mbit/s link and a 10 Gbit/s link both cost 1. OSPF picks the path with fewer hops: the slow one. Switch the reference to 100 Gbit/s.' },
  { label: 'Equal-cost paths', ref: 100000, src: 1, dst: 4, links: () => [OL(1, 2, 10000), OL(2, 4, 10000), OL(1, 3, 10000), OL(3, 4, 10000), OL(3, 5, 10000), OL(4, 5, 10000)],
    say: 'Two paths with the same total cost: OSPF installs both next hops and spreads flows across them (ECMP). Give one link a manual cost to steer the traffic.' },
];

function spf(links: OLink[], ref: number, src: number) {
  const autoCost = (bw: number) => Math.max(1, Math.floor(ref / bw));
  const cost = (l: OLink) => (/^\d+$/.test(l.cost.trim()) && Number(l.cost) > 0 ? Math.min(65535, Number(l.cost)) : autoCost(l.bw));
  const nodes = [...new Set(links.flatMap((l) => [l.a, l.b]).concat(src))].sort();
  const dist: Record<number, number> = {}; const prev: Record<number, number[]> = {};
  nodes.forEach((n) => { dist[n] = Infinity; prev[n] = []; });
  dist[src] = 0;
  const done = new Set<number>(); const steps: string[] = [];
  while (done.size < nodes.length) {
    const open = nodes.filter((n) => !done.has(n) && dist[n] < Infinity);
    if (!open.length) break;
    const u = open.reduce((x, y) => (dist[y] < dist[x] ? y : x));
    done.add(u);
    const upd: string[] = [];
    for (const l of links) {
      if (!l.up || (l.a !== u && l.b !== u)) continue;
      const v = l.a === u ? l.b : l.a;
      if (done.has(v)) continue;
      const nd = dist[u] + cost(l);
      if (nd < dist[v]) { upd.push(`r${v}: ${dist[v] === Infinity ? 'unknown' : dist[v]} &rarr; ${nd}`); dist[v] = nd; prev[v] = [u]; }
      else if (nd === dist[v]) { upd.push(`r${v}: ${nd} again, a second equal path`); prev[v].push(u); }
      else upd.push(`r${v}: ${nd} is worse than ${dist[v]}, ignored`);
    }
    steps.push(`<b>r${u}</b> is closest of the open routers (${dist[u]}): it is now final. ${upd.length ? 'Through it: ' + upd.join('; ') + '.' : 'No neighbours left to improve.'}`);
  }
  // all equal-cost paths to a node
  const paths = (n: number): number[][] => (n === src ? [[src]] : prev[n].flatMap((p) => paths(p).map((x) => [...x, n])));
  return { dist, paths, cost, autoCost, lanCost: autoCost(LAN_BW), steps };
}

function ospfExplorer(el: HTMLElement) {
  let links: OLink[] = []; let ref = 100000; let src = 2; let dst = 3;
  el.innerHTML = `
    <div class="ex-head">OSPF path chooser <span class="muted">change bandwidths, costs and the reference, take links down, and watch SPF choose</span></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Scenarios">${OSPF_PRESETS.map((p, i) => `<button type="button" data-i="${i}">${esc(p.label)}</button>`).join('')}</div>
    <p class="ex-note ex-os-say"></p>
    <div class="ex-row">
      <label class="ex-field">from <select data-o="src">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}">r${n}</option>`).join('')}</select></label>
      <label class="ex-field">to the LAN of <select data-o="dst">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}">r${n} (192.168.${n}.0/24)</option>`).join('')}</select></label>
      <label class="ex-field">reference bandwidth <select data-o="ref"><option value="100">100 Mbit/s (Cisco default)</option><option value="10000">10 Gbit/s</option><option value="100000">100 Gbit/s (FRR default)</option></select></label>
    </div>
    <svg class="ex-vt-svg ex-os-svg" viewBox="0 0 580 230" role="img" aria-label="OSPF topology"></svg>
    <div class="ex-os-out" aria-live="polite"></div>
    <div class="ex-we-wrap"><table class="ex-we-tab ex-vt-cfg"><thead><tr><th>Link</th><th>Up</th><th>Bandwidth</th><th>Manual cost</th><th>Cost used</th></tr></thead><tbody class="ex-os-links"></tbody></table></div>
    <p class="ex-step-h">SPF on r<span class="ex-os-me"></span>, step by step</p>
    <ol class="ex-os-steps"></ol>
    <p class="ex-note muted">Every router runs this on the same map. Costs here are the same in both directions; on real routers each side sets its own interface cost, and each router's LAN interface adds its cost at the end (10 Gbit/s here).</p>`;
  const o = (k: string) => el.querySelector<HTMLSelectElement>(`[data-o="${k}"]`)!;
  const btns = [...el.querySelectorAll<HTMLButtonElement>('.ex-presets [data-i]')];
  const edited = () => { btns.forEach((b) => b.classList.remove('on')); el.querySelector('.ex-os-say')!.textContent = ''; };
  function linkTable() {
    const r = spf(links, ref, src);
    el.querySelector('.ex-os-links')!.innerHTML = links.map((l, i) => `<tr data-l="${i}"><td><code>r${l.a} - r${l.b}</code></td>
      <td><input type="checkbox" data-k="up" ${l.up ? 'checked' : ''} aria-label="r${l.a}-r${l.b} up"></td>
      <td><select data-k="bw">${BWS.map(([v, t]) => `<option value="${v}"${v === l.bw ? ' selected' : ''}>${t}</option>`).join('')}</select></td>
      <td><input type="text" data-k="cost" value="${esc(l.cost)}" placeholder="auto" aria-label="r${l.a}-r${l.b} manual cost"></td>
      <td class="ex-os-c">${r.cost(l)}</td></tr>`).join('');
    el.querySelectorAll<HTMLElement>('.ex-os-links tr').forEach((tr) => {
      const l = links[Number(tr.dataset.l)];
      tr.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((x) => x.addEventListener(x.dataset.k === 'cost' ? 'input' : 'change', () => {
        if (x.dataset.k === 'up') l.up = (x as HTMLInputElement).checked; else if (x.dataset.k === 'bw') l.bw = Number(x.value); else l.cost = x.value;
        edited(); render();
      }));
    });
  }
  function render() {
    o('src').value = String(src); o('dst').value = String(dst); o('ref').value = String(ref);
    const r = spf(links, ref, src);
    el.querySelectorAll<HTMLElement>('.ex-os-links tr').forEach((tr) => { tr.querySelector('.ex-os-c')!.textContent = String(r.cost(links[Number(tr.dataset.l)])); });
    const reach = r.dist[dst] !== undefined && r.dist[dst] < Infinity;
    const ps = reach ? r.paths(dst) : [];
    const onPath = new Set(ps.flatMap((p) => p.slice(1).map((n, i) => [Math.min(n, p[i]), Math.max(n, p[i])].join('-'))));
    const used = new Set(links.flatMap((l) => [l.a, l.b]).concat(src, dst));
    el.querySelector('.ex-os-svg')!.innerHTML = links.map((l) => {
      const [x1, y1] = OPOS[l.a], [x2, y2] = OPOS[l.b]; const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${!l.up ? 'os-down' : onPath.has(`${l.a}-${l.b}`) ? 'vt-on' : ''}"/>
        <rect x="${mx - 17}" y="${my - 9}" width="34" height="16" rx="4" class="os-cost"/><text x="${mx}" y="${my + 3}" class="${l.up ? '' : 'vt-sub'}">${l.up ? r.cost(l) : 'down'}</text>`;
    }).join('') + [...used].map((n) => { const [x, y] = OPOS[n]; return `<g class="vt-sw${n === src || n === dst ? ' os-end' : ''}"><rect x="${x - 34}" y="${y - 16}" width="68" height="32" rx="6"/><text x="${x}" y="${y - 1}">r${n}</text><text x="${x}" y="${y + 10}" class="vt-sub">${r.dist[n] === undefined || r.dist[n] === Infinity ? 'unreachable' : `distance ${r.dist[n]}`}</text></g>`; }).join('');
    const flags: { level: string; text: string }[] = [];
    if (src === dst) flags.push({ level: 'ok', text: `192.168.${dst}.0/24 is r${dst}'s own LAN: a connected route, no OSPF needed.` });
    else if (!reach) flags.push({ level: 'bad', text: `r${dst} is unreachable from r${src}: no path of working links. OSPF removes the route and traffic to 192.168.${dst}.0/24 follows a default route, or is dropped.` });
    else {
      const total = r.dist[dst] + r.lanCost;
      flags.push({ level: 'ok', text: `Best cost to 192.168.${dst}.0/24 is <b>${total}</b> (${r.dist[dst]} to reach r${dst}, plus ${r.lanCost} for its LAN interface). ${ps.length > 1 ? `<b>${ps.length} equal-cost paths</b>: ${ps.map((p) => p.map((n) => 'r' + n).join(' &rarr; ')).join(' and ')}. Both next hops are installed and flows are spread between them (ECMP).` : `Path: ${ps[0].map((n) => 'r' + n).join(' &rarr; ')}.`}` });
      const slow = links.filter((l) => l.up && onPath.has(`${l.a}-${l.b}`) && l.bw < Math.max(...links.filter((x) => x.up).map((x) => x.bw)));
      const flat = links.some((l) => l.up && l.bw > ref);
      if (flat) flags.push({ level: 'warn', text: `Links faster than the ${ref >= 1000 ? ref / 1000 + ' Gbit/s' : ref + ' Mbit/s'} reference all get cost 1, so OSPF cannot tell them apart and counts hops instead.${slow.length ? ` The chosen path uses a slower ${BWS.find(([v]) => v === slow[0].bw)![1]} link.` : ''} Set the same higher reference on every router (<code>auto-cost reference-bandwidth 100000</code>).` });
      const nh = [...new Set(ps.map((p) => p[1]))];
      const route = nh.map((h, i) => `${i ? '  ' : 'O>* '}${i ? ' '.repeat(`192.168.${dst}.0/24 [110/${total}]`.length) : `192.168.${dst}.0/24 [110/${total}]`} via 10.0.${Math.min(src, h)}${Math.max(src, h)}.${h}, to-r${h}, weight 1`).join('\n');
      flags.push({ level: '', text: `The route r${src} installs, as <code>show ip route ospf</code> shows it:<pre class="ex-out">${route}</pre>` });
    }
    el.querySelector('.ex-os-out')!.innerHTML = `<ul class="ex-we-flags">${flags.map((x) => `<li class="${x.level}"><b>${ico(x.level === 'bad' ? 'close' : x.level === 'warn' ? 'priority' : x.level === 'ok' ? 'check' : 'circle')}</b> <span>${x.text}</span></li>`).join('')}</ul>`;
    el.querySelector('.ex-os-me')!.textContent = String(src);
    el.querySelector('.ex-os-steps')!.innerHTML = r.steps.map((t) => `<li>${t}</li>`).join('');
  }
  const load = (i: number) => {
    const pr = OSPF_PRESETS[i];
    links = pr.links(); ref = pr.ref; src = pr.src; dst = pr.dst;
    btns.forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i));
    el.querySelector('.ex-os-say')!.textContent = pr.say;
    linkTable(); render();
  };
  btns.forEach((b) => b.addEventListener('click', () => load(Number(b.dataset.i))));
  o('src').addEventListener('change', () => { src = Number(o('src').value); edited(); render(); });
  o('dst').addEventListener('change', () => { dst = Number(o('dst').value); edited(); render(); });
  o('ref').addEventListener('change', () => { ref = Number(o('ref').value); edited(); render(); });
  load(0);
}

/* =====================================================================
   wifiplan: floor plan, APs, walls, signal heatmap, channel conflicts,
   Wi-Fi 5/6/6E/7, 6 GHz, wide channels, rate estimate, MLO
   ===================================================================== */

type Band = '2.4' | '5' | '6';
type Gen = 5 | 6 | 66 | 7; // 66 = Wi-Fi 6E
type Radio = { on: boolean; ch: number; width: number; power: number };
type WAp = { name: string; x: number; y: number; gen: Gen; r24: Radio; r5: Radio; r6: Radio };
type Wall = { x1: number; y1: number; x2: number; y2: number; loss: number; kind: string };
const FW = 40, FH = 20, SC = 14; // metres, svg units per metre
const GEN_NAME: Record<Gen, string> = { 5: 'Wi-Fi 5', 6: 'Wi-Fi 6', 66: 'Wi-Fi 6E', 7: 'Wi-Fi 7' };
const RK: Record<Band, 'r24' | 'r5' | 'r6'> = { '2.4': 'r24', '5': 'r5', '6': 'r6' };
const R24 = (ch: number, power = 14, on = true): Radio => ({ on, ch, width: 20, power });
const R5 = (ch: number, width = 20, power = 17, on = true): Radio => ({ on, ch, width, power });
const R6 = (ch: number, width = 80, power = 17, on = true): Radio => ({ on, ch, width, power });
const AP = (name: string, x: number, y: number, r24: Radio, r5: Radio, gen: Gen = 6, r6: Radio = R6(37, 80, 17, false)): WAp => ({ name, x, y, gen, r24, r5, r6 });
const OFFICE_WALLS = (): Wall[] => [
  { x1: 14, y1: 0, x2: 14, y2: 8, loss: 5, kind: 'drywall' }, { x1: 14, y1: 12, x2: 14, y2: 20, loss: 5, kind: 'drywall' },
  { x1: 26, y1: 0, x2: 26, y2: 8, loss: 5, kind: 'drywall' }, { x1: 26, y1: 12, x2: 26, y2: 20, loss: 5, kind: 'drywall' },
];
const CONCRETE = (): Wall[] => [{ x1: 20, y1: 0, x2: 20, y2: 15, loss: 15, kind: 'concrete' }, { x1: 20, y1: 15, x2: 20, y2: 17, loss: 4, kind: 'drywall' }, { x1: 20, y1: 17, x2: 20, y2: 20, loss: 15, kind: 'concrete' }];
const WIFI_PRESETS: { label: string; band: Band; client: Gen; aps: () => WAp[]; walls: () => Wall[]; say: string }[] = [
  { label: 'One AP in the corner', band: '5', client: 6, walls: OFFICE_WALLS, aps: () => [AP('ap1', 3, 3, R24(1, 20), R5(36, 20, 23), 5)],
    say: 'One older Wi-Fi 5 AP at full power, placed where the internet line comes in. Strong near it, too weak at the far end of a 40 m office.' },
  { label: 'Three APs on channel 6', band: '2.4', client: 6, walls: OFFICE_WALLS, aps: () => [AP('ap1', 7, 10, R24(6), R5(36)), AP('ap2', 20, 10, R24(6), R5(44)), AP('ap3', 33, 10, R24(6), R5(149))],
    say: 'Coverage is fine, but all three 2.4 GHz radios use channel 6 and hear each other: they take turns, so the office gets the airtime of one AP.' },
  { label: 'A 1, 6, 11 plan', band: '2.4', client: 6, walls: OFFICE_WALLS, aps: () => [AP('ap1', 7, 10, R24(1), R5(36)), AP('ap2', 20, 10, R24(6), R5(44)), AP('ap3', 33, 10, R24(11), R5(149))],
    say: 'Neighbours on 1, 6 and 11, the only non-overlapping 2.4 GHz channels, and different non-DFS 5 GHz channels. Try channel 3 on ap2 to see overlap.' },
  { label: 'Wide 5 GHz channels', band: '5', client: 6, walls: OFFICE_WALLS, aps: () => [AP('ap1', 5, 5, R24(1), R5(36, 80)), AP('ap2', 5, 15, R24(6), R5(44, 80)), AP('ap3', 35, 5, R24(11), R5(149, 80)), AP('ap4', 35, 15, R24(1), R5(157, 80))],
    say: 'Four APs at 80 MHz. Channels 36 and 44 look different but sit in the same 80 MHz block (36-48), and so do 149 and 157. Narrow them to 40 or 20 MHz.' },
  { label: 'A concrete wall', band: '5', client: 6, walls: CONCRETE, aps: () => [AP('ap1', 10, 10, R24(1), R5(36)), AP('ap2', 30, 10, R24(6, 14, false), R5(36))],
    say: 'A concrete wall costs about 15 dB, so APs on its two sides barely hear each other: the same 5 GHz channel is fine here, with some overlap only near the door. ap2 also has 2.4 GHz off, as is common in dense areas.' },
  { label: 'Wi-Fi 7 at 320 MHz', band: '6', client: 7, walls: OFFICE_WALLS, aps: () => [AP('ap1', 7, 10, R24(1), R5(36, 40), 7, R6(1, 320)), AP('ap2', 20, 10, R24(6), R5(44, 40), 7, R6(33, 320)), AP('ap3', 33, 10, R24(11), R5(149, 40), 7, R6(65, 320))],
    say: 'Three Wi-Fi 7 APs at 320 MHz on 6 GHz. ap1 and ap2 share the only 320 MHz block Europe has (channels 1 to 93), and ap3 sits above 93, which only the US allows. Try 80 MHz on channels 5, 21 and 37, then click next to an AP and far from it to compare speeds.' },
  { label: 'Old client, new AP', band: '5', client: 5, walls: OFFICE_WALLS, aps: () => [AP('ap1', 10, 10, R24(1), R5(36, 80), 7, R6(5, 160)), AP('ap2', 30, 10, R24(6), R5(149, 80), 7, R6(37, 160))],
    say: 'Wi-Fi 7 APs, but the client is a Wi-Fi 5 laptop: it cannot see 6 GHz and stops at 256-QAM. Click the plan, then switch the client to Wi-Fi 7 and click again.' },
];

const DFS = (ch: number) => ch >= 52 && ch <= 144;
const CH5 = [36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 149, 153, 157, 161, 165];
const CH6 = Array.from({ length: 59 }, (_, i) => 1 + i * 4); // 1, 5, ... 233
const PSC = (ch: number) => (ch - 5) % 16 === 0; // preferred scanning channels
const block = (band: Band, ch: number, width: number): [number, number] => {
  if (width === 20 || band === '2.4') return [ch, ch];
  const span = (width / 20) * 4; // a 20 MHz channel is 4 channel numbers wide
  const base = band === '6' ? 1 : ch >= 149 ? 149 : 36;
  const start = base + Math.floor((ch - base) / span) * span;
  return [start, start + span - 4];
};
const overlap = (band: Band, a: Radio, b: Radio) => {
  if (band === '2.4') return Math.abs(a.ch - b.ch) < 5 ? (a.ch === b.ch ? 'same' : 'overlap') : '';
  const [a1, a2] = block(band, a.ch, a.width), [b1, b2] = block(band, b.ch, b.width);
  if (a1 > b2 || b1 > a2) return '';
  return a1 === b1 && a2 === b2 && a.ch === b.ch ? 'same' : 'overlap'; // same block but another primary channel still interferes
};
const maxWidth = (gen: Gen, band: Band) => (band === '2.4' ? 20 : band === '5' ? 160 : gen === 7 ? 320 : 160);
const hasBand = (gen: Gen, band: Band) => band !== '6' || gen === 66 || gen === 7;
function segCross(ax: number, ay: number, bx: number, by: number, w: Wall) {
  const d = (bx - ax) * (w.y2 - w.y1) - (by - ay) * (w.x2 - w.x1);
  if (d === 0) return false;
  const t = ((w.x1 - ax) * (w.y2 - w.y1) - (w.y1 - ay) * (w.x2 - w.x1)) / d;
  const u = ((w.x1 - ax) * (by - ay) - (w.y1 - ay) * (bx - ax)) / d;
  return t > 0 && t < 1 && u >= 0 && u <= 1;
}
const PL1: Record<Band, number> = { '2.4': 40, '5': 46.4, '6': 48 }; // free-space loss at 1 m
const WALLX: Record<Band, number> = { '2.4': 1, '5': 1.3, '6': 1.45 };
function rssi(ap: WAp, band: Band, x: number, y: number, walls: Wall[]) {
  const r = ap[RK[band]];
  const d = Math.max(1, Math.hypot(x - ap.x, y - ap.y));
  const wl = walls.reduce((s, w) => s + (segCross(ap.x, ap.y, x, y, w) ? w.loss * WALLX[band] : 0), 0);
  return r.power + 3 - PL1[band] - 30 * Math.log10(d) - wl; // 3 dBi antenna, indoor exponent 3
}
const live = (a: WAp, band: Band) => a[RK[band]].on && hasBand(a.gen, band);
const HEAR = -82; // a radio defers to any same-channel signal above roughly this
// Data rate per spatial stream at 20 MHz, 0.8 us guard interval (802.11ax/be), and the SNR each MCS needs (approximate)
const MCS = [
  { q: 'BPSK 1/2', r: 8.6, snr: 5 }, { q: 'QPSK 1/2', r: 17.2, snr: 8 }, { q: 'QPSK 3/4', r: 25.8, snr: 11 }, { q: '16-QAM 1/2', r: 34.4, snr: 14 },
  { q: '16-QAM 3/4', r: 51.6, snr: 17 }, { q: '64-QAM 2/3', r: 68.8, snr: 21 }, { q: '64-QAM 3/4', r: 77.4, snr: 23 }, { q: '64-QAM 5/6', r: 86.0, snr: 25 },
  { q: '256-QAM 3/4', r: 103.2, snr: 29 }, { q: '256-QAM 5/6', r: 114.7, snr: 31 }, { q: '1024-QAM 3/4', r: 129.0, snr: 34 }, { q: '1024-QAM 5/6', r: 143.4, snr: 36 },
  { q: '4096-QAM 3/4', r: 154.9, snr: 39 }, { q: '4096-QAM 5/6', r: 172.1, snr: 41 },
];
const WIDTH_X: Record<number, number> = { 20: 1, 40: 2, 80: 4.19, 160: 8.38, 320: 16.75 };
const maxMcs = (g: Gen) => (g === 5 ? 9 : g === 7 ? 13 : 11);
const minGen = (a: Gen, b: Gen): Gen => { const o: Gen[] = [5, 6, 66, 7]; return o[Math.min(o.indexOf(a), o.indexOf(b))]; };
function rateAt(sig: number, band: Band, width: number, gen: Gen) {
  const noise = -95 + 10 * Math.log10(width / 20) + (band === '2.4' ? 5 : 0); // wider channel, more noise; 2.4 GHz is busier
  const snr = sig - noise;
  let m = -1;
  for (let i = 0; i <= maxMcs(gen); i++) if (snr >= MCS[i].snr) m = i;
  const tones = gen === 5 ? 0.9 : 1; // Wi-Fi 5 carries fewer data subcarriers: 867 instead of 961 Mbit/s at 80 MHz
  return { noise: Math.round(noise), snr: Math.round(snr), mcs: m, mbps: m < 0 ? 0 : Math.round(MCS[m].r * WIDTH_X[width] * 2 * tones) };
}

function wifiExplorer(el: HTMLElement) {
  let aps: WAp[] = []; let walls: Wall[] = []; let band: Band = '5'; let client: Gen = 6;
  let view: 'signal' | 'conflict' = 'signal'; let probe: [number, number] | null = null;
  el.innerHTML = `
    <div class="ex-head">Wi-Fi coverage and channel planner <span class="muted">drag the access points, change channels, width and power, read the map</span></div>
    <div class="ex-seg ex-presets" role="group" aria-label="Scenarios">${WIFI_PRESETS.map((p, i) => `<button type="button" data-i="${i}">${esc(p.label)}</button>`).join('')}</div>
    <p class="ex-note ex-wf-say"></p>
    <div class="ex-row">
      <div class="ex-seg ex-wf-band" role="group" aria-label="Band"><button type="button" data-b="2.4">2.4 GHz</button><button type="button" data-b="5">5 GHz</button><button type="button" data-b="6">6 GHz</button></div>
      <div class="ex-seg ex-wf-view" role="group" aria-label="View"><button type="button" data-v="signal">signal</button><button type="button" data-v="conflict">channel conflicts</button></div>
      <label class="ex-field">client <select class="ex-wf-client">${([5, 6, 66, 7] as Gen[]).map((g) => `<option value="${g}">${GEN_NAME[g]} laptop</option>`).join('')}</select></label>
    </div>
    <svg class="ex-wf-svg" viewBox="0 0 ${FW * SC} ${FH * SC}" role="img" aria-label="Office floor plan, ${FW} by ${FH} metres, with signal strength"></svg>
    <div class="ex-wf-legend"></div>
    <div class="ex-wf-out" aria-live="polite"></div>
    <div class="ex-we-wrap"><table class="ex-we-tab ex-vt-cfg ex-wf-aps"><thead><tr><th>AP</th><th>standard</th><th data-b="2.4">2.4 GHz on</th><th data-b="2.4">channel</th><th data-b="2.4">power</th><th data-b="5">5 GHz on</th><th data-b="5">channel</th><th data-b="5">width</th><th data-b="5">power</th><th data-b="6">6 GHz on</th><th data-b="6">channel</th><th data-b="6">width</th><th data-b="6">power</th></tr></thead><tbody></tbody></table></div>
    <p class="ex-note muted">A rough model: ${FW} x ${FH} m office, signal = power + 3 dBi antenna - path loss (exponent 3) - walls (drywall about 5 dB, concrete about 15 dB, more at higher frequencies). Speeds are PHY rates for 2 spatial streams; real throughput is roughly half. Click the plan to read one spot. Real buildings differ, so a site survey after installation has the last word.</p>`;
  const svg = el.querySelector<SVGSVGElement>('.ex-wf-svg')!;
  const tbody = el.querySelector<HTMLElement>('.ex-wf-aps tbody')!;
  const clientSel = el.querySelector<HTMLSelectElement>('.ex-wf-client')!;
  const btns = [...el.querySelectorAll<HTMLButtonElement>('.ex-presets [data-i]')];
  const edited = () => { btns.forEach((b) => b.classList.remove('on')); el.querySelector('.ex-wf-say')!.textContent = ''; };
  const radio = (a: WAp, b: Band = band) => a[RK[b]];
  const level = (v: number) => (v >= -50 ? 4 : v >= -67 ? 3 : v >= -75 ? 2 : v >= -80 ? 1 : 0);
  const chLabel = (b: Band, r: Radio) => `ch ${r.ch}${b !== '2.4' && r.width > 20 ? '/' + r.width : ''}`;
  function table() {
    const opt = (v: number, list: number[], fmt = (x: number) => String(x)) => list.map((x) => `<option value="${x}"${x === v ? ' selected' : ''}>${fmt(x)}</option>`).join('');
    tbody.innerHTML = aps.map((a, i) => {
      const six = hasBand(a.gen, '6');
      return `<tr data-a="${i}"><td><b>${esc(a.name)}</b></td>
      <td><select data-k="gen">${([5, 6, 66, 7] as Gen[]).map((g) => `<option value="${g}"${g === a.gen ? ' selected' : ''}>${GEN_NAME[g]}</option>`).join('')}</select></td>
      <td data-b="2.4"><input type="checkbox" data-k="r24.on" ${a.r24.on ? 'checked' : ''} aria-label="${a.name} 2.4 GHz on"></td>
      <td data-b="2.4"><select data-k="r24.ch">${opt(a.r24.ch, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])}</select></td>
      <td data-b="2.4"><select data-k="r24.power">${opt(a.r24.power, [5, 8, 11, 14, 17, 20], (x) => x + ' dBm')}</select></td>
      <td data-b="5"><input type="checkbox" data-k="r5.on" ${a.r5.on ? 'checked' : ''} aria-label="${a.name} 5 GHz on"></td>
      <td data-b="5"><select data-k="r5.ch">${opt(a.r5.ch, CH5, (x) => x + (DFS(x) ? ' DFS' : ''))}</select></td>
      <td data-b="5"><select data-k="r5.width">${opt(a.r5.width, [20, 40, 80, 160].filter((w) => w <= maxWidth(a.gen, '5')))}</select></td>
      <td data-b="5"><select data-k="r5.power">${opt(a.r5.power, [8, 11, 14, 17, 20, 23], (x) => x + ' dBm')}</select></td>
      <td data-b="6"><input type="checkbox" data-k="r6.on" ${a.r6.on && six ? 'checked' : ''} ${six ? '' : 'disabled'} aria-label="${a.name} 6 GHz on"></td>
      <td data-b="6"><select data-k="r6.ch" ${six ? '' : 'disabled'}>${opt(a.r6.ch, CH6, (x) => x + (x > 93 ? ' US' : PSC(x) ? ' PSC' : ''))}</select></td>
      <td data-b="6"><select data-k="r6.width" ${six ? '' : 'disabled'}>${opt(a.r6.width, [20, 40, 80, 160, 320].filter((w) => w <= maxWidth(a.gen, '6')))}</select></td>
      <td data-b="6"><select data-k="r6.power" ${six ? '' : 'disabled'}>${opt(a.r6.power, [8, 11, 14, 17, 20], (x) => x + ' dBm')}</select></td></tr>`;
    }).join('');
    tbody.querySelectorAll<HTMLElement>('tr').forEach((tr) => {
      const a = aps[Number(tr.dataset.a)];
      tr.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((x) => x.addEventListener('change', () => {
        if (x.dataset.k === 'gen') {
          const had6 = hasBand(a.gen, '6');
          a.gen = Number(x.value) as Gen;
          if (!had6 && hasBand(a.gen, '6')) a.r6.on = true; // a new 6E/7 AP: its 6 GHz radio starts on
          a.r5.width = Math.min(a.r5.width, maxWidth(a.gen, '5')); a.r6.width = Math.min(a.r6.width, maxWidth(a.gen, '6'));
          edited(); table(); render(); return;
        }
        const [r, k] = x.dataset.k!.split('.') as ['r24' | 'r5' | 'r6', keyof Radio];
        (a[r] as any)[k] = k === 'on' ? (x as HTMLInputElement).checked : Number(x.value);
        edited(); render();
      }));
    });
  }
  function render() {
    el.querySelectorAll<HTMLButtonElement>('.ex-wf-band button').forEach((b) => b.classList.toggle('on', b.dataset.b === band));
    el.querySelectorAll<HTMLButtonElement>('.ex-wf-view button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
    clientSel.value = String(client);
    el.querySelector<HTMLElement>('.ex-wf-aps')!.dataset.band = band;
    const on = aps.filter((a) => live(a, band));
    const cells: string[] = []; let good = 0, ok = 0, dead = 0, contended = 0; const total = FW * FH;
    for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
      const px = x + 0.5, py = y + 0.5;
      const sig = on.map((a) => ({ a, v: rssi(a, band, px, py, walls) })).sort((p, q) => q.v - p.v);
      const best = sig[0]?.v ?? -120;
      const others = sig.length ? sig.slice(1).filter((s) => s.v > HEAR && overlap(band, radio(sig[0].a), radio(s.a))) : [];
      if (best >= -67) good++; if (best >= -75) ok++; if (best < -80) dead++; if (others.length && best >= -80) contended++;
      const cls = view === 'signal' ? `wf-l${level(best)}` : best < -80 ? 'wf-l0' : others.length ? (others.some((o) => overlap(band, radio(sig[0].a), radio(o.a)) === 'overlap') ? 'wf-ov' : 'wf-co') : 'wf-clean';
      cells.push(`<rect x="${x * SC}" y="${y * SC}" width="${SC + 0.6}" height="${SC + 0.6}" class="${cls}"/>`);
    }
    const wallSvg = walls.map((w) => `<line x1="${w.x1 * SC}" y1="${w.y1 * SC}" x2="${w.x2 * SC}" y2="${w.y2 * SC}" class="wf-wall wf-${w.kind}"/>`).join('');
    const apSvg = aps.map((a, i) => { const r = radio(a); const l = live(a, band); return `<g class="wf-ap${l ? '' : ' wf-off'}" data-a="${i}" tabindex="0" role="button" aria-label="${a.name}, drag to move"><circle cx="${a.x * SC}" cy="${a.y * SC}" r="26" class="wf-hit"/><circle cx="${a.x * SC}" cy="${a.y * SC}" r="11"/><text x="${a.x * SC}" y="${a.y * SC - 15}">${a.name} ${l ? chLabel(band, r) : hasBand(a.gen, band) ? 'off' : 'no ' + band + ' GHz'}</text></g>`; }).join('');
    let probeSvg = '', probeTxt = '';
    if (probe) {
      const [x, y] = probe; const sig = on.map((a) => ({ a, v: rssi(a, band, x, y, walls) })).sort((p, q) => q.v - p.v);
      probeSvg = `<circle cx="${x * SC}" cy="${y * SC}" r="5" class="wf-probe"/>`;
      probeTxt = `At ${x.toFixed(0)} m, ${y.toFixed(0)} m: `;
      if (!hasBand(client, band)) probeTxt += `a ${GEN_NAME[client]} client cannot use ${band} GHz at all: 6 GHz needs Wi-Fi 6E or 7 on both sides.`;
      else if (!sig.length) probeTxt += `no AP has ${band} GHz on.`;
      else {
        const top = sig[0]; const r = radio(top.a); const g = minGen(top.a.gen, client);
        const w = Math.min(r.width, maxWidth(client, band));
        const rt = rateAt(top.v, band, w, g);
        probeTxt += `${sig.map((s) => `${s.a.name} <b>${Math.round(s.v)} dBm</b>`).join(', ')}. The client joins ${top.a.name} as ${GEN_NAME[g]}${w < r.width ? ` at ${w} MHz (it cannot use ${r.width})` : ` at ${w} MHz`}. Noise floor about ${rt.noise} dBm${w > 20 ? ' (wider channels collect more noise)' : ''}, SNR ${rt.snr} dB: ${rt.mcs < 0 ? 'too low to connect reliably.' : `MCS ${rt.mcs} (${MCS[rt.mcs].q}), about <b>${rt.mbps} Mbit/s</b>.`}`;
        if (rt.mcs >= 0 && rt.mcs < maxMcs(g)) probeTxt += ` ${MCS[maxMcs(g)].q}, the top rate for ${GEN_NAME[g]}, needs about ${MCS[maxMcs(g)].snr} dB SNR: only close to the AP.`;
        if (top.a.gen === 7 && client === 7) {
          const links = (['2.4', '5', '6'] as Band[]).filter((b) => live(top.a, b)).map((b) => { const rr = radio(top.a, b); const v = rssi(top.a, b, x, y, walls); return { b, v, ...rateAt(v, b, rr.width, 7) }; }).filter((l) => l.mcs >= 0);
          if (links.length > 1) probeTxt += ` With MLO (Wi-Fi 7 on both sides) the client can use ${links.map((l) => `${l.b} GHz (${l.mbps})`).join(' + ')} of ${top.a.name} at once: about <b>${links.reduce((s, l) => s + l.mbps, 0)} Mbit/s</b>, and it stays connected if one band is busy.`;
        }
      }
    }
    svg.innerHTML = `<rect x="0" y="0" width="${FW * SC}" height="${FH * SC}" class="wf-floor"/>${cells.join('')}${wallSvg}${apSvg}${probeSvg}`;
    el.querySelector('.ex-wf-legend')!.innerHTML = view === 'signal'
      ? [[4, 'at least -50 dBm'], [3, '-50 to -67'], [2, '-67 to -75'], [1, '-75 to -80'], [0, 'below -80: dead spot']].map(([l, t]) => `<span><i class="wf-l${l}"></i>${t}</span>`).join('')
      : [['clean', 'only one AP on this channel is heard'], ['co', 'another AP on the same channel is heard: shared airtime'], ['ov', 'an overlapping channel is heard: interference'], ['l0', 'no usable signal']].map(([l, t]) => `<span><i class="wf-${l}"></i>${t}</span>`).join('');
    const flags: { level: string; text: string }[] = [];
    const pct = (n: number) => Math.round((n / total) * 100);
    if (!hasBand(client, band)) flags.push({ level: 'bad', text: `The client is a ${GEN_NAME[client]} laptop: it cannot use ${band} GHz at all, whatever the APs do. Switch the client to Wi-Fi 6E or 7, or the band to 5 GHz.` });
    else flags.push({ level: '', text: `Click the plan to read one spot for a ${GEN_NAME[client]} laptop: signal, the AP it joins, the standard and width it gets, and its speed.` });
    if (!on.length) flags.push({ level: 'bad', text: `No AP has a ${band} GHz radio on${band === '6' ? ': 6 GHz needs Wi-Fi 6E or Wi-Fi 7 APs' : ''}.` });
    else flags.push({ level: pct(good) >= 95 ? 'ok' : pct(ok) >= 95 ? 'warn' : 'bad', text: `${band} GHz: <b>${pct(good)}%</b> of the floor at -67 dBm or better (the voice and video target), ${pct(ok)}% at -75 or better, ${pct(dead)}% dead spots.` });
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
      const a = on[i], b = on[j]; const kind = overlap(band, radio(a), radio(b));
      if (!kind) continue;
      const heard = Math.round(Math.max(rssi(a, band, b.x, b.y, walls), rssi(b, band, a.x, a.y, walls)));
      if (heard <= HEAR) { flags.push({ level: 'ok', text: `${a.name} and ${b.name} share spectrum, but hear each other at only ${heard} dBm: far enough apart to reuse it.` }); continue; }
      flags.push(kind === 'same'
        ? { level: 'warn', text: `${a.name} and ${b.name} are both on ${chLabel(band, radio(a))} and hear each other at ${heard} dBm: they take turns (co-channel contention).` }
        : { level: 'bad', text: `${a.name} (${chLabel(band, radio(a))}) and ${b.name} (${chLabel(band, radio(b))}) ${band === '2.4' ? 'are on overlapping channels' : 'use overlapping blocks of spectrum'} and hear each other at ${heard} dBm: they interfere, which is worse than sharing. ${band === '2.4' ? 'Use only 1, 6 and 11.' : 'Narrow the width or pick channels in different blocks.'}` });
    }
    if (contended) flags.push({ level: '', text: `${pct(contended)}% of the floor hears more than one AP on the same or overlapping ${band} GHz channel.` });
    if (band === '5') on.filter((a) => DFS(a.r5.ch) || (a.r5.width === 160 && block('5', a.r5.ch, 160)[1] > 48)).forEach((a) => flags.push({ level: 'warn', text: `${a.name} uses DFS channels (${chLabel('5', a.r5)}): often the empty ones, but the AP listens for radar for 60 s before using them, must leave if it hears radar, and some clients never see them.${a.r5.width === 160 ? ' A 160 MHz channel on 5 GHz always includes DFS channels.' : ''}` }));
    if (band === '6') {
      on.filter((a) => block('6', a.r6.ch, a.r6.width)[1] > 93).forEach((a) => flags.push({ level: 'warn', text: `${a.name} (${chLabel('6', a.r6)}) uses 6 GHz channels above 93: allowed in the US, not in Europe, where only 5945 to 6425 MHz (channels 1 to 93) is open. That leaves Europe 24 channels of 20 MHz, 6 of 80, 3 of 160 and one of 320.` }));
      flags.push({ level: '', text: '6 GHz requires WPA3, and only Wi-Fi 6E and 7 devices see it. It is clean of old devices, but shorter range than 5 GHz. Clients find 6 GHz APs fastest on PSC channels (5, 21, 37, ...).' });
    }
    if (band !== '2.4' && on.some((a) => radio(a).width >= 160) && on.length > 1) flags.push({ level: 'warn', text: 'Very wide channels with several APs: fewer separate channels, and each one collects more noise. Offices usually run 20 or 40 MHz on 5 GHz and 80 MHz on 6 GHz; keep 160 and 320 MHz for few APs and few neighbours.' });
    if (band === '2.4' && on.length > 3) flags.push({ level: 'warn', text: 'More than three 2.4 GHz radios in one area: with only three clean channels, turn 2.4 GHz off on some APs.' });
    if (on.some((a) => radio(a).power >= 20) && aps.length > 1) flags.push({ level: 'warn', text: 'An AP at high power pulls distant clients that then use slow rates and do not roam. Balanced, lower power usually works better with several APs.' });
    el.querySelector('.ex-wf-out')!.innerHTML = `${probeTxt ? `<p class="ex-note ex-wf-probe">${probeTxt}</p>` : ''}<ul class="ex-we-flags">${flags.map((x) => `<li class="${x.level}"><b>${ico(x.level === 'bad' ? 'close' : x.level === 'warn' ? 'priority' : x.level === 'ok' ? 'check' : 'circle')}</b> <span>${x.text}</span></li>`).join('')}</ul>`;
  }
  // dragging and probing
  let drag = -1; let moved = false; let raf = 0;
  const pt = (e: PointerEvent): [number, number] => { const r = svg.getBoundingClientRect(); return [Math.min(FW - 0.5, Math.max(0.5, ((e.clientX - r.left) / r.width) * FW)), Math.min(FH - 0.5, Math.max(0.5, ((e.clientY - r.top) / r.height) * FH))]; };
  svg.addEventListener('pointerdown', (e) => { const g = (e.target as Element).closest('.wf-ap') as SVGGElement | null; moved = false; if (g) { drag = Number(g.dataset.a); svg.setPointerCapture(e.pointerId); e.preventDefault(); } });
  svg.addEventListener('pointermove', (e) => {
    if (drag < 0) return;
    const [x, y] = pt(e); aps[drag].x = Math.round(x * 2) / 2; aps[drag].y = Math.round(y * 2) / 2; moved = true;
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); });
  });
  svg.addEventListener('pointerup', (e) => { if (drag >= 0) { drag = -1; if (moved) { edited(); render(); return; } } probe = pt(e); render(); });
  svg.addEventListener('keydown', (e) => {
    const g = (e.target as Element).closest('.wf-ap') as SVGGElement | null; if (!g) return;
    const a = aps[Number(g.dataset.a)]; const d: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!d[e.key]) return; e.preventDefault();
    a.x = Math.min(FW - 0.5, Math.max(0.5, a.x + d[e.key][0])); a.y = Math.min(FH - 0.5, Math.max(0.5, a.y + d[e.key][1])); edited(); render();
    (svg.querySelector(`.wf-ap[data-a="${g.dataset.a}"]`) as SVGGElement | null)?.focus();
  });
  const load = (i: number) => {
    const pr = WIFI_PRESETS[i];
    aps = pr.aps(); walls = pr.walls(); band = pr.band; client = pr.client; probe = null;
    btns.forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i));
    el.querySelector('.ex-wf-say')!.textContent = pr.say;
    table(); render();
  };
  btns.forEach((b) => b.addEventListener('click', () => load(Number(b.dataset.i))));
  el.querySelectorAll<HTMLButtonElement>('.ex-wf-band button').forEach((b) => b.addEventListener('click', () => { band = b.dataset.b as Band; render(); }));
  el.querySelectorAll<HTMLButtonElement>('.ex-wf-view button').forEach((b) => b.addEventListener('click', () => { view = b.dataset.v as 'signal' | 'conflict'; render(); }));
  clientSel.addEventListener('change', () => { client = Number(clientSel.value) as Gen; render(); });
  load(0);
}

export const NET_WIDGETS: Record<string, (el: HTMLElement, args: string[], data: string) => void> = {
  vlantrace: vlanTraceExplorer,
  acl: aclExplorer,
  fwrules: fwExplorer,
  ospf: ospfExplorer,
  wifiplan: wifiExplorer,
};
