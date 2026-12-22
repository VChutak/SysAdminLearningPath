// Browser-side progress store: works offline in localStorage and, once editing
// is unlocked, syncs through /api/progress (merged per item, newest wins).
import { emptyState, merge, normalize, stable } from './progress-merge.mjs';
import { passwordRejected } from './auth-ui';

export type Card = { due: number; ivl: number; ease: number; reps: number; lapses: number; u: number; cm?: number /* confident misses */ };
export type State = {
  v: 1;
  cards: Record<string, Card>;
  notes: Record<string, { s: 'learning' | 'practised' | 'learned' | 'none'; u: number }>;
  checks: Record<string, { d: 0 | 1; u: number }>;
  meta: Record<string, { n: number; u: number; d?: number }>;
  drill: Record<string, Card>;
  prefs: Record<string, { v: string; u: number }>;
  sessions: Record<string, { dev: string; u: number; [k: string]: any }>;
};
export type SyncStatus = { kind: 'local' | 'syncing' | 'synced' | 'error'; at?: number; message?: string };

const KEY = 'study-progress-v1';
const SYNC_DELAY = 8000;
/** Coming back to a tab pulls the other devices' progress, at most this often. */
const PULL_EVERY = 60000;

/** Study settings that follow you between devices. The pages keep reading them from
 *  localStorage; this module mirrors the synced copy into it. */
export const PREF_KEYS = ['lesson-mode', 'fc-deck', 'fc-kind', 'week-hours', 'week-days', 'fc-new-limit', 'drill-mode', 'drill-src', 'drill-new-limit-cmd', 'drill-new-limit-opt', 'drill-new-limit-err', 'drill-new-limit-fill', 'mix-src', 'mix-len', 'cal-start', 'cal-hours', 'cal-days', 'cal-goal', 'cal-pause', 'cal-devops', 'cal-time', 'cal-target', 'term-url'];

let state: State = load();
let lastSync = 0;
let status: SyncStatus = { kind: hasPassword() ? 'syncing' : 'local' };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;

function hasPassword() {
  return !!localStorage.getItem('editPassword');
}
function load(): State {
  try {
    return normalize(JSON.parse(localStorage.getItem(KEY) || 'null')) as State;
  } catch {
    return emptyState() as State;
  }
}
function persist() {
  localStorage.setItem(KEY, JSON.stringify(state));
  mirrorPrefs();
}

/** Synced settings -> localStorage, where the pages read them. */
function mirrorPrefs() {
  for (const [k, p] of Object.entries(state.prefs || {})) {
    if (PREF_KEYS.includes(k) && localStorage.getItem(k) !== p.v) localStorage.setItem(k, p.v);
  }
}

/** Save a study setting on this device and on every other one. */
export function setPref(key: string, value: string) {
  localStorage.setItem(key, value);
  if (state.prefs[key]?.v === value) return;
  update((s) => {
    s.prefs[key] = { v: value, u: now() };
  });
}

// settings saved before they were synced: offer them with an old time, so any
// setting already made on another device wins
for (const k of PREF_KEYS) {
  const v = localStorage.getItem(k);
  if (v !== null && !state.prefs[k]) state.prefs[k] = { v, u: 1 };
}
mirrorPrefs();

/** A short name for this device, shown with sessions you can continue elsewhere. */
export function deviceName() {
  const ua = navigator.userAgent;
  if (/iPad|Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Linux PC';
  return 'another device';
}
function emit() {
  listeners.forEach((l) => l());
}

export function getState(): State {
  return state;
}
export function getStatus(): SyncStatus {
  return status;
}
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Change state; `fn` mutates a draft. Entries you touch must get a fresh `u`. */
export function update(fn: (s: State) => void) {
  fn(state);
  persist();
  dirty = true;
  emit();
  scheduleSync();
}

export const now = () => Date.now();
/** Local calendar day number (days since 1970-01-01 in local time). */
export function today() {
  const d = new Date();
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
}

// another tab changed it
addEventListener('storage', (e) => {
  if (e.key === KEY) {
    state = load();
    emit();
  }
});

function setStatus(s: SyncStatus) {
  status = s;
  emit();
}

function scheduleSync(delay = SYNC_DELAY) {
  if (!hasPassword()) return setStatus({ kind: 'local' });
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => sync(), delay);
}

export async function sync(): Promise<void> {
  if (!hasPassword()) return setStatus({ kind: 'local' });
  if (timer) clearTimeout(timer);
  timer = null;
  // offline: keep it on this device; the 'online' event below syncs it later
  if (!navigator.onLine) return setStatus({ kind: 'error', message: 'offline' });
  setStatus({ kind: 'syncing' });
  const sent = stable(state);
  try {
    const res = await fetch('/api/progress', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-edit-password': localStorage.getItem('editPassword') || '' },
      body: JSON.stringify({ state }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      passwordRejected();
      return setStatus({ kind: 'local' });
    }
    if (!res.ok) throw new Error(data.error || `Sync failed (${res.status})`);
    // keep anything changed while the request was in flight
    const local = stable(state) === sent ? emptyState() : state;
    state = merge(data.state, local) as State;
    if (stable(state) === sent || stable(state) === stable(data.state)) dirty = false;
    persist();
    lastSync = Date.now();
    setStatus({ kind: 'synced', at: Date.now() });
    if (dirty) scheduleSync(2000);
  } catch (e: any) {
    setStatus({ kind: 'error', message: e.message });
  }
}

// back to this tab: pick up what the other devices did meanwhile
addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && hasPassword() && Date.now() - lastSync > PULL_EVERY) sync();
});

/** Run `fn` when the page is hidden, just before the progress is sent: the place
 *  to save a half-typed answer or a reading position. */
const leaveHooks: (() => void)[] = [];
export function onLeave(fn: () => void) {
  leaveHooks.push(fn);
}

// flush when leaving the page
addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden')
    for (const fn of leaveHooks) {
      try {
        fn();
      } catch {}
    }
  if (document.visibilityState === 'hidden' && dirty && hasPassword() && navigator.onLine) {
    // keepalive requests are capped at 64 KB; larger states are pushed on the next page load instead
    const body = JSON.stringify({ state });
    fetch('/api/progress', {
      method: 'POST',
      keepalive: body.length < 60000,
      headers: { 'content-type': 'application/json', 'x-edit-password': localStorage.getItem('editPassword') || '' },
      body,
    }).catch(() => {});
  }
});

// back online: push what was saved while offline
addEventListener('online', () => {
  if (hasPassword()) sync();
});

// pull on first load (once per page)
if (hasPassword()) sync();

export function statusText(s: SyncStatus = status) {
  if (s.kind === 'local') return 'Saved on this device only. Unlock editing in Settings to sync across devices.';
  if (s.kind === 'syncing') return 'Syncing…';
  if (s.kind === 'error' && s.message === 'offline') return 'Offline. Your progress is saved on this device and syncs when you are back online.';
  if (s.kind === 'error') return `Sync error: ${s.message}. Your progress is safe on this device.`;
  return `Synced ${new Date(s.at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

/** Count one study action for today (feeds the dashboard's streak and activity chart). */
export function logActivity(s: State, n = 1) {
  const k = `a:${today()}`;
  s.meta[k] = { n: (s.meta[k]?.n || 0) + n, u: now() };
}
