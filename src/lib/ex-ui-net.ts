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

export const NET_WIDGETS: Record<string, (el: HTMLElement, args: string[], data: string) => void> = {
  vlantrace: vlanTraceExplorer,
  acl: aclExplorer,
  fwrules: fwExplorer,
};
