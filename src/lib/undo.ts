// "Undo last grade" for the flashcards, drill and mixed review pages: remember
// the progress entries one grade touches, put them back on undo. Restored
// entries get a fresh timestamp so the undo also wins when syncing.
import { getState, update, now, type State } from './progress-client';

type Sec = 'cards' | 'drill' | 'meta';
export type Snap = { keys: [Sec, string][]; before: Record<string, any>; extra?: any };

const k = (sec: Sec, key: string) => `${sec}\u0000${key}`;

/** Copy the entries a grade is about to change. `extra` is page state to give back on undo. */
export function snapshot(keys: [Sec, string][], extra?: any): Snap {
  const s = getState();
  const before: Record<string, any> = {};
  for (const [sec, key] of keys) before[k(sec, key)] = s[sec][key] ? { ...s[sec][key] } : undefined;
  return { keys, before, extra };
}

export function restore(snap: Snap) {
  update((s: State) => {
    const u = now();
    for (const [sec, key] of snap.keys) {
      const v = snap.before[k(sec, key)];
      if (v) (s[sec] as any)[key] = { ...v, u };
      else delete (s[sec] as any)[key];
    }
  });
}

/** The undo button and its keys (U, or Ctrl/Cmd+Z), wired once per page. */
export function undoButton(btn: HTMLButtonElement, onUndo: () => void) {
  btn.addEventListener('click', onUndo);
  document.addEventListener('keydown', (e) => {
    if (btn.hidden || e.altKey || document.querySelector('dialog[open]')) return;
    const t = e.target as HTMLElement;
    const typing = (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && !(t as HTMLInputElement).readOnly;
    if ((e.key === 'z' && (e.ctrlKey || e.metaKey) && !typing) || (e.key === 'u' && !e.ctrlKey && !e.metaKey && !typing)) {
      e.preventDefault();
      onUndo();
    }
  });
}
