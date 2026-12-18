// Build-time site model: spines, parent/child tree, canvas ordering, backlinks.
import { loadVault, loadCanvas, resolveTitle, extractLinks, INDEX_TITLE, TRACKS } from './vault.mjs';

let model = null;

function canvasRanks() {
  const rank = new Map();
  // each track's canvas orders the topics in it; later tracks rank after earlier ones
  TRACKS.forEach((tr, ti) => addRanks(rank, loadCanvas(tr.canvas), ti * 1e7));
  return rank;
}

function addRanks(rank, c, base) {
  if (!c) return;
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
          if (title && title !== '__CANVAS__' && !rank.has(title)) rank.set(title, base + gi * 10000 + ni * 10 + li);
        });
      });
  });
}

export function getSite() {
  const vault = loadVault();
  if (model && model.stamp === vault.stamp) return model;

  const notes = vault.notes;
  const rank = canvasRanks();
  const index = notes.find((n) => n.title === INDEX_TITLE) || null;

  const trackIndexes = new Map(TRACKS.map((t) => [t.index, t]));
  const isSpineNote = (n) => !trackIndexes.has(n.title) && (n.status === 'core-concept' || TRACKS.some((t) => t.spineRe.test(n.title)));
  /** A spine's track: frontmatter, else its name pattern; Linux by default. */
  const spineTrack = (n) => n.track || TRACKS.find((t) => t.spineRe.test(n.title))?.id || 'linux';
  const num = (n) => n.order ?? (parseInt(n.title.replace(/^[DS]/, ''), 10) || 99);
  const tIdx = (n) => TRACKS.findIndex((t) => t.id === spineTrack(n));
  const spines = notes
    .filter(isSpineNote)
    .sort((a, b) => tIdx(a) - tIdx(b) || num(a) - num(b) || a.title.localeCompare(b.title));
  for (const sp of spines) sp.track = spineTrack(sp);
  const spineSet = new Set(spines.map((s) => s.title));

  // children by resolved parent
  const parentOf = new Map();
  const children = new Map();
  for (const n of notes) {
    if (n.title === INDEX_TITLE) continue;
    const p = n.parent ? resolveTitle(n.parent) : null;
    const parent = p && p !== '__CANVAS__' && p !== n.title ? p : spineSet.has(n.title) ? TRACKS.find((t) => t.id === n.track)?.index || INDEX_TITLE : null;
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
      // within a spine, an `order:` number in the frontmatter sets reading order
      return ra - rb || (a.order ?? 1e9) - (b.order ?? 1e9) || a.title.localeCompare(b.title);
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

  // reading order: per track, its index, then each spine followed by its subtree
  const reading = [];
  const pushTree = (n) => {
    reading.push(n);
    for (const c of children.get(n.title) || []) if (!spineSet.has(c.title) && !trackIndexes.has(c.title)) pushTree(c);
  };
  for (const tr of TRACKS) {
    const ix = notes.find((n) => n.title === tr.index);
    if (ix) reading.push(ix);
    spines.filter((s) => s.track === tr.id).forEach(pushTree);
  }
  for (const n of notes) if (!reading.includes(n)) reading.push(n);

  /** The track a note belongs to (its spine's), or null. */
  const trackOf = (title) => {
    if (trackIndexes.has(title)) return trackIndexes.get(title).id;
    const sp = spineOf(title);
    return sp ? notes.find((n) => n.title === sp)?.track || 'linux' : null;
  };
  /** Prerequisite spines of a note, resolved to titles. */
  const requiresOf = (title) => (notes.find((n) => n.title === title)?.requires || []).map(resolveTitle).filter((t) => t && t !== '__CANVAS__');

  /**
   * Spines of other tracks that build on a note: any note of another track that links to it
   * counts for its spine (the DevOps spines list the Linux notes they build on).
   */
  const leadsTo = (title) => {
    const own = trackOf(title);
    if (!own || trackIndexes.has(title)) return [];
    const out = new Set();
    for (const b of backlinks.get(title) || []) {
      const tr = trackOf(b.title);
      const sp = spineOf(b.title);
      if (tr && tr !== own && sp) out.add(sp);
    }
    return spines.filter((s) => out.has(s.title));
  };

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
    tracks: TRACKS.map((t) => ({ ...t, spineRe: undefined, note: notes.find((n) => n.title === t.index) || null })),
    spinesOf: (id) => spines.filter((s) => s.track === id),
    isTrackIndex: (t) => trackIndexes.has(t),
    trackOf,
    requiresOf,
    leadsTo,
    /** A planned page (`planned: true`) is an outline: no plans, statistics or reviews yet. */
    isPlanned: (t) => !!notes.find((n) => n.title === t)?.planned,
  };
  return model;
}

/** "05 - Text Processing" -> { num: "05", name: "Text Processing" } */
export function spineParts(title) {
  const m = String(title).match(/^([DS]?\d{2})\s*-\s*(.+)$/);
  return m ? { num: m[1], name: m[2] } : { num: '', name: title };
}
