// Spaced repetition (SM-2 style, like Anki). Intervals are in days.
import type { Card } from './progress-client';

export type Grade = 1 | 2 | 3 | 4; // Again, Hard, Good, Easy
export const MASTERED_DAYS = 21;

export function schedule(prev: Card | undefined, grade: Grade, today: number, u: number): Card {
  const c: Card = prev ? { ...prev } : { due: today, ivl: 0, ease: 2.5, reps: 0, lapses: 0, u };
  const isNew = !prev || prev.reps === 0;
  if (grade === 1) {
    if (!isNew) c.lapses += 1;
    c.ease = Math.max(1.3, c.ease - 0.2);
    c.ivl = 0; // see it again in this session, then tomorrow
    c.due = today;
  } else if (isNew) {
    c.ivl = grade === 2 ? 1 : grade === 3 ? 1 : 4;
    if (grade === 4) c.ease += 0.15;
  } else {
    const base = Math.max(1, c.ivl);
    if (grade === 2) {
      c.ivl = Math.max(base + 1, Math.round(base * 1.2));
      c.ease = Math.max(1.3, c.ease - 0.15);
    } else if (grade === 3) {
      c.ivl = Math.max(base + 1, Math.round(base * c.ease));
    } else {
      c.ivl = Math.max(base + 2, Math.round(base * c.ease * 1.3));
      c.ease += 0.15;
    }
  }
  c.ivl = Math.min(c.ivl, 3650);
  if (grade !== 1) {
    c.reps += 1;
    c.due = today + c.ivl;
  }
  c.u = u;
  return c;
}

/** Label for a button: what interval this grade would give. */
export function preview(prev: Card | undefined, grade: Grade, today: number) {
  if (grade === 1) return 'again now';
  const d = schedule(prev, grade, today, 0).ivl;
  if (d < 30) return `${d}d`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}
