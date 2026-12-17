// Progress state shared by the browser and the /api/progress route.
// Every entry carries `u` (last-updated time in ms); merging keeps the newer
// entry per key, so two devices never overwrite each other's unrelated work.
//
// {
//   v: 1,
//   cards:  { [cardId]: { due, ivl, ease, reps, lapses, u } },   // spaced repetition
//   notes:  { [slug]:   { s: 'learning' | 'practised' | 'learned' | 'none', u } },
//   checks: { [checkId]: { d: 0 | 1, u } },                       // checklist items
//   meta:   { [key]: { n, u } }                                   // e.g. new cards seen per day,
//                                                                 //  'a:<day>' activity, 'run:<slug>' runbook runs
//   drill:  { [cmdId]:  { due, ivl, ease, reps, lapses, u } }     // command drill (same scheduler)
//   prefs:  { [key]:    { v, u } }                                // study settings (new cards / day, deck...)
//   sessions: { [key]:  { ..., dev, u } }                         // a study session in progress ('mix', 'review',
//                                                                 //  'drill:<mode>') and reading places ('pos:<slug>')
// }

export const SECTIONS = ['cards', 'notes', 'checks', 'meta', 'drill', 'prefs', 'sessions'];

export function emptyState() {
  return { v: 1, cards: {}, notes: {}, checks: {}, meta: {}, drill: {}, prefs: {}, sessions: {} };
}

export function normalize(s) {
  const out = emptyState();
  if (!s || typeof s !== 'object') return out;
  for (const sec of SECTIONS) {
    const src = s[sec];
    if (!src || typeof src !== 'object') continue;
    for (const [k, v] of Object.entries(src)) {
      if (v && typeof v === 'object' && typeof v.u === 'number' && k.length < 300) out[sec][k] = v;
    }
  }
  return out;
}

export function merge(a, b) {
  const A = normalize(a);
  const B = normalize(b);
  const out = emptyState();
  for (const sec of SECTIONS) {
    const keys = new Set([...Object.keys(A[sec]), ...Object.keys(B[sec])]);
    for (const k of keys) {
      const x = A[sec][k];
      const y = B[sec][k];
      out[sec][k] = !x ? y : !y ? x : y.u > x.u ? y : x;
    }
  }
  return out;
}

/** Stable JSON (sorted keys) so "did anything change?" is a string compare. */
export function stable(s) {
  const n = normalize(s);
  const sorted = {};
  for (const sec of ['v', ...SECTIONS]) {
    if (sec === 'v') { sorted.v = 1; continue; }
    sorted[sec] = Object.fromEntries(Object.keys(n[sec]).sort().map((k) => [k, n[sec][k]]));
  }
  return JSON.stringify(sorted);
}
