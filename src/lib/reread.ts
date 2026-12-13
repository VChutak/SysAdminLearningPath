// Re-reading learned notes on a schedule. A note marked Learned comes back
// after 3 days, then 2 weeks, 6 weeks, 4 months and a year. Stored in synced
// progress as meta "rr:<slug>" = { n: stage, d: due day }. Notes learned
// before this existed get their first re-read 3 days after they were marked.
import { today, type State } from './progress-client';

export const INTERVALS = [3, 14, 45, 120, 365];
const DAY = 86400000;
const dayOf = (u: number) => Math.floor((u - new Date(u).getTimezoneOffset() * 60000) / DAY);

export type Reread = { stage: number; due: number; learned: boolean };

export function rereadOf(s: State, slug: string): Reread | null {
  const st = s.notes[slug];
  if (st?.s !== 'learned') return null;
  const r = s.meta['rr:' + slug];
  if (r && r.d != null) return { stage: r.n, due: r.d, learned: true };
  return { stage: 0, due: dayOf(st.u) + INTERVALS[0], learned: true };
}

export function dueRereads(s: State, slugs: string[]) {
  const t = today();
  return slugs
    .map((slug) => ({ slug, r: rereadOf(s, slug) }))
    .filter((x): x is { slug: string; r: Reread } => !!x.r && x.r.due <= t)
    .sort((a, b) => a.r.due - b.r.due);
}

/** Record a re-read: still clear moves to the next, longer interval; forgotten parts start over. */
export function markReread(s: State, slug: string, clear: boolean, u: number) {
  const cur = rereadOf(s, slug);
  const stage = clear ? Math.min((cur?.stage ?? 0) + 1, INTERVALS.length - 1) : 0;
  s.meta['rr:' + slug] = { n: stage, d: today() + INTERVALS[stage], u };
}

export const inDays = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : n < 60 ? `in ${n} days` : `in about ${Math.round(n / 30)} months`);
