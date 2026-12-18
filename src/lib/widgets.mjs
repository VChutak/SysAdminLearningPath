// Interactive widgets (```explore blocks) found in the notes, for the
// Interactive tools page. Each entry links to the section that holds it.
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

const DESC = {
  chmod: 'Click permission bits or type a mode like 750 or u+x, and see the octal, the ls -l string and what each bit allows.',
  umask: 'Pick a umask and see the permissions new files and directories get, bit by bit.',
  cron: 'Type a five-field schedule and read it in plain English, with the next times it will run.',
  cidr: 'Type an address with a prefix and get the network, broadcast, host range and mask.',
  find: 'Fill in -name, -size, -mtime, -perm and other tests, and watch which files in a sample tree match.',
  text: 'Run the command on sample data, toggle its options and see the output change as you type.',
};
const TEXT_DESC = {
  sort: 'Sort sample lines by field, numerically or in reverse, and see why -n and -k change the order.',
  cut: 'Pick a delimiter and fields from sample lines and see exactly which columns come out.',
  grep: 'Type a pattern, toggle -i, -v, -c and other flags, and see which sample lines match.',
  uniq: 'See why uniq only removes neighbouring duplicates, and how -c, -d and sort change that.',
};
const ICON = { chmod: 'lock', umask: 'lock', cron: 'sync', cidr: 'map', find: 'search', text: 'terminal' };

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
        list.push({ name, label, desc: (name === 'text' && TEXT_DESC[args[0]]) || DESC[name] || '', icon: ICON[name] || 'focus', note: n.title, spine: site.spineOf ? site.spineOf(n.title) : '', url: n.url + (anchor ? '#' + anchor : '') });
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
