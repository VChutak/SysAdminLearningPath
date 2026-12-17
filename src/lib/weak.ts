// Weak spots: items you keep missing, whatever their due date.
// Misses count most; low ease and confident misses ("I was sure") add to it.
import type { Card } from './progress-client';

/** 0 = fine; higher = worse. */
export function weakness(c: Card | undefined) {
  if (!c || c.ease === 0) return 0;
  const score = c.lapses * 2 + (c.cm || 0) * 3 + Math.max(0, 2.5 - c.ease) * 5;
  return score >= 1 ? score : 0;
}

/** Turns the "Due | Weak spots" links at the top of a review page on, and keeps other query parameters. */
export function modeSwitch(weak: boolean) {
  const box = document.querySelector<HTMLElement>('.mode-switch');
  if (!box) return;
  box.querySelectorAll<HTMLAnchorElement>('a[data-mode]').forEach((a) => {
    const on = (a.dataset.mode === 'weak') === weak;
    a.classList.toggle('on', on);
    a.setAttribute('aria-current', on ? 'page' : 'false');
  });
}
