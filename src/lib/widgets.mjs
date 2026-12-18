// Interactive widgets (```explore blocks) found in the notes, for the sidebar's
// "Interactive tools" card. Each entry links to the section that holds it.
import GithubSlugger from 'github-slugger';

const LABELS = {
  chmod: 'chmod calculator',
  umask: 'umask explorer',
  cron: 'Cron schedule explorer',
  cidr: 'Subnet calculator',
  find: 'find tester',
};

/** Heading text as Astro renders it (inline markdown stripped), for the anchor id. */
function plain(text) {
  return text
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_]/g, '')
    .trim();
}

let cache = null;
export function widgetList(site) {
  if (cache && cache.stamp === site.stamp) return cache.list;
  const list = [];
  for (const n of site.notes) {
    if (!n.body || !n.body.includes('```explore')) continue;
    const slugger = new GithubSlugger();
    let anchor = '';
    let fence = false;
    for (const line of n.body.split('\n')) {
      const t = line.replace(/^(\s*>\s?)+/, '');
      const ex = t.match(/^```explore\s+(\w+)(.*)$/);
      if (ex) {
        const [name, args] = [ex[1], ex[2].trim().split(/\s+/).filter(Boolean)];
        const label = name === 'text' ? `${args[0] || 'text'} playground` : LABELS[name] || `${name} explorer`;
        list.push({ name, label, note: n.title, url: n.url + (anchor ? '#' + anchor : '') });
        fence = true;
        continue;
      }
      if (/^(```|~~~)/.test(t)) { fence = !fence; continue; }
      if (fence) continue;
      const h = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (h) {
        const id = slugger.slug(plain(h[2]));
        if (h[1].length >= 2) anchor = id;
      }
    }
  }
  list.sort((a, b) => a.label.localeCompare(b.label));
  cache = { stamp: site.stamp, list };
  return list;
}
