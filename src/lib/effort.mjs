// Study time of a note, used by the "where am I" strip, the weekly plan and the
// learning calendar. Two numbers:
//
//   raw   the old optimistic estimate: reading at 200 words a minute (code blocks
//         counted at half their words) plus 5 minutes per checklist task.
//   total the realistic estimate, weighted by the note's `difficulty:` frontmatter.
//         Technical text you type along with reads slower than prose, and hands-on
//         tasks take longer on a fresh VM than the happy path suggests:
//
//            level    reading speed   per hands-on task
//            easy     160 words/min     6 min
//            medium   130 words/min     9 min
//            hard     110 words/min    13 min
//
// The calendar later compares this with your real pace and corrects its dates.
export const MIN_PER_TASK = 5;
export const LEVELS = {
  easy: { wpm: 160, task: 6, label: 'Easy' },
  medium: { wpm: 130, task: 9, label: 'Medium' },
  hard: { wpm: 110, task: 13, label: 'Hard' },
};
export const DEFAULT_LEVEL = 'medium';

export function readWords(body = '') {
  return body
    .replace(/```[\s\S]*?```/g, (m) => 'w '.repeat(Math.ceil(m.split(/\s+/).length / 2)))
    .split(/\s+/)
    .filter(Boolean).length;
}

/** Effort of a note body at a difficulty level ('easy' | 'medium' | 'hard'). */
export function noteEffort(body = '', level = DEFAULT_LEVEL) {
  const lv = LEVELS[level] ? level : DEFAULT_LEVEL;
  const words = readWords(body);
  const read = Math.max(1, Math.round(words / 200));
  const tasks = (body.match(/^\s*[-*] \[ \]/gm) || []).length;
  const raw = read + tasks * MIN_PER_TASK;
  const total = Math.max(1, Math.round(words / LEVELS[lv].wpm + tasks * LEVELS[lv].task));
  return { words, read, tasks, raw, total, level: lv };
}

/** 135 -> "2 h 15 min", 40 -> "40 min" */
export function fmtMinutes(m) {
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`;
}
