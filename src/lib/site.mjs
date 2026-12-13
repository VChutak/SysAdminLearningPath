// Build-time site model: spines, parent/child tree, canvas ordering, backlinks.
import { loadVault, loadCanvas, resolveTitle, extractLinks, INDEX_TITLE } from './vault.mjs';

let model = null;

function canvasRanks() {
  const c = loadCanvas();
  const rank = new Map();
  if (!c) return rank;
  const groups = c.nodes.filter((n) => n.type === 'group').sort((a, b) => a.y - b.y);
  const texts = c.nodes.filter((n) => n.type === 'text');
  const inside = (n, g) => n.x >= g.x && n.y >= g.y && n.x + n.width <= g.x + g.width + 1 && n.y + n.height <= g.y + g.height + 1;
  groups.forEach((g, gi) => {
    texts
      .filter((n) => inside(n, g))
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .forEach((n, ni) => {
        extractLinks(n.text || '').forEach((t, li) => {
          const title = resolveTitle(t);
          if (title && title !== '__CANVAS__' && !rank.has(title)) rank.set(title, gi * 10000 + ni * 10 + li);
        });
      });
  });
  return rank;
}

export function getSite() {
  const vault = loadVault();
  if (model && model.stamp === vault.stamp) return model;

  const notes = vault.notes;
  const rank = canvasRanks();
  const index = notes.find((n) => n.title === INDEX_TITLE) || null;

  const spines = notes
    .filter((n) => n.status === 'core-concept' || /^\d{2} - /.test(n.title))
    .sort((a, b) => (a.order ?? parseInt(a.title, 10) ?? 99) - (b.order ?? parseInt(b.title, 10) ?? 99) || a.title.localeCompare(b.title));
  const spineSet = new Set(spines.map((s) => s.title));

  // children by resolved parent
  const parentOf = new Map();
  const children = new Map();
  for (const n of notes) {
    if (n.title === INDEX_TITLE) continue;
    const p = n.parent ? resolveTitle(n.parent) : null;
    const parent = p && p !== '__CANVAS__' && p !== n.title ? p : spineSet.has(n.title) ? INDEX_TITLE : null;
    if (!parent) continue;
    parentOf.set(n.title, parent);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(n);
  }
  for (const list of children.values()) {
    list.sort((a, b) => {
      if (spineSet.has(a.title) && spineSet.has(b.title)) return spines.indexOf(a) - spines.indexOf(b);
      const ra = rank.get(a.title) ?? 1e9;
      const rb = rank.get(b.title) ?? 1e9;
      return ra - rb || a.title.localeCompare(b.title);
    });
  }

  /** The spine a note lives under (walking up the parent chain). */
  const spineOf = (title) => {
    let t = title;
    const seen = new Set();
    while (t && !seen.has(t)) {
      if (spineSet.has(t)) return t;
      seen.add(t);
      t = parentOf.get(t);
    }
    return null;
  };

  // backlinks
  const backlinks = new Map();
  for (const n of notes) {
    const targets = new Set(extractLinks(n.body).map(resolveTitle).filter((t) => t && t !== '__CANVAS__' && t !== n.title));
    for (const t of targets) {
      if (!backlinks.has(t)) backlinks.set(t, []);
      backlinks.get(t).push(n);
    }
  }
  for (const l of backlinks.values()) l.sort((a, b) => a.title.localeCompare(b.title));

  // reading order: index, then each spine followed by its subtree
  const reading = [];
  const pushTree = (n) => {
    reading.push(n);
    for (const c of children.get(n.title) || []) if (!spineSet.has(c.title)) pushTree(c);
  };
  if (index) reading.push(index);
  spines.forEach(pushTree);
  for (const n of notes) if (!reading.includes(n)) reading.push(n);

  model = {
    stamp: vault.stamp,
    notes,
    index,
    spines,
    byTitle: vault.byTitle,
    children: (t) => children.get(t) || [],
    parentOf: (t) => parentOf.get(t) || null,
    spineOf,
    backlinks: (t) => backlinks.get(t) || [],
    reading,
    isSpine: (t) => spineSet.has(t),
  };
  return model;
}

/** "05 - Text Processing" -> { num: "05", name: "Text Processing" } */
export function spineParts(title) {
  const m = String(title).match(/^(\d{2})\s*-\s*(.+)$/);
  return m ? { num: m[1], name: m[2] } : { num: '', name: title };
}
