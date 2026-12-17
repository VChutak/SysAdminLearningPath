// Shared scoring for exam readiness (exam coverage page and dashboard).
import type { State } from './progress-client';
import { MASTERED_DAYS } from './srs';

/** 0..1 per note: Learned = 1, Learning = 0.5, or the share of its cards mastered if higher. */
export function noteScore(s: State, slug: string, cards: number) {
  const st = s.notes[slug]?.s;
  const base = st === 'learned' ? 1 : st === 'practised' ? 0.75 : st === 'learning' ? 0.5 : 0;
  if (!cards) return base;
  return Math.max(base, Math.min(1, masteredCards(s, slug) / cards));
}

export function masteredCards(s: State, slug: string) {
  let m = 0;
  for (const [id, c] of Object.entries(s.cards)) if (id.startsWith(slug + ':') && (c.ivl || 0) >= MASTERED_DAYS) m++;
  return m;
}

/** Average objective score (0..1); an objective scores the mean of its notes. */
export function objectiveScore(s: State, notes: string[], cardsOf: (slug: string) => number) {
  return notes.length ? notes.reduce((a, n) => a + noteScore(s, n, cardsOf(n)), 0) / notes.length : 0;
}
