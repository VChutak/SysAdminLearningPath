// Build time: which of a note's flashcards belong to which lesson ("## " section).
// Most cards sit in Self-Check / Read the Output at the end of a note; each is
// matched to the section it shares the most specific words and commands with.
// Lesson mode asks them right after that section (quick recall check).

const STOP = new Set(`the a an and or of to in on for with from by your you it its this that these those is are be as at
into one two three each any all every then than when what which who how why use using used make sure check find show
write read run set add get see their them they can does not out new real own about over only also you'll what's there
here have has had was were will would should could more most some such other into been being just like way many`.split(/\s+/));
const SKIP_TARGET = /(set up a practice area|read the output|self-check|cheat sheet|connections|sub-pages|further reading|quick reference|hands-on checklist)/i;

/** The key lesson.ts uses for a lesson: its heading text without the "N. " prefix. */
export const lessonKey = (t) => t.replace(/^\d+\.\s*/, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const strip = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');
function toks(s) {
  const out = new Map();
  const add = (w, n) => out.set(w, (out.get(w) || 0) + n);
  for (const c of s.match(/`[^`]+`/g) || []) for (const w of c.toLowerCase().match(/[a-z0-9_.\-/]{2,}/g) || []) add(w, 3);
  for (const w of s.replace(/`[^`]+`/g, ' ').toLowerCase().match(/[a-z][a-z0-9_\-]{2,}/g) || []) if (!STOP.has(w)) add(w, 1);
  return out;
}

/** Sections of a markdown body, split on "## " outside code fences. */
function sections(body) {
  const out = [];
  let fence = false;
  let cur = null;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = !fence && line.match(/^## (.+)$/);
    if (m) out.push((cur = { title: m[1].trim(), text: '' }));
    else if (cur) cur.text += line + '\n';
  }
  return out;
}

/**
 * @param body  the note's markdown
 * @param cards [{ id, q, a }] with HTML question and answer
 * @returns { [lessonKey]: cardId[] }, at most 3 cards per lesson
 */
export function lessonCards(body, cards, max = 3) {
  const secs = sections(body).filter((s) => !SKIP_TARGET.test(s.title));
  if (secs.length < 2 || !cards.length) return {};
  const st = secs.map((s) => toks(`${s.title}\n${s.title}\n${s.text}`));
  const df = new Map();
  for (const t of st) for (const w of t.keys()) df.set(w, (df.get(w) || 0) + 1);
  const n = secs.length;
  const size = st.map((t) => Math.sqrt(1 + [...t.values()].reduce((a, b) => a + b, 0) / 400));
  const picks = secs.map(() => []);
  for (const c of cards) {
    // question words count double: they say what the card is about
    const q = toks(strip(c.q) + ' ' + strip(c.q) + ' ' + strip(c.a));
    let best = -1, bs = 0, second = 0;
    st.forEach((t, i) => {
      let sc = 0;
      for (const [w, k] of q) if (t.has(w)) sc += Math.min(k, 4) * Math.log((n + 1) / df.get(w)) * (1 + Math.log(t.get(w)));
      sc /= size[i];
      if (sc > bs) (second = bs), (bs = sc), (best = i);
      else if (sc > second) second = sc;
    });
    // only clear matches: a card that fits everywhere fits nowhere
    if (best >= 0 && bs >= 6 && bs >= second * 1.25) picks[best].push({ id: c.id, sc: bs });
  }
  const out = {};
  secs.forEach((s, i) => {
    if (picks[i].length) out[lessonKey(s.title)] = picks[i].sort((a, b) => b.sc - a.sc).slice(0, max).map((x) => x.id);
  });
  return out;
}
