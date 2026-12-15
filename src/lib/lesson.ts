// Lesson mode: a long note shown one "## " section at a time, with Back/Next,
// an estimate per lesson and the place remembered per note. The page itself is
// unchanged: other sections are only hidden (class lesson-hidden), so links,
// ticks, flashcards and search work as before. Turned on or off for all notes
// with one switch (synced preference "lesson-mode").
import { setPref } from './progress-client';
import { MIN_PER_TASK } from './effort.mjs';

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
    const slug = location.pathname.replace(/^\/|\/$/g, '') || 'index';
    const POS = `lesson-pos:${slug}`;
    const minutes = (els: HTMLElement[]) => {
      let words = 0, tasks = 0;
      for (const e of els) {
        const code = [...e.querySelectorAll('pre')].reduce((n, p) => n + (p.textContent || '').split(/\s+/).length, 0);
        words += (e.textContent || '').split(/\s+/).filter(Boolean).length - code / 2;
        tasks += e.querySelectorAll('input[type=checkbox]').length;
      }
      return Math.max(1, Math.round(words / 200 + tasks * MIN_PER_TASK));
    };
    const mins = lessons.map((l, i) => minutes(i === 0 ? [...intro, ...l.els] : l.els));

    // switch, above the note
    const sw = document.createElement('div');
    sw.className = 'lesson-switch';
    sw.setAttribute('data-pagefind-ignore', '');
    sw.innerHTML = `<label><input type="checkbox" id="lesson-on" /> Lesson mode</label><span class="muted">${lessons.length} lessons, one at a time</span>`;
    article.before(sw);
    const on = sw.querySelector<HTMLInputElement>('#lesson-on')!;

    // pager, at the end of the note
    const pager = document.createElement('nav');
    pager.className = 'lesson-pager';
    pager.setAttribute('aria-label', 'Lessons');
    pager.setAttribute('data-pagefind-ignore', '');
    pager.innerHTML = `<button type="button" class="btn-tonal" data-back>Back</button><div class="lesson-info"><b></b><span class="muted"></span><span class="lesson-dots"></span></div><button type="button" class="btn-filled" data-next>Next</button>`;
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
      at = i;
      localStorage.setItem(POS, String(i));
      const visible = new Set<HTMLElement>([...(i === 0 ? intro : []), ...lessons[i].els, ...(i === lessons.length - 1 ? tail : [])]);
      for (const e of all) e.classList.toggle('lesson-hidden', !visible.has(e));
      pager.querySelector('b')!.textContent = `Lesson ${i + 1} of ${lessons.length}: ${lessons[i].title}`;
      const left = mins.slice(i).reduce((a, b) => a + b, 0);
      pager.querySelector('.lesson-info .muted')!.textContent = `about ${mins[i]} min · ${left} min left in this note`;
      (pager.querySelector('[data-back]') as HTMLButtonElement).disabled = i === 0;
      const next = pager.querySelector('[data-next]') as HTMLButtonElement;
      next.textContent = i === lessons.length - 1 ? 'Done' : 'Next';
      [...dots.children].forEach((d, k) => d.classList.toggle('on', k <= i));
      if (scroll) (i === 0 ? sw : lessons[i].els[0]).scrollIntoView({ block: 'start' });
    }
    function apply() {
      pager.hidden = !on.checked;
      if (on.checked) show(at);
      else for (const e of all) e.classList.remove('lesson-hidden');
    }
    pager.querySelector('[data-back]')!.addEventListener('click', () => at > 0 && show(at - 1, true));
    pager.querySelector('[data-next]')!.addEventListener('click', () => {
      if (at < lessons.length - 1) show(at + 1, true);
      else document.getElementById('checkpoint')?.scrollIntoView({ block: 'start' });
    });
    on.checked = localStorage.getItem('lesson-mode') === '1';
    on.addEventListener('change', () => {
      setPref('lesson-mode', on.checked ? '1' : '0');
      apply();
    });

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
