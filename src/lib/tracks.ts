// Tracks in the browser: which one is active, and how ready you are for a spine
// that builds on others ("Ready when"). Readiness comes from the notes you have
// marked Learned in each prerequisite spine.
import { getState, update, now, type State } from './progress-client';

export const READY_AT = 0.8; // share of a spine's notes learned for it to count as done
const spineMap: Record<string, string[]> = JSON.parse(document.getElementById('spine-map')?.textContent || '{}');

/** Share of a spine's notes marked Learned (a spine without notes: its own status). */
export function spineProgress(s: State, spineSlug: string) {
  const notes = spineMap[spineSlug] || [];
  if (!notes.length) return s.notes[spineSlug]?.s === 'learned' ? 1 : 0;
  return notes.filter((n) => s.notes[n]?.s === 'learned').length / notes.length;
}

export function readiness(s: State, requires: string[]) {
  const parts = requires.map((slug) => ({ slug, p: spineProgress(s, slug) }));
  const done = parts.filter((x) => x.p >= READY_AT).length;
  return { parts, done, total: parts.length, ready: done === parts.length };
}

/** The track your plan follows: Linux until you switch. Synced like the rest of your progress. */
export const activeTrack = (s: State = getState()): 'linux' | 'devops' => (s.meta['track']?.n === 1 ? 'devops' : 'linux');
export function setActiveTrack(id: 'linux' | 'devops') {
  update((s) => {
    s.meta['track'] = { n: id === 'devops' ? 1 : 0, u: now() };
  });
}
