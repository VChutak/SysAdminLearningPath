// Lesson mode: a long note shown one "## " section at a time, with Back/Next,
// an estimate per lesson and the place remembered per note. The page itself is
// unchanged: other sections are only hidden (class lesson-hidden), so links,
// ticks, flashcards and search work as before. Turned on or off for all notes
// with one switch (synced preference "lesson-mode").
import { setPref, getState, update, now, today, logActivity } from './progress-client';
import { schedule, type Grade } from './srs';
import { syncStatus } from './mastery';

// header settings switch: lesson mode is on by default, stored as a synced preference
const lessonSwitch = document.getElementById('lesson-on') as HTMLInputElement | null;
if (lessonSwitch) {
  lessonSwitch.checked = localStorage.getItem('lesson-mode') !== '0';
  lessonSwitch.addEventListener('change', () => setPref('lesson-mode', lessonSwitch.checked ? '1' : '0'));
}

const article = document.querySelector<HTMLElement>('article.note-body[data-lessons]');
const SKIP = /^(connections|sub-pages)$/i;

if (article) {
  const kids = [...article.children] as HTMLElement[];
  type L = { title: string; els: HTMLElement[] };
  const lessons: L[] = [];
  let intro: HTMLElement[] = [];
  let cur: L | null = null;
  const tail: HTMLElement[] = []; // Connections etc.: shown with the last lesson
  let inTail = false;
  for (const el of kids) {
    if (el.tagName === 'H2') {
      const t = (el.textContent || '').trim();
      inTail = SKIP.test(t);
      if (!inTail) lessons.push((cur = { title: t.replace(/^\d+\.\s*/, ''), els: [] }));
    }
    if (inTail) tail.push(el);
    else if (cur) cur.els.push(el);
    else intro.push(el);
  }

  if (lessons.length >= 3) {
    const slug = document.body.dataset.slug || location.pathname.replace(/^\/|\/$/g, '') || 'index';
    const POS = `lesson-pos:${slug}`;

    // switch, in the header settings menu (on unless turned off)
    const on = document.getElementById('lesson-on') as HTMLInputElement;

    // pager, at the end of the note
    const pager = document.createElement('nav');
    pager.className = 'lesson-pager';
    pager.setAttribute('aria-label', 'Lessons');
    pager.setAttribute('data-pagefind-ignore', '');
    pager.innerHTML = `<button type="button" class="btn-tonal" data-back>Back</button><div class="lesson-info"><b></b><span class="lesson-dots"></span></div><button type="button" class="btn-filled" data-next>Next</button>`;
    article.after(pager);
    const dots = pager.querySelector('.lesson-dots')!;
    lessons.forEach((l, i) => {
      const d = document.createElement('button');
      d.type = 'button';
      d.title = `${i + 1}. ${l.title}`;
      d.setAttribute('aria-label', d.title);
      d.addEventListener('click', () => show(i, true));
      dots.append(d);
    });

    let at = Math.min(lessons.length - 1, Math.max(0, parseInt(localStorage.getItem(POS) || '0', 10) || 0));
    const all = [...intro, ...lessons.flatMap((l) => l.els), ...tail];
    function show(i: number, scroll = false) {
      if (panel) (panel.remove(), (panel = null));
      at = i;
      localStorage.setItem(POS, String(i));
      const visible = new Set<HTMLElement>([...(i === 0 ? intro : []), ...lessons[i].els, ...(i === lessons.length - 1 ? tail : [])]);
      for (const e of all) e.classList.toggle('lesson-hidden', !visible.has(e));
      pager.querySelector('b')!.textContent = `Lesson ${i + 1} of ${lessons.length}: ${lessons[i].title}`;

      (pager.querySelector('[data-back]') as HTMLButtonElement).disabled = i === 0;
      const next = pager.querySelector('[data-next]') as HTMLButtonElement;
      next.textContent = i === lessons.length - 1 ? 'Done' : 'Next';
      [...dots.children].forEach((d, k) => d.classList.toggle('on', k <= i));
      // the checkpoint belongs to the end of the note: only on the last lesson
      checkpointFor(i < lessons.length - 1);
      if (scroll) (i === 0 ? article : lessons[i].els[0]).scrollIntoView({ block: 'start' });
    }
    function checkpointFor(hide: boolean) {
      const cp = document.getElementById('checkpoint');
      if (!cp) return;
      cp.classList.toggle('lesson-hidden', hide);
      document.dispatchEvent(new CustomEvent('lesson:change'));
    }
    function apply() {
      pager.hidden = !on.checked;
      if (on.checked) show(at);
      else {
        for (const e of all) e.classList.remove('lesson-hidden');
        checkpointFor(false);
      }
    }
    pager.querySelector('[data-back]')!.addEventListener('click', () => at > 0 && show(at - 1, true));
    const advance = () => {
      if (at < lessons.length - 1) show(at + 1, true);
      else document.getElementById('checkpoint')?.scrollIntoView({ block: 'start' });
    };
    pager.querySelector('[data-next]')!.addEventListener('click', () => {
      if (!quickCheck(at, advance)) advance();
    });

    /* ---- quick recall check: the lesson's own flashcards before moving on ---- */
    const byLesson: Record<string, string[]> = JSON.parse(document.getElementById('lesson-cards')?.textContent || '{}');
    const cardData: { id: string; q: string; a: string }[] = JSON.parse(document.getElementById('cp-data')?.textContent || '[]');
    const asked = new Set<string>(JSON.parse(sessionStorage.getItem(`lesson-asked:${slug}`) || '[]'));
    const key = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    let panel: HTMLElement | null = null;
    /** Shows the check and returns true, or returns false when there is nothing to ask. */
    function quickCheck(i: number, then: () => void): boolean {
      if (panel) return true;
      const s = getState();
      const t = today();
      // only new or due cards, so the check never upsets your review schedule
      const list = (byLesson[key(lessons[i].title)] || [])
        .filter((id) => !asked.has(id) && (!s.cards[id] || s.cards[id].due <= t))
        .map((id) => cardData.find((c) => c.id === id))
        .filter(Boolean) as typeof cardData;
      if (!list.length) return false;
      let k = 0;
      const p = (panel = document.createElement('section'));
      p.className = 'lesson-check';
      p.setAttribute('data-pagefind-ignore', '');
      p.setAttribute('aria-label', 'Quick check');
      p.innerHTML = `<div class="lc-head"><b>Quick check</b><span class="muted" data-n></span></div>
        <p class="muted lc-sub">Answer from memory, then check. This counts as a normal flashcard review.</p>
        <div class="cp-q" data-q></div><div class="cp-a note-body" data-a hidden></div>
        <div class="cp-row" data-show-row><button type="button" class="btn-tonal" data-show>Show answer</button><button type="button" class="btn-text" data-skip>Skip the check</button></div>
        <div class="cp-row" data-grade-row hidden>${['Again', 'Hard', 'Good', 'Easy'].map((g, n) => `<button type="button" class="chip" data-g="${n + 1}">${g}</button>`).join('')}</div>`;
      lessons[i].els[lessons[i].els.length - 1].after(p);
      const $ = (sel: string) => p.querySelector<HTMLElement>(sel)!;
      const close = () => {
        p.remove();
        panel = null;
        sessionStorage.setItem(`lesson-asked:${slug}`, JSON.stringify([...asked]));
        then();
      };
      const card = () => {
        const c = list[k];
        if (!c) return close();
        $('[data-n]').textContent = `${k + 1} of ${list.length}`;
        $('[data-q]').innerHTML = c.q;
        $('[data-a]').innerHTML = c.a;
        $('[data-a]').hidden = true;
        $('[data-show-row]').hidden = false;
        $('[data-grade-row]').hidden = true;
      };
      $('[data-show]').addEventListener('click', () => {
        $('[data-a]').hidden = false;
        $('[data-show-row]').hidden = true;
        $('[data-grade-row]').hidden = false;
      });
      $('[data-skip]').addEventListener('click', close);
      p.querySelectorAll<HTMLButtonElement>('[data-g]').forEach((b) =>
        b.addEventListener('click', () => {
          const c = list[k];
          const g = Number(b.dataset.g) as Grade;
          const d = today();
          update((st) => {
            const prev = st.cards[c.id];
            logActivity(st);
            if (!prev) st.meta[`new:${d}`] = { n: (st.meta[`new:${d}`]?.n || 0) + 1, u: now() };
            st.cards[c.id] = schedule(prev, g, d, now());
          });
          asked.add(c.id);
          syncStatus(slug);
          k++;
          card();
        }),
      );
      card();
      p.scrollIntoView({ block: 'center' });
      return true;
    }
    on.addEventListener('change', apply);

    // a link, search hit or table-of-contents jump into another lesson opens that lesson
    const lessonOf = (el: Element | null) => {
      if (!el) return -1;
      const top = all.find((e) => e === el || e.contains(el));
      return top ? lessons.findIndex((l) => l.els.includes(top)) : -1;
    };
    const follow = () => {
      if (!on.checked || !location.hash) return;
      const t = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      const k = lessonOf(t);
      if (k >= 0 && k !== at) (show(k), t!.scrollIntoView({ block: 'start' }));
    };
    article.addEventListener('reveal', (e) => {
      const k = lessonOf(e.target as Element);
      if (on.checked && k >= 0 && k !== at) show(k);
    });
    addEventListener('hashchange', follow);
    apply();
    follow();
  }
}
