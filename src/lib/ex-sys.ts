// Models for system administration widgets: systemd dependencies, the
// routing decision, and an LVM console. Logic first (testable), UI below.
import { ip6Parse, ip6Str } from './ip6.ts';

/* ======================= systemd ======================= */
export type SdOpts = { wants: boolean; requires: boolean; after: boolean; appEnabled: boolean; dbEnabled: boolean; dbFails: boolean; action: 'boot' | 'start' };
export type SdRow = { unit: string; state: 'active' | 'failed' | 'inactive' | 'skipped' | 'race'; why: string };

export function systemdModel(o: SdOpts): { rows: SdRow[]; order: string; notes: string[] } {
  const notes: string[] = [];
  const pulls = o.wants || o.requires;
  const inTx = new Set<string>();
  if (o.action === 'boot') {
    inTx.add('multi-user.target');
    if (o.dbEnabled) inTx.add('postgresql');
    if (o.appEnabled) inTx.add('app');
  } else inTx.add('app');
  if (inTx.has('app') && pulls) inTx.add('postgresql');
  // on "start", a database that is enabled has been running since boot
  const dbAlready = o.action === 'start' && o.dbEnabled && !o.dbFails;
  let db: SdRow;
  if (dbAlready) db = { unit: 'postgresql.service', state: 'active', why: 'already running: it is enabled and started at boot' };
  else if (inTx.has('postgresql')) {
    const reason = o.action === 'boot' && o.dbEnabled ? 'enabled (WantedBy=multi-user.target)' : `pulled in by ${o.requires ? 'Requires=' : 'Wants='} in app.service`;
    db = o.dbFails ? { unit: 'postgresql.service', state: 'failed', why: `started because it is ${reason}, but its start failed` } : { unit: 'postgresql.service', state: 'active', why: `started: ${reason}` };
  } else db = { unit: 'postgresql.service', state: 'inactive', why: o.dbEnabled ? 'not running' : 'not enabled and nothing pulls it in, so nothing starts it' };
  let app: SdRow;
  if (!inTx.has('app')) app = { unit: 'app.service', state: 'inactive', why: 'not enabled: nothing starts it at boot (systemctl enable creates the WantedBy= link)' };
  else if (o.requires && o.after && db.state === 'failed') app = { unit: 'app.service', state: 'skipped', why: 'never started: "Dependency failed for app.service" (Requires= + After= on a unit that failed)' };
  else if (db.state !== 'active') app = { unit: 'app.service', state: 'failed', why: db.state === 'failed' ? 'started anyway (no After=, or only Wants=), then could not connect to the database' : 'started, but the database is not running: connection refused' };
  else if (dbAlready || o.after) app = { unit: 'app.service', state: 'active', why: dbAlready ? 'started; the database was already up' : 'started after postgresql was up, because of After=' };
  else app = { unit: 'app.service', state: 'race', why: 'started at the same time as postgresql (no After=): works when the database wins the race, fails when it does not' };
  const order =
    inTx.has('app') && inTx.has('postgresql') && !dbAlready ? (o.after ? 'postgresql.service, then app.service' : 'postgresql.service and app.service in parallel (no ordering)') : inTx.has('app') ? 'app.service' : inTx.has('postgresql') ? 'postgresql.service' : 'nothing from these two';
  if (o.after && !pulls) notes.push('After= only orders units that are both being started. It never starts postgresql by itself.');
  if (pulls && !o.after) notes.push(`${o.requires ? 'Requires=' : 'Wants='} pulls postgresql in, but without After= both start at the same time.`);
  if (o.requires) notes.push('With Requires=, stopping or restarting postgresql also stops (or restarts) app.service.');
  if (o.wants && !o.requires) notes.push('Wants= is the soft version: a failing database does not stop app.service from being started.');
  if (o.action === 'start' && !o.appEnabled) notes.push('systemctl start does not care whether a unit is enabled: enabled only means "start at boot".');
  return { rows: [db, app], order, notes };
}

/* ======================= routing (IPv4 and IPv6) ======================= */
export type Route = { raw: string; fam: 4 | 6; type: 'unicast' | 'blackhole' | 'unreachable' | 'prohibit'; net: bigint; plen: number; via?: string; dev?: string; src?: string; proto?: string; metric: number; scope?: string };
const ip2n = (s: string): bigint | null => {
  const m = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  if (o.some((x) => x > 255)) return null;
  return BigInt(((o[0] << 24) >>> 0) + (o[1] << 16) + (o[2] << 8) + o[3]);
};
const n2ip = (n: bigint) => [24n, 16n, 8n, 0n].map((s) => (n >> s) & 255n).join('.');
const bitsOf = (fam: 4 | 6) => (fam === 4 ? 32 : 128);
const maskOf = (p: number, fam: 4 | 6) => { const w = BigInt(bitsOf(fam)); const all = (1n << w) - 1n; return p === 0 ? 0n : (all << (w - BigInt(p))) & all; };
const parseAddr = (s: string): [bigint, 4 | 6] | null => { if (s.includes(':')) { const n = ip6Parse(s); return n === null ? null : [n, 6]; } const n = ip2n(s); return n === null ? null : [n, 4]; };
const showNet = (n: bigint, fam: 4 | 6) => (fam === 4 ? n2ip(n) : ip6Str(n));

export function parseRoutes(text: string): { routes: Route[]; errors: string[] } {
  const routes: Route[] = [];
  const errors: string[] = [];
  for (const raw0 of text.split('\n')) {
    const raw = raw0.trim();
    if (!raw || raw.startsWith('#')) continue;
    const w = raw.split(/\s+/);
    let type: Route['type'] = 'unicast';
    if (['blackhole', 'unreachable', 'prohibit'].includes(w[0])) type = w.shift() as Route['type'];
    const dst = w.shift() || '';
    let net: bigint, plen: number, fam: 4 | 6;
    if (dst === 'default') {
      const via = w[w.indexOf('via') + 1];
      fam = w.includes('via') && via && via.includes(':') ? 6 : 4;
      (net = 0n), (plen = 0);
    } else {
      const [a, b] = dst.split('/');
      const pa = parseAddr(a);
      if (!pa) { errors.push(`Cannot read "${raw}"`); continue; }
      [net, fam] = pa;
      plen = b === undefined ? bitsOf(fam) : Number(b);
      if (!(plen >= 0 && plen <= bitsOf(fam))) { errors.push(`Cannot read "${raw}"`); continue; }
      if ((net & maskOf(plen, fam)) !== net) {
        errors.push(`"${dst}" has host bits set: ip route would refuse it (Invalid prefix for given prefix length). Use ${showNet(net & maskOf(plen, fam), fam)}/${plen}.`);
        continue;
      }
    }
    const r: Route = { raw, fam, type, net, plen, metric: 0 };
    for (let i = 0; i < w.length; i++) {
      const k = w[i], v = w[i + 1];
      if (k === 'via') (r.via = v), i++;
      else if (k === 'dev') (r.dev = v), i++;
      else if (k === 'src') (r.src = v), i++;
      else if (k === 'metric') (r.metric = Number(v) || 0), i++;
      else if (k === 'scope') (r.scope = v), i++;
      else if (k === 'proto') (r.proto = v), i++;
      else if (k === 'table' || k === 'pref' || k === 'expires' || k === 'mtu' || k === 'hoplimit') i++;
    }
    if (type === 'unicast' && !r.dev && !r.via) {
      errors.push(`"${raw}" needs a "via" gateway or a "dev" interface`);
      continue;
    }
    routes.push(r);
  }
  return { routes, errors };
}

export function routeGet(routes: Route[], dst: string): { ok: boolean; line: string; winner?: Route; matches: Route[]; why: string } {
  const pd = parseAddr(dst);
  if (pd === null) return { ok: false, line: 'Error: any valid prefix is expected rather than "' + dst + '".', matches: [], why: '' };
  const [d, fam] = pd;
  const matches = routes.filter((r) => r.fam === fam && (d & maskOf(r.plen, fam)) === r.net);
  const other = fam === 6 ? 'IPv4' : 'IPv6';
  if (!matches.length) return { ok: false, line: 'RTNETLINK answers: Network is unreachable', matches, why: `No ${fam === 6 ? 'IPv6' : 'IPv4'} route matches, not even a default route.${routes.some((r) => r.fam !== fam) ? ` ${other} routes never count: each family has its own table (ip ${fam === 6 ? '-6 ' : ''}route).` : ''}` };
  const best = Math.max(...matches.map((r) => r.plen));
  const longest = matches.filter((r) => r.plen === best);
  const winner = longest.reduce((a, b) => (b.metric < a.metric ? b : a));
  const pfx = `/${best}${best === 0 ? ' (the default route)' : ''}`;
  let why = matches.length === 1 ? 'Only one route matches.' : longest.length === matches.length ? `${matches.length} routes match.` : `${matches.length} routes match; the most specific, ${pfx}, wins.`;
  if (longest.length > 1) why += ` ${longest.length === matches.length ? 'All of them are' : `${longest.length} of them are`} ${pfx}, equally specific, so the lowest metric (${winner.metric}) breaks the tie.`;
  if (winner.type !== 'unicast') {
    const msg = { blackhole: 'Invalid argument', unreachable: 'No route to host', prohibit: 'Permission denied' }[winner.type];
    return { ok: false, line: `RTNETLINK answers: ${msg}`, winner, matches, why: why + ` It is a ${winner.type} route, so the packet is dropped.` };
  }
  let src = winner.src;
  if (!src && winner.dev) src = routes.find((r) => r.fam === fam && r.dev === winner.dev && r.src)?.src;
  const line = fam === 4
    ? `${dst}${winner.via ? ' via ' + winner.via : ''}${winner.dev ? ' dev ' + winner.dev : ''}${src ? ' src ' + src : ''} uid 1000`
    : `${dst} from ::${winner.via ? ' via ' + winner.via : ''}${winner.dev ? ' dev ' + winner.dev : ''}${winner.proto ? ' proto ' + winner.proto : ''}${src ? ' src ' + src : ''} metric ${winner.metric} pref medium`;
  if (!winner.via) why += ' It has no "via": the destination is on that link, so the packet goes straight to it.';
  if (fam === 6 && winner.via?.toLowerCase().startsWith('fe80:')) why += ` The gateway is a link-local address (fe80::): IPv6 routers announce themselves with router advertisements${winner.proto === 'ra' ? ' (proto ra)' : ''}, and a link-local next hop only makes sense together with its interface, ${winner.dev}.`;
  return { ok: true, line, winner, matches, why };
}

/* ======================= LVM ======================= */
type Seg = { lv: string; start: number; len: number };
type PV = { dev: string; mib: number; vg?: string; pe?: number; segs: Seg[] };
type LV = { name: string; vg: string; extents: number; fs?: 'xfs' | 'ext4'; fsExtents?: number; mount?: string; inactive?: boolean };
type VG = { name: string; pe: number; pvs: string[] };
export type LvmState = { disks: Record<string, number>; pvs: Record<string, PV>; vgs: Record<string, VG>; lvs: LV[]; devfile: string[]; foreign: { pv: PV; vg: VG; lvs: LV[] } | null };

/** Three empty disks, and /dev/sde moved from an old server: it holds VG vgold with LV archive, but it is not in
 *  this machine's devices file (/etc/lvm/devices/system.devices, used by default on RHEL 9 and 10), so LVM ignores it. */
export const lvmInit = (): LvmState => ({
  disks: { '/dev/sdb': 10240, '/dev/sdc': 10240, '/dev/sdd': 20480, '/dev/sde': 8192 },
  pvs: {}, vgs: {}, lvs: [], devfile: [],
  foreign: { pv: { dev: '/dev/sde', mib: 8192, vg: 'vgold', pe: 2047, segs: [{ lv: 'vgold/archive', start: 0, len: 1536 }] }, vg: { name: 'vgold', pe: 4, pvs: ['/dev/sde'] }, lvs: [{ name: 'archive', vg: 'vgold', extents: 1536, fs: 'xfs', fsExtents: 1536, inactive: true }] },
});
const pvid = (d: string) => { let h = 0; let out = ''; for (let i = 0; i < 32; i++) { h = (h * 31 + d.charCodeAt(i % d.length) + i * 7) % 2147483647; out += 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789'[h % 58]; } return out; };

export function fmtSize(mib: number): string {
  if (mib === 0) return '0 ';
  const [v, u] = mib >= 1024 * 1024 ? [mib / 1048576, 't'] : mib >= 1024 ? [mib / 1024, 'g'] : [mib, 'm'];
  const r = Math.round(v * 100) / 100;
  return (r > v + 1e-9 ? '<' : '') + r.toFixed(2) + u;
}
function parseSize(s: string): number | null {
  const m = s.match(/^([+-]?)(\d+(?:\.\d+)?)([kKmMgGtT]?)[bB]?$/);
  if (!m) return null;
  const mult = { k: 1 / 1024, m: 1, g: 1024, t: 1048576, '': 1 }[m[3].toLowerCase() as 'k'];
  return Number(m[2]) * mult;
}
const vgFree = (st: LvmState, vg: string) => st.vgs[vg].pvs.reduce((s, d) => s + pvFree(st.pvs[d]), 0);
const vgSize = (st: LvmState, vg: string) => st.vgs[vg].pvs.reduce((s, d) => s + (st.pvs[d].pe || 0), 0);
const pvFree = (pv: PV) => (pv.pe || 0) - pv.segs.reduce((s, x) => s + x.len, 0);
function allocate(st: LvmState, vg: string, lv: string, n: number) {
  for (const d of st.vgs[vg].pvs) {
    if (n <= 0) break;
    const pv = st.pvs[d];
    // free gaps in order
    const used = [...pv.segs].sort((a, b) => a.start - b.start);
    let at = 0;
    const gaps: [number, number][] = [];
    for (const s of used) {
      if (s.start > at) gaps.push([at, s.start - at]);
      at = s.start + s.len;
    }
    if (at < pv.pe!) gaps.push([at, pv.pe! - at]);
    for (const [g, len] of gaps) {
      if (n <= 0) break;
      const take = Math.min(len, n);
      const last = pv.segs.find((s) => s.lv === lv && s.start + s.len === g);
      if (last) last.len += take;
      else pv.segs.push({ lv, start: g, len: take });
      n -= take;
    }
  }
}
function release(st: LvmState, lv: string, n: number) {
  // free from the end of the LV
  const segs: [PV, Seg][] = [];
  for (const d of Object.keys(st.pvs)) for (const s of st.pvs[d].segs) if (s.lv === lv) segs.push([st.pvs[d], s]);
  for (let i = segs.length - 1; i >= 0 && n > 0; i--) {
    const [pv, s] = segs[i];
    const take = Math.min(s.len, n);
    s.len -= take;
    n -= take;
    if (!s.len) pv.segs = pv.segs.filter((x) => x !== s);
  }
}

/** Run one command line against the state; returns what the terminal shows. */
export function lvmRun(st: LvmState, line: string): { out: string; ok: boolean } {
  const words = line.trim().replace(/^sudo\s+/, '').split(/\s+/).filter(Boolean);
  if (!words.length) return { out: '', ok: true };
  const cmd = words[0];
  const args = words.slice(1);
  const flag = (f: string) => {
    const i = args.indexOf(f);
    if (i < 0) return undefined;
    const v = args[i + 1];
    args.splice(i, 2);
    return v;
  };
  const has = (f: string) => {
    const i = args.indexOf(f);
    if (i >= 0) args.splice(i, 1);
    return i >= 0;
  };
  const lvPath = (p: string): LV | undefined => {
    const m = p.match(/^\/dev\/([\w.-]+)\/([\w.-]+)$/) || p.match(/^\/dev\/mapper\/([\w.]+)-([\w.]+)$/) || p.match(/^([\w.-]+)\/([\w.-]+)$/);
    return m ? st.lvs.find((l) => l.vg === m[1] && l.name === m[2]) : undefined;
  };
  const err = (s: string) => ({ out: s, ok: false });
  const pvcreate = (d: string): string | null => {
    if (!(d in st.disks)) return `  No device found for ${d}.`;
    if (st.foreign && st.foreign.pv.dev === d) return `  (lab) ${d} is not in the devices file, so LVM does not look at it. It already holds volume group ${st.foreign.vg.name} from another server: import it with vgimportdevices ${st.foreign.vg.name}, never pvcreate over it.`;
    if (st.pvs[d]) return null;
    st.pvs[d] = { dev: d, mib: st.disks[d], segs: [] };
    if (!st.devfile.includes(d)) st.devfile.push(d);
    return `  Physical volume "${d}" successfully created.`;
  };
  const importForeign = () => {
    const f = st.foreign!;
    st.pvs[f.pv.dev] = f.pv;
    if (st.vgs[f.vg.name]) f.vg.name = f.vg.name + '_imported';
    st.vgs[f.vg.name] = f.vg;
    st.lvs.push(...f.lvs);
    st.foreign = null;
  };
  const addToVg = (vg: VG, d: string) => {
    const pv = st.pvs[d];
    pv.vg = vg.name;
    pv.pe = Math.floor((pv.mib - 1) / vg.pe);
    vg.pvs.push(d);
  };
  switch (cmd) {
    case 'reset':
      Object.assign(st, lvmInit());
      return { out: 'Lab reset: three empty disks, and /dev/sde with the old server\'s data.', ok: true };
    case 'lsblk': {
      const h = (mib: number) => {
        const g = mib / 1024;
        return g >= 1 ? (g >= 10 ? Math.round(g) : Math.round(g * 10) / 10) + 'G' : Math.round(mib) + 'M';
      };
      const rows = Object.keys(st.disks).map((d) => {
        const lvs = st.lvs.filter((l) => st.pvs[d]?.segs.some((s) => s.lv === l.vg + '/' + l.name));
        return `${d.slice(5).padEnd(16)}${h(st.disks[d]).padStart(5)} disk\n` + lvs.map((l) => `\`-${(l.vg + '-' + l.name).padEnd(14)}${h(l.extents * st.vgs[l.vg].pe).padStart(5)} lvm  ${l.mount || ''}`).join('\n');
      });
      return { out: 'NAME              SIZE TYPE MOUNTPOINT\n' + rows.join('\n').replace(/\n+$/, ''), ok: true };
    }
    case 'pvcreate': {
      if (!args.length) return err('  Please enter a physical volume path.');
      const out = args.map((d) => pvcreate(d) ?? `  Physical volume "${d}" is already a PV.`);
      return { out: out.join('\n'), ok: !out.some((x) => x.includes('No device') || x.includes('(lab)')) };
    }
    case 'vgcreate': {
      const s = flag('-s');
      const [name, ...devs] = args;
      if (!name || !devs.length) return err('  Please provide a volume group name and physical volumes.');
      if (st.vgs[name]) return err(`  A volume group called ${name} already exists.`);
      const pe = s ? parseSize(s) : 4;
      if (!pe) return err('  Invalid physical extent size.');
      const out: string[] = [];
      for (const d of devs) {
        if (st.pvs[d]?.vg) return err(`  Physical volume '${d}' is already in volume group '${st.pvs[d].vg}'.`);
        const r = pvcreate(d);
        if (r && (r.includes('No device') || r.includes('(lab)'))) return err(r);
        if (r) out.push(r);
      }
      const vg: VG = { name, pe, pvs: [] };
      st.vgs[name] = vg;
      devs.forEach((d) => addToVg(vg, d));
      out.push(`  Volume group "${name}" successfully created`);
      return { out: out.join('\n'), ok: true };
    }
    case 'vgextend': {
      const [name, ...devs] = args;
      const vg = st.vgs[name];
      if (!vg) return err(`  Volume group "${name || ''}" not found`);
      const out: string[] = [];
      for (const d of devs) {
        if (st.pvs[d]?.vg) return err(`  Physical volume '${d}' is already in volume group '${st.pvs[d].vg}'.`);
        const r = pvcreate(d);
        if (r && (r.includes('No device') || r.includes('(lab)'))) return err(r);
        if (r) out.push(r);
        addToVg(vg, d);
      }
      out.push(`  Volume group "${name}" successfully extended`);
      return { out: out.join('\n'), ok: true };
    }
    case 'lvcreate': {
      const name = flag('-n') || flag('--name');
      const L = flag('-L') || flag('--size');
      const l = flag('-l') || flag('--extents');
      const vgName = args[0];
      const vg = st.vgs[vgName];
      if (!vg) return err(`  Volume group "${vgName || ''}" not found`);
      if (!name) return err('  Please give a name with -n.');
      if (st.lvs.some((x) => x.vg === vgName && x.name === name)) return err(`  Logical Volume "${name}" already exists in volume group "${vgName}"`);
      let n: number;
      let note = '';
      if (L) {
        const mib = parseSize(L);
        if (mib === null || mib <= 0) return err(`  Invalid size: ${L}`);
        n = Math.ceil(mib / vg.pe - 1e-9);
        if (n * vg.pe !== mib) note = `  Rounding up size to full physical extent ${fmtSize(n * vg.pe).replace('<', '')}.\n`;
      } else if (l) {
        const m = l.match(/^(\d+)(%(FREE|VG))?$/);
        if (!m) return err(`  Invalid extents: ${l}`);
        n = m[3] === 'FREE' ? Math.floor((vgFree(st, vgName) * Number(m[1])) / 100) : m[3] === 'VG' ? Math.floor((vgSize(st, vgName) * Number(m[1])) / 100) : Number(m[1]);
      } else return err('  Please specify either size (-L) or extents (-l).');
      const free = vgFree(st, vgName);
      if (n > free || n <= 0) return err(`  Volume group "${vgName}" has insufficient free space (${free} extents): ${n} required.`);
      allocate(st, vgName, `${vgName}/${name}`, n);
      st.lvs.push({ name, vg: vgName, extents: n });
      return { out: `${note}  Logical volume "${name}" created.`, ok: true };
    }
    case 'lvextend':
    case 'lvresize':
    case 'lvreduce': {
      const r = has('-r') || has('--resizefs');
      const L = flag('-L') || flag('--size');
      const l = flag('-l') || flag('--extents');
      const lv = lvPath(args[0] || '');
      if (!lv) return err(`  Failed to find logical volume "${args[0] || ''}"`);
      const vg = st.vgs[lv.vg];
      let target: number;
      if (L) {
        const mib = parseSize(L);
        if (mib === null) return err(`  Invalid size: ${L}`);
        const delta = Math.ceil(Math.abs(mib) / vg.pe - 1e-9);
        target = L.startsWith('+') ? lv.extents + delta : L.startsWith('-') ? lv.extents - delta : delta;
      } else if (l) {
        const m = l.match(/^([+-]?)(\d+)(%(FREE|VG))?$/);
        if (!m) return err(`  Invalid extents: ${l}`);
        const v = m[4] === 'FREE' ? Math.floor((vgFree(st, lv.vg) * Number(m[2])) / 100) : m[4] === 'VG' ? Math.floor((vgSize(st, lv.vg) * Number(m[2])) / 100) : Number(m[2]);
        target = m[1] === '+' ? lv.extents + v : m[1] === '-' ? lv.extents - v : v;
      } else return err('  Please specify either size (-L) or extents (-l).');
      const id = `${lv.vg}/${lv.name}`;
      const oldS = fmtSize(lv.extents * vg.pe);
      if (cmd === 'lvextend' && target < lv.extents) return err(`  New size given (${target} extents) not larger than existing size (${lv.extents} extents)`);
      if (cmd === 'lvreduce' && target > lv.extents) return err(`  New size given (${target} extents) not less than existing size (${lv.extents} extents)`);
      if (target === lv.extents) return err(`  New size (${target} extents) matches existing size (${lv.extents} extents).`);
      if (target <= 0) return err('  Size must be greater than zero.');
      if (target > lv.extents) {
        const need = target - lv.extents;
        const free = vgFree(st, lv.vg);
        if (need > free) return err(`  Insufficient free space: ${need} extents needed, but only ${free} available`);
        allocate(st, lv.vg, id, need);
        lv.extents = target;
        let out = `  Size of logical volume ${id} changed from ${oldS} to ${fmtSize(target * vg.pe)}.\n  Logical volume ${id} successfully resized.`;
        if (lv.fs && r) {
          if (lv.fs === 'xfs' && !lv.mount) return err('  fsadm: XFS must be mounted to grow it. Mount it first.');
          lv.fsExtents = target;
          out += `\n  ${lv.fs === 'xfs' ? 'xfs_growfs' : 'resize2fs'}: filesystem grown to fill the volume.`;
        } else if (lv.fs) out += `\n  (The ${lv.fs} filesystem is still its old size. Grow it with ${lv.fs === 'xfs' ? `xfs_growfs ${lv.mount || '<mountpoint>'}` : `resize2fs /dev/${id}`}, or use -r next time.)`;
        return { out, ok: true };
      }
      // shrinking
      if (lv.fs === 'xfs') {
        if (r) return err('  fsadm: Xfs filesystem shrinking is unsupported.\n  (XFS can only grow. To make it smaller: back up, recreate, restore.)');
        lv.fsExtents = lv.fsExtents! > target ? lv.fsExtents : lv.fsExtents;
        release(st, id, lv.extents - target);
        lv.extents = target;
        lv.fs = undefined;
        lv.mount = undefined;
        return err(`  WARNING: Reducing active logical volume to ${fmtSize(target * vg.pe)}.\n  THIS MAY DESTROY YOUR DATA (filesystem etc.)\n  Logical volume ${id} successfully resized.\n  The XFS filesystem was larger than the volume: it is now damaged and cannot be mounted.`);
      }
      if (lv.fs === 'ext4') {
        if (r) {
          if (lv.mount) return err(`  fsadm: Cannot shrink a mounted ext4 filesystem. Run umount ${lv.mount} first.`);
          lv.fsExtents = target;
        } else {
          release(st, id, lv.extents - target);
          lv.extents = target;
          lv.fs = undefined;
          lv.mount = undefined;
          return err(`  WARNING: Reducing active logical volume to ${fmtSize(target * vg.pe)}.\n  THIS MAY DESTROY YOUR DATA (filesystem etc.)\n  Logical volume ${id} successfully resized.\n  The ext4 filesystem was not shrunk first, so it is now damaged. Use lvreduce -r next time.`);
        }
      }
      release(st, id, lv.extents - target);
      lv.extents = target;
      return { out: `  Size of logical volume ${id} changed from ${oldS} to ${fmtSize(target * vg.pe)}.\n  Logical volume ${id} successfully resized.`, ok: true };
    }
    case 'lvremove': {
      const lv = lvPath(args.filter((a) => a !== '-y' && a !== '-f')[0] || '');
      if (!lv) return err(`  Failed to find logical volume "${args[0] || ''}"`);
      if (lv.mount) return err(`  Logical volume ${lv.vg}/${lv.name} contains a filesystem in use.`);
      release(st, `${lv.vg}/${lv.name}`, lv.extents);
      st.lvs = st.lvs.filter((x) => x !== lv);
      return { out: `  Logical volume "${lv.name}" successfully removed.`, ok: true };
    }
    case 'mkfs.xfs':
    case 'mkfs.ext4': {
      const lv = lvPath(args.filter((a) => !a.startsWith('-'))[0] || '');
      if (!lv) return err(`  ${cmd}: cannot open ${args[0] || ''}: No such file or directory`);
      if (lv.mount) return err(`  ${cmd}: ${args[0]} contains a mounted filesystem`);
      lv.fs = cmd === 'mkfs.xfs' ? 'xfs' : 'ext4';
      lv.fsExtents = lv.extents;
      return { out: `  ${lv.fs} filesystem created on /dev/${lv.vg}/${lv.name} (${fmtSize(lv.extents * st.vgs[lv.vg].pe).replace('<', '')}).`, ok: true };
    }
    case 'mount': {
      const [dev, dir] = args;
      const lv = lvPath(dev || '');
      if (!lv || !dir) return err('  usage here: mount /dev/<vg>/<lv> /mount/point');
      if (lv.inactive) return err(`  mount: ${dir}: special device ${dev} does not exist.\n  (lab) ${lv.vg}/${lv.name} is not active yet. Activate it with vgchange -ay ${lv.vg}.`);
      if (!lv.fs) return err(`  mount: ${dir}: wrong fs type, bad option, bad superblock on ${dev}.`);
      if (lv.mount) return err(`  mount: ${dir}: ${dev} already mounted on ${lv.mount}.`);
      lv.mount = dir;
      return { out: '', ok: true };
    }
    case 'umount': {
      const lv = st.lvs.find((l) => l.mount === args[0]) || lvPath(args[0] || '');
      if (!lv || !lv.mount) return err(`  umount: ${args[0] || ''}: not mounted.`);
      lv.mount = undefined;
      return { out: '', ok: true };
    }
    case 'xfs_growfs': {
      const lv = st.lvs.find((l) => l.mount === args[0]);
      if (!lv) return err(`  xfs_growfs: ${args[0] || ''} is not a mounted XFS filesystem`);
      if (lv.fs !== 'xfs') return err(`  xfs_growfs: ${args[0]} is not an XFS filesystem`);
      const before = lv.fsExtents!;
      lv.fsExtents = lv.extents;
      return { out: before === lv.extents ? '  data size unchanged, skipping' : `  data blocks changed: the filesystem now fills the ${fmtSize(lv.extents * st.vgs[lv.vg].pe).replace('<', '')} volume`, ok: true };
    }
    case 'resize2fs': {
      const lv = lvPath(args[0] || '');
      if (!lv || lv.fs !== 'ext4') return err(`  resize2fs: Bad magic number in super-block while trying to open ${args[0] || ''}`);
      lv.fsExtents = lv.extents;
      return { out: `  The filesystem on ${args[0]} is now the size of the volume.`, ok: true };
    }
    case 'pvs': {
      const rows = Object.values(st.pvs).map((pv) => {
        const size = pv.vg ? fmtSize(pv.pe! * st.vgs[pv.vg].pe) : fmtSize(pv.mib);
        const free = pv.vg ? fmtSize(pvFree(pv) * st.vgs[pv.vg].pe) : size;
        return `  ${pv.dev.padEnd(10)} ${(pv.vg || '').padEnd(6)} lvm2 ${pv.vg ? 'a--' : '---'}  ${size.padStart(7)} ${free.padStart(7)}`;
      });
      return { out: rows.length ? '  PV         VG     Fmt  Attr PSize   PFree\n' + rows.join('\n') : '  (no physical volumes yet)', ok: true };
    }
    case 'vgs': {
      const rows = Object.values(st.vgs).map((vg) => `  ${vg.name.padEnd(6)} ${String(vg.pvs.length).padStart(3)} ${String(st.lvs.filter((l) => l.vg === vg.name).length).padStart(3)}   0 wz--n- ${fmtSize(vgSize(st, vg.name) * vg.pe).padStart(7)} ${fmtSize(vgFree(st, vg.name) * vg.pe).padStart(7)}`);
      return { out: rows.length ? '  VG     #PV #LV #SN Attr   VSize   VFree\n' + rows.join('\n') : '  (no volume groups yet)', ok: true };
    }
    case 'lvs': {
      const rows = st.lvs.map((l) => `  ${l.name.padEnd(8)} ${l.vg.padEnd(6)} -wi-${l.inactive ? '--' : l.mount ? 'ao' : 'a-'}---- ${fmtSize(l.extents * st.vgs[l.vg].pe).padStart(7)}`);
      return { out: rows.length ? '  LV       VG     Attr       LSize\n' + rows.join('\n') : '  (no logical volumes yet)', ok: true };
    }
    case 'df': {
      const rows = st.lvs.filter((l) => l.mount).map((l) => `/dev/mapper/${l.vg}-${l.name}`.padEnd(26) + (l.fs || '').padEnd(6) + fmtSize(l.fsExtents! * st.vgs[l.vg].pe).replace('<', '').replace(/\.00/, '').toUpperCase().padStart(7) + '  ' + l.mount);
      return { out: 'Filesystem                Type     Size  Mounted on\n' + (rows.join('\n') || '(nothing mounted)'), ok: true };
    }
    case 'lvmdevices': {
      const add = flag('--adddev');
      if (add !== undefined) {
        if (!(add in st.disks)) return err(`  Device ${add} not found.`);
        if (!st.devfile.includes(add)) st.devfile.push(add);
        if (st.foreign && st.foreign.pv.dev === add) importForeign();
        return { out: '', ok: true };
      }
      if (!st.devfile.length) return { out: '  (the devices file is empty: pvcreate adds each new PV to it)', ok: true };
      return { out: st.devfile.map((d) => `  Device ${d} IDTYPE=devname IDNAME=${d} DEVNAME=${d} PVID=${pvid(d)}`).join('\n'), ok: true };
    }
    case 'vgchange': {
      if (!has('-ay') && !(has('-a') && has('y'))) return err('  usage here: vgchange -ay <vg>');
      const name = args[0];
      const lvs = st.lvs.filter((l) => !name || l.vg === name);
      if (name && !st.vgs[name]) return err(`  Volume group "${name}" not found`);
      lvs.forEach((l) => delete l.inactive);
      const by = [...new Set(lvs.map((l) => l.vg))];
      return { out: by.map((v) => `  ${st.lvs.filter((l) => l.vg === v).length} logical volume(s) in volume group "${v}" now active`).join('\n'), ok: true };
    }
    case 'vgimportdevices': {
      const all = has('-a') || has('--all');
      const name = args[0];
      if (!all && !name) return err('  Specify a VG name, or -a for all.');
      if (!all && st.vgs[name]) return { out: `  Added 0 devices to devices file.`, ok: true };
      if (!st.foreign || (!all && name !== st.foreign.vg.name)) return err(all ? '  Added 0 devices to devices file.' : `  Volume group "${name}" not found`);
      st.devfile.push(st.foreign.pv.dev);
      importForeign();
      return { out: '  Added 1 devices to devices file.', ok: true };
    }
    case 'help':
      return { out: 'Commands: pvcreate vgcreate vgextend lvcreate lvextend lvreduce lvremove mkfs.xfs mkfs.ext4 mount umount xfs_growfs resize2fs pvs vgs lvs lsblk df lvmdevices vgimportdevices vgchange reset', ok: true };
  }
  return err(`  ${cmd}: command not found in this lab (type help)`);
}
export { n2ip, ip2n };
