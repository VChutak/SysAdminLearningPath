// Rough study time of a note, used by the "where am I" strip and the weekly plan.
// Reading: about 200 words a minute, code blocks counted at half their words.
// Hands-on: about 5 minutes per checklist task.
export const MIN_PER_TASK = 5;

export function readWords(body = '') {
  return body
    .replace(/```[\s\S]*?```/g, (m) => 'w '.repeat(Math.ceil(m.split(/\s+/).length / 2)))
    .split(/\s+/)
    .filter(Boolean).length;
}

export function noteEffort(body = '') {
  const words = readWords(body);
  const read = Math.max(1, Math.round(words / 200));
  const tasks = (body.match(/^\s*[-*] \[ \]/gm) || []).length;
  return { words, read, tasks, total: read + tasks * MIN_PER_TASK };
}

/** 135 -> "2 h 15 min", 40 -> "40 min" */
export function fmtMinutes(m) {
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`;
}
