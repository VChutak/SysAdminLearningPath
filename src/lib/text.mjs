// Plain-text helpers for meta descriptions.
export function describe(body, max = 160) {
  for (const raw of body.split('\n')) {
    let l = raw.replace(/^>\s*/, '').trim();
    if (!l || l.startsWith('#') || l.startsWith('[!') || l.startsWith('|') || l.startsWith('```')) continue;
    if (/\*\*(Parent|Previous|Next|Master Index)/.test(l)) continue;
    l = l
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`>]/g, '')
      .replace(/^[-+]\s+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (l.length < 40) continue;
    return l.length > max ? l.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : l;
  }
  return 'Personal Linux & sysadmin learning notes.';
}

/** Remove a leading emoji/marker from a heading-ish string. */
export function cleanTitle(t) {
  return String(t).replace(/^[^\p{L}\p{N}]+/u, '').trim();
}
