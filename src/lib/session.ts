// A study session in progress, saved with your progress so it survives a closed
// tab, a reload or a switch to another device. Only ids and counters are kept;
// each page rebuilds its items from them.
import { getState, update, now, deviceName, subscribe } from './progress-client';

export type Saved = {
  /** the current item first, then the rest of the queue: "<kind>:<id>" or plain ids */
  ids: string[];
  /** what the session was built from (filters); a session is only resumed with the same filters */
  ctx: string;
  /** how far along: items finished and the session's size when it started */
  pos: number;
  total: number;
  /** page-specific counters */
  extra?: Record<string, any>;
  /** text typed into the answer box */
  typed?: string;
  dev: string;
  u: number;
  end?: 1;
};

/** Sessions older than this start fresh instead. */
const MAX_AGE = 3 * 864e5;

const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
let mine: Record<string, number> = {}; // key -> u of the last save made on this page

export function loadSession(key: string, ctx: string): Saved | null {
  const s = getState().sessions[key] as Saved | undefined;
  if (!s || s.end || s.ctx !== ctx || !s.ids?.length || Date.now() - s.u > MAX_AGE) return null;
  return s;
}

export function saveSession(key: string, data: Omit<Saved, 'dev' | 'u'>) {
  const prev = getState().sessions[key] as Saved | undefined;
  if (prev && !prev.end && same({ ...prev, dev: 0, u: 0 }, { ...data, dev: 0, u: 0 })) return;
  const u = now();
  mine[key] = u;
  update((s) => {
    s.sessions[key] = { ...data, dev: deviceName(), u };
  });
}

/** The session is finished (or replaced): nothing to continue. */
export function endSession(key: string) {
  const prev = getState().sessions[key];
  if (!prev || prev.end) return;
  const u = now();
  mine[key] = u;
  update((s) => {
    s.sessions[key] = { end: 1, dev: deviceName(), u };
  });
}

/**
 * Calls `onRemote` when a sync brings in a newer save of this session from
 * another device, so the page can offer to switch to it.
 */
export function watchRemote(key: string, onRemote: (s: Saved) => void) {
  let told = 0;
  subscribe(() => {
    const s = getState().sessions[key] as Saved | undefined;
    if (!s || s.end || s.u <= (mine[key] || 0) || s.u === told || s.dev === deviceName()) return;
    told = s.u;
    onRemote(s);
  });
}

/** "12 minutes ago" */
export function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

/* ---------- pause and return ---------- */

/**
 * Pauses a session when you leave it: after `idleMs` without a key press, click
 * or touch, or when the tab is hidden, the item is covered; one click or key
 * brings it back. Coming back after a while shows where you were. Nothing is
 * graded or timed while paused.
 */
export function pauseOnLeave(opts: { cover: HTMLElement | (() => HTMLElement); active: () => boolean; where: () => string; idleMs?: number; awayMs?: number }) {
  const idleMs = opts.idleMs ?? 120000;
  const awayMs = opts.awayMs ?? 30000;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let hiddenAt = 0;
  let paused = false;

  const veil = document.createElement('div');
  veil.className = 'pause-veil';
  veil.hidden = true;
  veil.setAttribute('role', 'dialog');
  veil.setAttribute('aria-label', 'Paused');
  veil.innerHTML = '<div class="pause-box"><p class="pause-h">Paused</p><p class="pause-where"></p><button type="button" class="btn-filled">Continue</button><p class="pause-hint muted">Or press any key.</p></div>';
  const coverEl = () => (typeof opts.cover === 'function' ? opts.cover() : opts.cover);
  let covered: HTMLElement | null = null;

  function pause(reason: string) {
    if (paused || !opts.active()) return;
    paused = true;
    veil.querySelector('.pause-where')!.textContent = `${reason} ${opts.where()}`;
    covered = coverEl();
    covered.style.position ||= 'relative';
    covered.append(veil);
    veil.hidden = false;
    covered.classList.add('is-paused');
    veil.querySelector('button')!.focus({ preventScroll: true });
  }
  function resume() {
    if (!paused) return;
    paused = false;
    veil.hidden = true;
    covered?.classList.remove('is-paused');
    arm();
    // give focus back to the answer box or the main button of the item
    covered?.querySelector<HTMLElement>('input:not([hidden]):not([readonly]), textarea:not([readonly])')?.focus({ preventScroll: true });
  }
  function arm() {
    clearTimeout(idle);
    if (!paused) idle = setTimeout(() => document.visibilityState === 'visible' && pause('Paused after two minutes without activity.'), idleMs);
  }

  veil.querySelector('button')!.addEventListener('click', resume);
  // while paused, the first key only resumes: it must not grade or type
  addEventListener(
    'keydown',
    (e) => {
      if (!paused) return arm();
      if (['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      resume();
    },
    true,
  );
  for (const ev of ['pointerdown', 'wheel', 'touchstart']) addEventListener(ev, () => !paused && arm(), { passive: true, capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      clearTimeout(idle);
    } else {
      if (hiddenAt && Date.now() - hiddenAt > awayMs) pause(`Welcome back. You were away ${ago(hiddenAt).replace(' ago', '')}.`);
      hiddenAt = 0;
      arm();
    }
  });
  arm();
  return { pause, resume, isPaused: () => paused };
}

/** A one-line notice above the session: "Continued from ...", with optional buttons. */
export function sessionNotice(before: HTMLElement, html: string, actions: { label: string; run: () => void; tonal?: boolean }[] = []) {
  document.querySelector('.session-notice')?.remove();
  const bar = document.createElement('div');
  bar.className = 'session-notice';
  bar.setAttribute('role', 'status');
  bar.innerHTML = `<span>${html}</span>`;
  for (const a of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = a.tonal ? 'btn-tonal' : 'btn-text';
    b.textContent = a.label;
    b.addEventListener('click', () => {
      bar.remove();
      a.run();
    });
    bar.append(b);
  }
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'btn-text';
  x.textContent = 'Dismiss';
  x.addEventListener('click', () => bar.remove());
  bar.append(x);
  before.before(bar);
  return bar;
}
