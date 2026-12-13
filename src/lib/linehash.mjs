// Tiny stable hash of a source line (FNV-1a, base36). Shared by the remark
// plugin (which stamps it on rendered blocks) and the create-page API (which
// uses it to find the right spot in the markdown file).
export function lineHash(line) {
  const s = String(line).trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}
