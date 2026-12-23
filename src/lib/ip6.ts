// IPv6 helpers shared by the subnet and routing explorers: parse, expand,
// compress (RFC 5952) and prefix masks, on 128-bit BigInts.

export function ip6Parse(s: string): bigint | null {
  let t = s.trim().toLowerCase().replace(/%.*$/, '');
  const v4 = t.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) { const o = v4[2].split('.').map(Number); if (o.some((x) => x > 255)) return null; t = v4[1] + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16); }
  const halves = t.split('::');
  if (halves.length > 2) return null;
  const part = (h: string) => (h ? h.split(':') : []);
  const a = part(halves[0]), b = halves.length === 2 ? part(halves[1]) : [];
  const groups = halves.length === 2 ? [...a, ...Array(8 - a.length - b.length).fill('0'), ...b] : a;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.reduce((n, g) => (n << 16n) | BigInt(parseInt(g, 16)), 0n);
}
export const ip6Groups = (n: bigint) => Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(112 - 16 * i)) & 0xffffn));
export const ip6Full = (n: bigint) => ip6Groups(n).map((g) => g.toString(16).padStart(4, '0')).join(':');
export function ip6Str(n: bigint) {
  const g = ip6Groups(n);
  if (n >> 32n === 0xffffn) return `::ffff:${[g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.')}`; // IPv4-mapped keeps the dotted form
  let best = -1, len = 0;
  for (let i = 0; i < 8; ) { if (g[i] !== 0) { i++; continue; } let j = i; while (j < 8 && g[j] === 0) j++; if (j - i > len && j - i >= 2) { best = i; len = j - i; } i = j; }
  const h = g.map((x) => x.toString(16));
  if (best < 0) return h.join(':');
  return (h.slice(0, best).join(':') + '::' + h.slice(best + len).join(':'));
}
export const M128 = (1n << 128n) - 1n;
export const ip6Mask = (p: number) => (p === 0 ? 0n : (M128 << BigInt(128 - p)) & M128);
