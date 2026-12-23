// Learning calendar: turns the notes left to study into dated study sessions,
// with milestones (spines, the job-ready core, exam readiness) and pace.
//
// Pure functions, no DOM: the calendar page and the dashboard call them with the
// study data and your progress. Days are whole numbers, "local date as a UTC day"
// (the same numbering as today() in progress-client), so day * 86400000 is
// midnight UTC of that calendar date.
//
// The model, in one paragraph: every week has `hours` of study time. A fifth of
// it is kept for mixed review (flashcards, drill, re-reads), the rest goes to new
// material, split evenly over your study days. The session length (hours / days)
// is what you live with, so changing the study days keeps the session length and
// changes the weekly hours (sessionHours below), never the other way round. Notes are queued in order (the
// job-ready core of every Linux spine first, or plain reading order), each with
// its weighted time from effort.mjs, and poured into the days; a long note
// carries over into the next session. What you have already done is taken off,
// so the plan reflows from today whenever you open it.
import { LEVELS, DEFAULT_LEVEL } from './effort.mjs';

export const REVIEW_SHARE = 0.2;
/** Calendar days of practice exams and objective review before an exam counts as ready. */
export const EXAM_BUFFER_DAYS = 14;
/** A session slot shorter than this is not worth starting: the note moves to the next day. */
const MIN_SLOT = 10;
const MAX_DAYS = 365 * 12;

export type CalNote = {
  slug: string; title: string; url: string; spine: string | null; isSpine: boolean;
  runbook: boolean; planned: boolean; mine?: boolean; isIndex?: boolean;
  track: string | null; min?: number; lv?: string; checks: number; later?: boolean;
};
export type Goal = 'job' | 'core' | 'order';
/**
 * The 6-month job plan: the job-ready core without the notes a junior sysadmin
 * does not need first. They are not removed, only studied after the core, like
 * the `priority: later` notes: the single-command text-tool notes (awk, grep,
 * tail and the pipes note cover them), the networking firewall note (spine 18's
 * Firewall covers firewalld, nftables and ufw), HTTP clients (curl and rsync
 * come up again in Backups and TLS) and databases.
 */
export const JOB_LATER = new Set(['sort', 'tr', 'uniq', 'wc', 'cut', 'head', 'firewall-and-packet-filtering', 'http-clients-and-file-transfers', 'databases-for-operators']);
/**
 * Notes from other tracks that the job plan studies inside the Linux core, right
 * after a Linux note: many junior jobs are mixed Linux and Windows, so the AD
 * basics follow the note on joining Linux to a directory.
 */
export const JOB_EXTRA: Record<string, string> = { 'active-directory-fundamentals': 'central-login-ldap-sssd-and-active-directory' };
/** In the job plan only this exam gets a date: one hands-on exam employers know, practised on Fedora/RHEL. */
export const JOB_EXAM = 'rhcsa';
/** What follows the Linux track: stored in `cal-devops` as 1 (DevOps), s (Security), b (both), 0 (nothing). */
export type After = 'devops' | 'security' | 'both' | 'none';
const AFTER: Record<string, After> = { '1': 'devops', s: 'security', b: 'both', '0': 'none' };
export type Settings = {
  start: number; // first day of the plan
  hours: number; // per week
  days: number[]; // study weekdays, 0 = Monday
  goal: Goal;
  pauses: number[]; // Mondays of the weeks you take off
  after: After; // which track(s) follow Linux
};
export type Unit = {
  key: string; slug: string; title: string; url: string; spine: string; track: string;
  kind: 'note' | 'overview' | 'capstone'; min: number; later: boolean;
};
export type Part = 'whole' | 'start' | 'cont' | 'end';
export type Slot = { unit: Unit; m: number; part: Part };
export type Day = { day: number; slots: Slot[]; learn: number; review: number };
export type Plan = {
  days: Day[]; // study days with work, in order
  doneOn: Map<string, number>; // unit key -> day its last part is scheduled (0 = done already)
  left: number; // minutes of new material still to study
  end: number | null; // last scheduled day
  perDay: number; // learning minutes per study day
};
export type Milestone = { id: string; kind: 'spine' | 'core' | 'exam' | 'track'; label: string; day: number; detail: string };
/** Credit per note: how much of it is done, 0..1. */
export type Credit = (slug: string) => number;

export const DAY_MS = 86400000;
export const weekday = (d: number) => (((d + 3) % 7) + 7) % 7; // 1970-01-01 was a Thursday
export const mondayOf = (d: number) => d - weekday(d);
export const dayFromISO = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS) : NaN;
};
export const isoOf = (d: number) => new Date(d * DAY_MS).toISOString().slice(0, 10);

/* ---------- settings ---------- */

export const DEFAULTS = { start: '2026-12-21', hours: '12', days: '0,1,2,3,5', goal: 'job', pause: '', devops: '1', time: '19:00' };

/** Settings from string values (synced prefs), with defaults for anything missing or broken. */
export function readSettings(get: (k: string) => string | null | undefined): Settings {
  const start = dayFromISO(get('cal-start') || DEFAULTS.start);
  const hours = parseFloat(get('cal-hours') || DEFAULTS.hours);
  const days = [...new Set((get('cal-days') ?? DEFAULTS.days).split(',').filter((x) => x.trim() !== '').map(Number).filter((x) => x >= 0 && x <= 6 && Number.isInteger(x)))].sort((a, b) => a - b);
  return {
    start: Number.isFinite(start) ? start : dayFromISO(DEFAULTS.start),
    hours: hours > 0 && hours <= 80 ? hours : 7,
    days: days.length ? days : [0, 1, 2, 3, 4],
    goal: (['job', 'core', 'order'] as const).find((g) => g === (get('cal-goal') || DEFAULTS.goal)) || 'job',
    pauses: [], // week pauses had a button on the calendar; it is gone, so saved ones no longer apply
    after: AFTER[get('cal-devops') ?? DEFAULTS.devops] || 'devops',
  };
}

export const isPaused = (st: Settings, d: number) => st.pauses.includes(mondayOf(d));
export const isStudyDay = (st: Settings, d: number) => st.days.includes(weekday(d)) && !isPaused(st, d);
export const learnPerDay = (st: Settings) => (st.hours * 60 * (1 - REVIEW_SHARE)) / st.days.length;
export const reviewPerDay = (st: Settings) => (st.hours * 60 * REVIEW_SHARE) / st.days.length;
/** Minutes of one study session, new material and review together. */
export const sessionMinutes = (st: Settings) => (st.hours * 60) / st.days.length;
export const MAX_HOURS = 80;
/** Weekly hours for `days` study days a week with sessions of `minutes`, rounded to 0.1 h and capped. */
export const weeklyHours = (minutes: number, days: number) => Math.min(MAX_HOURS, Math.max(0.5, Math.round((minutes * days) / 6) / 10));

/* ---------- the queue ---------- */

const taskMin = (n: CalNote) => (LEVELS[n.lv as keyof typeof LEVELS] || LEVELS[DEFAULT_LEVEL]).task;
const learnable = (n: CalNote) => !!n.spine && !n.runbook && !n.planned && !n.mine && !n.isIndex;

/**
 * Everything to study, in the order of the plan. A spine page becomes two units:
 * its overview (read first) and its capstone tasks (done last). With goal 'core',
 * every Linux spine's core comes first, then the notes marked `priority: later`,
 * then the track(s) chosen to follow Linux (DevOps, Security or both); with 'order', each spine is studied whole.
 */
export function buildUnits(notes: CalNote[], goal: Goal, after: After): Unit[] {
  const isLater = (n: CalNote) => !!n.later || (goal === 'job' && JOB_LATER.has(n.slug));
  const bySpine = new Map<string, CalNote[]>();
  for (const n of notes) if (learnable(n)) (bySpine.get(n.spine!) || bySpine.set(n.spine!, []).get(n.spine!)!).push(n);
  const unit = (n: CalNote, kind: Unit['kind'], min: number): Unit => ({
    key: kind === 'note' ? n.slug : `${kind}:${n.slug}`, slug: n.slug, title: n.title, url: n.url, spine: n.spine!,
    track: n.track || 'linux', kind, min: Math.max(1, Math.round(min)), later: isLater(n),
  });
  const parts = (spine: string) => {
    const list = bySpine.get(spine) || [];
    const hub = list.find((n) => n.isSpine);
    const cap = hub && hub.checks ? Math.min(hub.min || 0, hub.checks * taskMin(hub)) : 0;
    return {
      overview: hub && (hub.min || 0) - cap >= 1 ? [unit(hub, 'overview', (hub.min || 0) - cap)] : [],
      core: list.filter((n) => !n.isSpine && !isLater(n)).map((n) => unit(n, 'note', n.min || 20)),
      later: list.filter((n) => !n.isSpine && isLater(n)).map((n) => unit(n, 'note', n.min || 20)),
      capstone: hub && cap ? [unit(hub, 'capstone', cap)] : [],
    };
  };
  const spines = [...bySpine.keys()];
  const trackOf = (sp: string) => bySpine.get(sp)![0].track || 'linux';
  const linux = spines.filter((sp) => trackOf(sp) === 'linux');
  const next = after === 'both' ? ['devops', 'security'] : after === 'none' ? [] : [after];
  const other = next.flatMap((tr) => spines.filter((sp) => trackOf(sp) === tr));
  const out: Unit[] = [];
  if (goal !== 'order') {
    for (const sp of linux) { const p = parts(sp); out.push(...p.overview, ...p.core, ...p.capstone); }
    for (const sp of linux) out.push(...parts(sp).later);
  } else for (const sp of linux) { const p = parts(sp); out.push(...p.overview, ...p.core, ...p.later, ...p.capstone); }
  for (const sp of other) { const p = parts(sp); out.push(...p.overview, ...p.core, ...p.later, ...p.capstone); }
  if (goal === 'job')
    for (const [slug, after] of Object.entries(JOB_EXTRA)) {
      const n = notes.find((x) => x.slug === slug);
      if (!n || !learnable(n)) continue;
      const i = out.findIndex((u) => u.key === slug);
      if (i >= 0) out.splice(i, 1); // studied here instead of later in its own track
      const at = out.findIndex((u) => u.key === after);
      if (at < 0) continue;
      // planned as part of the host spine, so it counts towards the job-ready core
      out.splice(at + 1, 0, { ...unit(n, 'note', n.min || 20), spine: out[at].spine, track: 'linux', later: false });
    }
  return out;
}

/**
 * How much of a unit is done. A note's own credit; a capstone is the spine page's
 * credit (its tasks are the capstone); an overview counts as read once you have
 * started anything in its spine.
 */
export function unitDone(u: Unit, credit: Credit, units: Unit[]): number {
  if (u.kind !== 'overview') return credit(u.slug);
  return units.some((x) => x.spine === u.spine && x.kind !== 'overview' && credit(x.slug) > 0) ? 1 : 0;
}

/* ---------- scheduling ---------- */

/** Pour the work left into study days from `from` on. */
export function schedule(units: Unit[], credit: Credit, st: Settings, from: number): Plan {
  const perDay = learnPerDay(st);
  const review = reviewPerDay(st);
  const doneOn = new Map<string, number>();
  const queue: { u: Unit; left: number; begun: boolean }[] = [];
  for (const u of units) {
    const left = u.min * (1 - Math.min(1, Math.max(0, unitDone(u, credit, units))));
    if (left < 1) doneOn.set(u.key, 0);
    else queue.push({ u, left: Math.round(left), begun: false });
  }
  const leftTotal = queue.reduce((a, q) => a + q.left, 0);
  const days: Day[] = [];
  let qi = 0;
  for (let d = from; qi < queue.length && d < from + MAX_DAYS; d++) {
    if (!isStudyDay(st, d)) continue;
    const day: Day = { day: d, slots: [], learn: 0, review: Math.round(review) };
    let room = perDay;
    while (qi < queue.length) {
      const q = queue[qi];
      // too little room to start something new: stop for today
      if (room < MIN_SLOT && q.left > room) break;
      const take = Math.min(q.left, room);
      const whole = take >= q.left;
      day.slots.push({ unit: q.u, m: Math.round(take), part: !q.begun ? (whole ? 'whole' : 'start') : whole ? 'end' : 'cont' });
      q.begun = true;
      q.left -= take;
      room -= take;
      day.learn += take;
      if (q.left < 0.5) { doneOn.set(q.u.key, d); qi++; }
      if (room < 0.5) break;
    }
    day.learn = Math.round(day.learn);
    if (day.slots.length) days.push(day);
  }
  return { days, doneOn, left: Math.round(leftTotal), end: days.length ? days[days.length - 1].day : null, perDay };
}

/* ---------- milestones ---------- */

type ExamObj = { id: string; text: string; notes: string[] };
type Exam = { id: string; name: string; code: string; sections: { name: string; objectives: ExamObj[] }[] };

const shortSpine = (sp: string) => sp.replace(/^([DS]?\d+) - /, '$1 ');

export function milestones(plan: Plan, units: Unit[], exams: Exam[], goal: Goal): Milestone[] {
  const at = (list: Unit[]) => (list.length ? Math.max(...list.map((u) => plan.doneOn.get(u.key) ?? Infinity)) : NaN);
  const out: Milestone[] = [];
  // spines: the core pass in core-first mode, the whole spine otherwise
  for (const sp of [...new Set(units.map((u) => u.spine))]) {
    const list = units.filter((u) => u.spine === sp && (goal === 'order' || u.track !== 'linux' || !u.later));
    const core = goal !== 'order' && list[0]?.track === 'linux';
    out.push({ id: 'spine:' + sp, kind: 'spine', label: `${shortSpine(sp)}${core ? ' core' : ''} done`, day: at(list), detail: core ? 'Every core note and the capstone of this spine.' : 'Every note and the capstone of this spine.' });
  }
  const linux = units.filter((u) => u.track === 'linux');
  const core = linux.filter((u) => !u.later);
  // start applying: two thirds of the core's study time behind you
  if (core.length) {
    const total = core.reduce((a, u) => a + u.min, 0);
    let sum = 0, day = NaN;
    for (const u of [...core].sort((a, b) => (plan.doneOn.get(a.key) ?? Infinity) - (plan.doneOn.get(b.key) ?? Infinity))) {
      sum += u.min;
      if (sum >= (total * 2) / 3) { day = plan.doneOn.get(u.key) ?? Infinity; break; }
    }
    out.push({ id: 'apply', kind: 'core', label: 'Start applying', day, detail: 'Two thirds of the job-ready core done, capstones included: enough to talk through real tasks in an interview. Keep studying the rest of the core while you apply.' });
  }
  out.push({ id: 'core', kind: 'core', label: 'Job-ready core done', day: at(core), detail: `${core.filter((u) => u.kind === 'note').length} core notes and the 22 capstones: the sysadmin skills interviews and junior jobs ask for. The ${linux.filter((u) => u.later).length} "later" notes are depth for after.` });
  // exams: an objective is covered when its core notes are done (or its Linux
  // notes, when none is core); ready = every objective covered + two weeks of practice
  const unitOf = new Map(units.filter((u) => u.kind === 'note').map((u) => [u.slug, u]));
  for (const e of goal === 'job' ? exams.filter((x) => x.id === JOB_EXAM) : exams) {
    let last = -Infinity, open = 0, lastObj = '', lastNote = '';
    for (const o of e.sections.flatMap((s) => s.objectives)) {
      const mapped = o.notes.map((s) => unitOf.get(s)).filter((u): u is Unit => !!u);
      if (!mapped.length) continue;
      // the core notes; else the Linux notes; else whatever covers it
      const coreOnes = mapped.filter((u) => u.track === 'linux' && !u.later);
      const linuxOnes = mapped.filter((u) => u.track === 'linux');
      const use = coreOnes.length ? coreOnes : linuxOnes.length ? linuxOnes : mapped;
      const d = at(use);
      if (!Number.isFinite(d)) open++;
      else if (d > last) {
        last = d;
        lastObj = o.text;
        lastNote = use.reduce((a, u) => ((plan.doneOn.get(u.key) ?? 0) > (plan.doneOn.get(a.key) ?? 0) ? u : a)).title;
      }
    }
    const day = open ? NaN : Number.isFinite(last) ? last + EXAM_BUFFER_DAYS : NaN;
    out.push({
      id: 'exam:' + e.id, kind: 'exam', label: `${e.name} ready`, day,
      detail: open
        ? `${open} objective${open === 1 ? '' : 's'} not in the plan: choose a track after Linux to see this date.`
        : `${e.code}: every objective covered, plus two weeks of practice exams.${last > 0 ? ` The last one to be covered is "${lastObj}" (${lastNote}); study that note earlier to bring the date forward.` : ''}`,
    });
  }
  out.push({ id: 'linux', kind: 'track', label: 'Linux track done', day: at(linux), detail: 'Every Linux note, the later ones included.' });
  for (const [id, name] of [['devops', 'DevOps'], ['security', 'Security']] as const) {
    const list = units.filter((u) => u.track === id);
    if (list.length) out.push({ id, kind: 'track', label: `${name} track done`, day: at(list), detail: `Every ${name} note and capstone written so far (planned spines are not in the plan yet).` });
  }
  return out;
}

/* ---------- pace ---------- */

/**
 * Credit from your progress: a learned note is done; otherwise its share of
 * hands-on tasks ticked (they are most of the time; recalling it later happens
 * in the review time); a note without tasks counts half while learning. With
 * `before`, only what you had done before that moment counts.
 */
export function creditFrom(
  s: { notes: Record<string, { s: string; u: number }>; checks: Record<string, { d: number; u: number }> },
  notes: CalNote[],
  before?: number,
): Credit {
  const ok = (u: number) => before == null || u < before;
  const tasks = new Map<string, number>();
  for (const [k, v] of Object.entries(s.checks || {})) {
    if (!v.d || !ok(v.u)) continue;
    const slug = k.slice(0, k.lastIndexOf(':'));
    tasks.set(slug, (tasks.get(slug) || 0) + 1);
  }
  const total = new Map(notes.map((n) => [n.slug, n.checks]));
  const cache = new Map<string, number>();
  return (slug) => {
    if (cache.has(slug)) return cache.get(slug)!;
    const st = s.notes?.[slug];
    let c = 0;
    if (st && st.s === 'learned' && ok(st.u)) c = 1;
    else if ((total.get(slug) || 0) > 0) c = Math.min(1, (tasks.get(slug) || 0) / total.get(slug)!);
    else if (st && ok(st.u)) c = st.s === 'practised' ? 1 : st.s === 'learning' ? 0.5 : 0;
    cache.set(slug, c);
    return c;
  };
}

export type Pace = {
  started: boolean; // the start date has passed
  expected: number; // minutes the plan wanted done before today
  actual: number; // minutes done since the start
  diffDays: number; // study days ahead (+) or behind (-)
  studyWeeks: number; // study weeks since the start, pauses left out
  hoursEq: number | null; // your real pace in weekly hours, after two weeks
};

/** Compare what you have done since the start with the plan made at the start. */
export function pace(units: Unit[], now: Credit, atStart: Credit, st: Settings, today: number): Pace {
  const baseline = schedule(units, atStart, st, st.start);
  const expected = baseline.days.filter((d) => d.day < today).reduce((a, d) => a + d.learn, 0);
  let actual = 0;
  for (const u of units) actual += u.min * Math.max(0, unitDone(u, now, units) - unitDone(u, atStart, units));
  let studyDays = 0;
  for (let d = st.start; d < today; d++) if (isStudyDay(st, d)) studyDays++;
  const studyWeeks = studyDays / st.days.length;
  const started = today > st.start;
  return {
    started,
    expected: Math.round(expected),
    actual: Math.round(actual),
    diffDays: (actual - expected) / baseline.perDay,
    studyWeeks,
    hoursEq: today - st.start >= 14 && studyWeeks >= 1 ? actual / studyWeeks / 60 / (1 - REVIEW_SHARE) : null,
  };
}

/**
 * Weekly hours you would need for `done(plan)` (the day a milestone is reached)
 * to fall on or before `target`, found by running the real scheduler: it counts
 * everything queued before the milestone (in reading order, the later notes
 * studied before the end of the core), pauses and session carry-over. Null when
 * even the maximum hours cannot make it, or there is no study day before the target.
 */
export function hoursToReach(units: Unit[], credit: Credit, st: Settings, from: number, target: number, done: (p: Plan) => number): number | null {
  const ok = (h: number) => {
    const d = done(schedule(units, credit, { ...st, hours: h }, from));
    return Number.isFinite(d) && d <= target;
  };
  // search in tenths of an hour: hi always reaches the target, lo never does
  let lo = 0, hi = MAX_HOURS * 10;
  if (!ok(hi / 10)) return null;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ok(mid / 10)) hi = mid;
    else lo = mid;
  }
  return hi / 10;
}

/** The day every unit in `keys` is done in a plan (0 when all were done already). */
export const doneDay = (p: Plan, keys: string[]) => (keys.length ? Math.max(...keys.map((k) => p.doneOn.get(k) ?? Infinity)) : NaN);

/** Minutes of new material in a set of units, after what is done. */
export const minutesLeft = (units: Unit[], credit: Credit) =>
  Math.round(units.reduce((a, u) => a + u.min * (1 - Math.min(1, unitDone(u, credit, units))), 0));

/* ---------- export ---------- */

const icsEsc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** Fold to 75 octets, as RFC 5545 asks. */
function fold(line: string) {
  const out: string[] = [];
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  let cur = '', len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; len = 0; }
    cur += ch;
    len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const icsDate = (d: number) => isoOf(d).replace(/-/g, '');

/**
 * An .ics file: one timed event per study day (local "floating" time, with a
 * reminder 10 minutes before) for `weeks` weeks, and the milestones as all-day
 * events. UIDs are stable per date, so a re-import can update the events.
 */
export function toICS(plan: Plan, ms: Milestone[], opts: { from: number; weeks: number; time: string; origin: string; stamp: Date }): string {
  const [hh, mm] = (/^\d{1,2}:\d{2}$/.test(opts.time) ? opts.time : '19:00').split(':').map(Number);
  const stamp = opts.stamp.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const until = opts.from + opts.weeks * 7;
  const L: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SysAdmin Learning Path//Study calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Study plan'];
  const hm = (mins: number) => {
    const t = hh * 60 + mm + mins;
    return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}${String(t % 60).padStart(2, '0')}00`;
  };
  for (const d of plan.days) {
    if (d.day < opts.from || d.day >= until) continue;
    const total = d.learn + d.review;
    const names = d.slots.map((s) => s.unit.kind === 'capstone' ? `${shortSpine(s.unit.spine)} capstone` : s.unit.kind === 'overview' ? `${shortSpine(s.unit.spine)} overview` : s.unit.title);
    const desc = [
      ...d.slots.map((s, i) => `${names[i]} (${s.m} min${s.part === 'start' ? ', continues next session' : s.part === 'cont' ? ', continued' : s.part === 'end' ? ', finish it' : ''}): ${opts.origin}${s.unit.url}`),
      `Mixed review (${d.review} min): ${opts.origin}/mix/`,
      'Short on time? Do 15 minutes: the mixed review and the first section of the note. The plan moves the rest.',
    ].join('\n');
    const endT = hh * 60 + mm + total;
    L.push(
      'BEGIN:VEVENT',
      `UID:study-${icsDate(d.day)}@sysadmin-learning-path`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(d.day)}T${hm(0)}`,
      `DTEND:${icsDate(endT >= 1440 ? d.day + 1 : d.day)}T${hm(total)}`,
      `SUMMARY:${icsEsc(`Study: ${names[0]}${names.length > 1 ? ` (+${names.length - 1} more)` : ''}`)}`,
      `DESCRIPTION:${icsEsc(desc)}`,
      `URL:${opts.origin}${d.slots[0].unit.url}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Study time', 'TRIGGER:-PT10M', 'END:VALARM',
      'END:VEVENT',
    );
  }
  for (const m of ms) {
    if (!Number.isFinite(m.day) || m.day < opts.from || m.kind === 'spine') continue;
    L.push(
      'BEGIN:VEVENT',
      `UID:milestone-${m.id.replace(/[^a-z0-9-]/gi, '-')}@sysadmin-learning-path`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(m.day)}`,
      `DTEND;VALUE=DATE:${icsDate(m.day + 1)}`,
      `SUMMARY:${icsEsc(`Milestone: ${m.label}`)}`,
      `DESCRIPTION:${icsEsc(`${m.detail} Planned date; it moves with your pace. ${opts.origin}/dashboard/#calendar`)}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
