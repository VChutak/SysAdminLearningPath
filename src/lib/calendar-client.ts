// The learning calendar in the browser: your settings (synced prefs) + the study
// data + your progress -> today's plan, the days ahead, milestones and pace.
// Used by the dashboard: its study calendar and today's plan, so both always agree.
import { getState, today, type State } from './progress-client';
import * as S from './schedule';

export type CalData = { notes: S.CalNote[]; exams: Parameters<typeof S.milestones>[2] };
export type Cal = ReturnType<typeof compute>;

/** Midnight, local time, of a day number, in ms. */
export const localMs = (d: number) => d * S.DAY_MS + new Date(d * S.DAY_MS).getTimezoneOffset() * 60000;
export const calSettings = () => S.readSettings((k) => localStorage.getItem(k));
export const fmtDay = (d: number, o: Intl.DateTimeFormatOptions) => new Date(d * S.DAY_MS).toLocaleDateString(undefined, { ...o, timeZone: 'UTC' });
export const fmtMin = (m: number) => {
  m = Math.round(m);
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
};
export const unitName = (u: S.Unit) => (u.kind === 'note' ? u.title : `${u.spine.replace(/^([DS]?\d+) - /, '$1 · ')} ${u.kind === 'capstone' ? 'capstone' : 'overview'}`);
/** The 5-minute start of a unit, for the 15-minute version of a session (HTML). */
export const shortStep = (u: S.Unit) => {
  const a = `<a href="${u.url.replace(/"/g, '&quot;')}">${unitName(u).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)}</a>`;
  return u.kind === 'capstone' ? `do the first task of the ${a}` : `read the first section of ${a}`;
};
export const partLabel: Record<S.Part, string> = { whole: '', start: 'start, continues next session', cont: 'continued', end: 'finish' };

let cache: { key: string; cal: ReturnType<typeof build> } | null = null;

function build(data: CalData, s: State, t: number) {
  const st = calSettings();
  const units = S.buildUnits(data.notes, st.goal, st.after);
  const now = S.creditFrom(s, data.notes);
  const started = t >= st.start;
  // plan from the start of today, so today's session stays put while you work on it
  const dayStart = started ? S.creditFrom(s, data.notes, localMs(t)) : now;
  const from = Math.max(t, st.start);
  const plan = S.schedule(units, dayStart, st, from);
  const ms = S.milestones(plan, units, data.exams, st.goal);
  const atStart = S.creditFrom(s, data.notes, localMs(st.start));
  const pace = S.pace(units, now, atStart, st, t);
  const todayPlan = plan.days.find((d) => d.day === t) || null;
  /** How much of a slot of today's session you have done since this morning, 0..1. */
  const slotDone = (sl: S.Slot) => {
    const gained = (S.unitDone(sl.unit, now, units) - S.unitDone(sl.unit, dayStart, units)) * sl.unit.min;
    return S.unitDone(sl.unit, now, units) >= 1 ? 1 : Math.max(0, Math.min(1, gained / Math.max(1, sl.m)));
  };
  const next = plan.days.find((d) => d.day > t) || null;
  // your real pace, projected (after two weeks)
  let projected: S.Milestone[] | null = null;
  if (pace.hoursEq != null && pace.hoursEq > 0.25) {
    const p2 = S.schedule(units, now, { ...st, hours: pace.hoursEq }, t);
    projected = S.milestones(p2, units, data.exams, st.goal);
  }
  // nothing ticked and no note started: a first visit, not a learner who fell behind
  const fresh = !Object.values(s.checks).some((c) => c.d) && !Object.values(s.notes).some((n) => n.s !== 'none');
  return { st, units, now, plan, ms, pace, t, from, started, todayPlan, slotDone, next, projected, dayStart, fresh };
}

/** The calendar for the current progress, cached until progress, settings or the day change. */
export function compute(data: CalData, s: State = getState(), t: number = today()) {
  const key = [t, JSON.stringify(S.readSettings((k) => localStorage.getItem(k))), Object.keys(s.checks).length, Object.keys(s.notes).length, Object.values(s.notes).reduce((a, n) => a + n.u, 0), Object.values(s.checks).reduce((a, c) => a + c.u, 0)].join('|');
  if (cache && cache.key === key) return cache.cal;
  const cal = build(data, s, t);
  cache = { key, cal };
  return cal;
}

export const milestone = (cal: Cal, id: string) => cal.ms.find((m) => m.id === id);

/** "2 study days behind", "on track", "starts Monday 21 December". */
export function paceText(cal: Cal): { short: string; long: string; tone: 'ahead' | 'behind' | 'on' | 'wait' } {
  const p = cal.pace;
  if (!p.started) {
    const n = cal.st.start - cal.t;
    return { short: `Starts in ${n} day${n === 1 ? '' : 's'}`, long: `Your calendar starts on ${fmtDay(cal.st.start, { weekday: 'long', day: 'numeric', month: 'long' })}. Anything you do before then puts you ahead.`, tone: 'wait' };
  }
  if (cal.fresh) return { short: 'Ready to start', long: 'Nothing ticked yet, so the dates assume you start today. Tick the tasks in your first note as you go and your pace shows here.', tone: 'wait' };
  const d = Math.round(p.diffDays);
  const done = `${fmtMin(p.actual)} of new material done since the start, ${fmtMin(p.expected)} planned by today`;
  if (d >= 1) return { short: `${d} study day${d === 1 ? '' : 's'} ahead`, long: `${done}. The plan has moved the rest earlier.`, tone: 'ahead' };
  if (d <= -1) return { short: `${-d} study day${d === -1 ? '' : 's'} behind`, long: `${done}. Nothing piles up: every session has moved to the next study day, so the dates further out have moved too.`, tone: 'behind' };
  return { short: 'On track', long: `${done}.`, tone: 'on' };
}
