// Confidence before the answer: say how sure you are, then reveal.
// Over time this shows whether "Sure" really means right (calibration), and
// cards you were sure about but got wrong come back sooner.
import type { State } from './progress-client';
import { now } from './progress-client';

export type Conf = 'sure' | 'unsure' | 'guess';
export const CONFS: Conf[] = ['sure', 'unsure', 'guess'];
export const CONF_LABEL: Record<Conf, string> = { sure: 'Sure', unsure: 'Not sure', guess: 'Guess' };

/** Buttons that reveal the answer and record how sure you were. Keys: S, N, G (U is Undo) (Space reveals without a rating). */
const KEY: Record<Conf, string> = { sure: 'S', unsure: 'N', guess: 'G' };

export function confButtons(cls = 'chip') {
  return CONFS.map(
    (c) => `<button type="button" class="${cls} conf-btn" data-conf="${c}" title="${CONF_LABEL[c]} (${KEY[c]})">${CONF_LABEL[c]}</button>`,
  ).join('');
}

/** Call inside update(): counts the rating and, for a confident miss, marks the card. Grade 1 = Again. */
export function recordConfidence(s: State, conf: Conf | null, grade: number, cardKey?: { section: 'cards' | 'drill'; id: string }) {
  if (!conf) return;
  const k = `cal:${conf}`;
  const m = s.meta[k] || { n: 0, d: 0 };
  s.meta[k] = { n: (m.n || 0) + 1, d: (m.d || 0) + (grade > 1 ? 1 : 0), u: now() };
  if (conf === 'sure' && grade === 1 && cardKey) {
    const c = (s as any)[cardKey.section][cardKey.id];
    if (c) {
      c.cm = (c.cm || 0) + 1;
      // a confident mistake is a misconception: keep the next intervals shorter
      c.ease = Math.max(1.3, c.ease - 0.15);
    }
  }
}

/** Key handler helper: S/N/G → conf, or null. */
export function confFromKey(key: string): Conf | null {
  const k = key.toLowerCase();
  return k === 's' ? 'sure' : k === 'n' ? 'unsure' : k === 'g' ? 'guess' : null;
}
