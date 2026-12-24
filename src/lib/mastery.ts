// Note status from what you have shown, not from a button:
//   learning  - you started: a task ticked or a flashcard answered
//   practised - every hands-on task ticked (doing it once)
//   learned   - every task ticked AND you remembered it on a later day:
//               80% of the note's flashcards answered right in two reviews on
//               different days, or Explain it back scored 70 or more.
// Notes with no tasks and no flashcards keep the manual "Mark Learned".
import type { State, Card } from './progress-client';
import { update, now, logActivity } from './progress-client';

export type Status = 'none' | 'learning' | 'practised' | 'learned';
export type Totals = Record<string, { c: number; t: number }>;

/** A card counts as remembered after two right answers, the second on a later day. */
export const remembered = (c?: Card) => !!c && c.reps >= 2 && c.ivl >= 2;
export const RECALL_SHARE = 0.8;
export const EXPLAIN_OK = 70;

/** Started but not learned: what most "in progress" lists want. */
export const inProgress = (st?: string) => st === 'learning' || st === 'practised';
/** Started at all. */
export const started = (st?: string) => st === 'learning' || st === 'practised' || st === 'learned';

export function progressOf(s: State, slug: string, tot: { c: number; t: number }) {
  const p = `${slug}:`;
  let done = 0;
  for (const [k, v] of Object.entries(s.checks)) if (k.startsWith(p) && v.d) done++;
  let seen = 0, rem = 0;
  for (const [k, v] of Object.entries(s.cards)) {
    if (!k.startsWith(p)) continue;
    seen++;
    if (remembered(v)) rem++;
  }
  const need = Math.ceil(tot.c * RECALL_SHARE);
  const exp = s.meta['exp:' + slug]?.n || 0;
  const tasksAll = tot.t === 0 || done >= tot.t;
  const recall = (tot.c > 0 && rem >= need) || exp >= EXPLAIN_OK;
  return { done, total: tot.t, rem, need, cards: tot.c, seen, exp, tasksAll, recall, manual: tot.c === 0 && tot.t === 0 };
}

export function statusOf(s: State, slug: string, tot: { c: number; t: number }): Status | null {
  const p = progressOf(s, slug, tot);
  if (p.manual) return null; // decided by the button
  if (p.tasksAll && p.recall) return 'learned';
  if (p.total > 0 && p.tasksAll) return 'practised';
  if (p.done > 0 || p.seen > 0) return 'learning';
  return 'none';
}

/** Call inside update(): moves the note to the status its progress earns. A note
 *  stays Learned when cards lapse later (reviews handle that); it only drops back
 *  when a task is unticked. */
export function refresh(s: State, slug: string, tot: { c: number; t: number }) {
  const want = statusOf(s, slug, tot);
  if (!want) return;
  const cur = (s.notes[slug]?.s || 'none') as Status;
  if (cur === want) return;
  if (cur === 'learned' && progressOf(s, slug, tot).tasksAll) return;
  if (want === 'none' && cur !== 'none') return;
  if (want === 'learned') logActivity(s);
  s.notes[slug] = { s: want as any, u: now() };
}

let totals: Promise<Totals> | null = null;
export function loadTotals(): Promise<Totals> {
  if (!totals) {
    totals = fetch('/data/study.json')
      .then((r) => r.json())
      .then((d) => Object.fromEntries(d.notes.map((n: any) => [n.slug, { c: n.cards || 0, t: n.checks || 0 }])))
      .catch(() => ({}));
  }
  return totals;
}

/** Re-check the status of these notes after an answer, a tick or a score. */
export async function syncStatus(...slugs: string[]) {
  const t = await loadTotals();
  const list = [...new Set(slugs)].filter((x) => t[x]);
  if (list.length) update((s) => list.forEach((x) => refresh(s, x, t[x])));
}

/**
 * Notes that new review items may come from: ones you have ticked a task in, or
 * practised or learned. Answering a flashcard alone does not count, so one card
 * from a spine deck does not pull in that note's commands and config blanks.
 */
export function startedNotes(s: State): Set<string> {
  const out = new Set<string>();
  for (const [k, v] of Object.entries(s.checks)) if (v.d) out.add(k.slice(0, k.lastIndexOf(':')));
  for (const [k, v] of Object.entries(s.notes)) if (v.s === 'practised' || v.s === 'learned') out.add(k);
  return out;
}
