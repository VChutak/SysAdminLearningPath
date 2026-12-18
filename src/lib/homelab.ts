// Homelab project page: how ready you are for each stage, from the notes you
// have practised or learned, and how far each stage is. Advice only: nothing
// is locked. The overview goes above the first lesson, each chip on its stage.
import { getState, subscribe } from './progress-client';

type Note = { slug: string; title: string; url: string; spine: string; isSpine: boolean; planned: boolean };
type Stage = { n: number; title: string; h: HTMLElement; notes: Note[]; boxes: HTMLInputElement[] };

const article = document.querySelector<HTMLElement>('article.note-body');
const DONE = new Set(['practised', 'learned']);
const READY_AT = 0.8;

if (article && (document.body.dataset.slug || location.pathname.replace(/^\/|\/$/g, '')) === 'homelab-project') {
  const heads = [...article.querySelectorAll<HTMLElement>(':scope > h2')].filter((h) => /^Stage \d+:/.test(h.textContent || ''));
  const overview = document.createElement('section');
  overview.className = 'hl-overview';
  overview.setAttribute('data-pagefind-ignore', '');
  article.querySelector(':scope > h2')?.before(overview);

  fetch('/data/study.json')
    .then((r) => r.json())
    .then((data: { notes: Note[] }) => {
      const notes = data.notes.filter((n) => !n.planned);
      const bySlug = new Map(notes.map((n) => [n.slug, n]));
      const spineNo = (t: string) => t.match(/^([DS]?\d{2}) - /)?.[1] || '';
      // a spine counts as its sub-notes; "A to B" between two spines takes every spine in between
      const expand = (slugs: string[], text: string) => {
        const out = new Set<string>();
        const spines = slugs.map((s) => bySlug.get(s)).filter((n): n is Note => !!n && n.isSpine);
        const range = /\]\]\s*to\s*\[\[/.test(text) && spines.length >= 2 ? [spineNo(spines[0].title), spineNo(spines[1].title)] : null;
        const want = new Set(slugs);
        if (range) for (const n of notes) if (n.isSpine && spineNo(n.title) >= range[0] && spineNo(n.title) <= range[1] && spineNo(n.title)[0] === range[0][0]) want.add(n.slug);
        for (const s of want) {
          const n = bySlug.get(s);
          if (!n) continue;
          if (n.isSpine) {
            for (const c of notes) if (!c.isSpine && c.spine === n.title) out.add(c.slug);
          } else out.add(n.slug);
        }
        return [...out].map((s) => bySlug.get(s)!);
      };

      const stages: Stage[] = heads.map((h) => {
        const parts: Element[] = [];
        for (let el = h.nextElementSibling; el && el.tagName !== 'H2'; el = el.nextElementSibling) parts.push(el);
        const read = parts.find((p) => /^Read first/.test(p.textContent || ''));
        const slugs = read ? [...read.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')].map((a) => a.getAttribute('href')!.replace(/^\/|\/$/g, '').split('#')[0]) : [];
        const boxes = parts.flatMap((p) => [...p.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]);
        const m = (h.textContent || '').match(/^Stage (\d+):\s*(.+)$/)!;
        return { n: Number(m[1]), title: m[2].trim(), h, notes: expand(slugs, read?.innerHTML.replace(/<a [^>]*>/g, '[[').replace(/<\/a>/g, ']]') || ''), boxes };
      });

      function render() {
        const st = getState();
        const info = stages.map((s) => {
          const done = s.notes.filter((n) => DONE.has(st.notes[n.slug]?.s as string)).length;
          const started = s.notes.filter((n) => st.notes[n.slug]?.s && st.notes[n.slug].s !== 'none').length;
          const ticked = s.boxes.filter((b) => b.checked).length;
          const ratio = s.notes.length ? done / s.notes.length : 1;
          const finished = s.boxes.length > 0 && ticked === s.boxes.length;
          const next = s.notes.find((n) => !DONE.has(st.notes[n.slug]?.s as string));
          const state = finished ? 'done' : ratio >= READY_AT ? 'ready' : started ? 'progress' : 'notyet';
          return { s, done, ticked, ratio, finished, next, state };
        });
        const nextUp = info.find((x) => x.state === 'ready');
        const label = (x: (typeof info)[number]) =>
          x.state === 'done' ? 'Finished'
            : x.state === 'ready' ? (x === nextUp ? 'Next up' : 'Ready')
            : x.state === 'progress' ? `Preparing: ${x.done} of ${x.s.notes.length} notes`
            : `Not yet: ${x.done} of ${x.s.notes.length} notes`;
        const chip = (x: (typeof info)[number]) => `<span class="hl-chip hl-${x === nextUp ? 'next' : x.state}">${label(x)}</span>`;
        const nextNote = (x: (typeof info)[number]) =>
          x.state === 'progress' || x.state === 'notyet' ? (x.next ? `Next note: <a href="${x.next.url}">${x.next.title}</a>` : '') : '';

        overview.innerHTML = `<h2 class="hl-ov-h">Your stages</h2><ol class="hl-list">${info
          .map((x) => `<li class="${x === nextUp ? 'on' : ''}"><a class="hl-name" href="#${x.s.h.id}" data-stage="${x.s.n}">Stage ${x.s.n}: ${x.s.title}</a>${chip(x)}<span class="hl-meta">${x.ticked} of ${x.s.boxes.length} tasks</span><div class="hl-bar" title="${x.done} of ${x.s.notes.length} notes practised or learned"><i style="width:${Math.round(x.ratio * 100)}%"></i></div></li>`)
          .join('')}</ol><p class="muted hl-note">Ready means you have practised or learned at least ${READY_AT * 100}% of the notes the stage builds on. It is advice: you can start any stage.</p>`;

        for (const x of info) {
          let bar = x.s.h.nextElementSibling as HTMLElement | null;
          if (!bar?.classList.contains('hl-stage')) {
            bar = document.createElement('div');
            bar.className = 'hl-stage';
            bar.setAttribute('data-pagefind-ignore', '');
            x.s.h.after(bar);
          }
          const nn = nextNote(x);
          bar.innerHTML = `${chip(x)}<span class="hl-meta">${x.done} of ${x.s.notes.length} notes ready · ${x.ticked} of ${x.s.boxes.length} tasks done</span>${nn ? `<span class="hl-meta">${nn}</span>` : ''}`;
        }
      }
      render();
      subscribe(render);
      for (const s of stages) for (const b of s.boxes) b.addEventListener('change', render);
    })
    .catch(() => overview.remove());
}
