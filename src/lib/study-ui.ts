// Runs on every page: due-card badge, sidebar progress, note status control,
// interactive checklists and copy buttons on code blocks.
import { getState, subscribe, update, now, today, logActivity } from './progress-client';
import { lineHash } from './linehash.mjs';

const spineMap: Record<string, string[]> = JSON.parse(document.getElementById('spine-map')?.textContent || '{}');
const slug = document.body.dataset.slug || '';

/* ---------- badge + sidebar ---------- */
function render() {
  const s = getState();
  const t = today();
  const due = Object.values(s.cards).filter((c) => c.due <= t).length;
  document.querySelectorAll<HTMLElement>('[data-due-badge]').forEach((b) => {
    b.textContent = String(due);
    b.hidden = due === 0;
  });
  document.querySelectorAll<HTMLElement>('[data-note]').forEach((a) => {
    a.dataset.status = s.notes[a.dataset.note!]?.s || 'none';
  });
  document.querySelectorAll<HTMLElement>('[data-spine]').forEach((a) => {
    const notes = spineMap[a.dataset.spine!] || [];
    const learned = notes.filter((n) => s.notes[n]?.s === 'learned').length;
    const pct = notes.length ? Math.round((learned / notes.length) * 100) : 0;
    a.style.setProperty('--pct', `${pct}%`);
    a.title = notes.length ? `${learned} of ${notes.length} topics learned` : '';
    a.classList.toggle('has-progress', learned > 0);
  });
  document.querySelectorAll<HTMLElement>('[data-spine-count]').forEach((c) => {
    const notes = spineMap[c.dataset.spineCount!] || [];
    const learned = notes.filter((n) => s.notes[n]?.s === 'learned').length;
    c.textContent = learned ? `${learned}/${notes.length}` : String(notes.length);
  });
  // note status control
  const st = s.notes[slug]?.s || 'none';
  document.querySelectorAll<HTMLButtonElement>('#note-status [data-status]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.status === st)));
  // checklists
  document.querySelectorAll<HTMLInputElement>('input[data-check]').forEach((i) => {
    const e = s.checks[i.dataset.check!];
    if (e) i.checked = !!e.d;
  });
}

/* ---------- note status ---------- */
document.querySelectorAll<HTMLButtonElement>('#note-status [data-status]').forEach((b) =>
  b.addEventListener('click', () =>
    update((s) => {
      s.notes[slug] = { s: b.dataset.status as any, u: now() };
      logActivity(s);
    }),
  ),
);

/* ---------- checklists ---------- */
const body = document.querySelector('.note-body');
if (body && slug) {
  const seen = new Map<string, number>();
  body.querySelectorAll<HTMLLIElement>('li.task-list-item').forEach((li) => {
    const input = li.querySelector<HTMLInputElement>(':scope > input[type=checkbox], :scope > p > input[type=checkbox]');
    if (!input) return;
    const clone = li.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('ul, ol').forEach((n) => n.remove());
    const text = (clone.textContent || '').replace(/\s+/g, ' ').trim();
    let id = `${slug}:${lineHash(text)}`;
    const k = (seen.get(id) || 0) + 1;
    seen.set(id, k);
    if (k > 1) id += `-${k}`;
    input.disabled = false;
    input.dataset.check = id;
    input.addEventListener('change', () =>
      update((s) => {
        s.checks[id] = { d: input.checked ? 1 : 0, u: now() };
        if (input.checked) logActivity(s);
        // ticking something off means you're working on this note
        if (input.checked && (!s.notes[slug] || s.notes[slug].s === 'none')) s.notes[slug] = { s: 'learning', u: now() };
      }),
    );
  });
}

/* ---------- copy buttons ---------- */
const COPY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>';
const DONE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>';
export function addCopyButton(pre: HTMLElement, getText = () => pre.querySelector('code')?.textContent || pre.textContent || '') {
  // The button sits on a wrapper, not inside the <pre>: the <pre> scrolls sideways
  // for long lines, and anything inside it would scroll away with the code.
  let wrap = pre.parentElement;
  if (!wrap?.classList.contains('code-wrap')) {
    wrap = document.createElement('div');
    wrap.className = 'code-wrap';
    // the block "+" and anchors look for these on the note's top-level blocks
    for (const a of ['data-src-end', 'data-src-hash']) {
      const v = pre.getAttribute(a);
      if (v != null) (wrap.setAttribute(a, v), pre.removeAttribute(a));
    }
    if (pre.classList.contains('fold-hidden')) (pre.classList.remove('fold-hidden'), wrap.classList.add('fold-hidden'));
    pre.replaceWith(wrap);
    wrap.appendChild(pre);
  }
  pre.querySelector(':scope > .copy-btn')?.remove();
  if (wrap.querySelector(':scope > .copy-btn')) return;
  const b = document.createElement('button');
  b.className = 'copy-btn';
  b.type = 'button';
  b.title = 'Copy';
  b.setAttribute('aria-label', 'Copy to clipboard');
  b.innerHTML = COPY;
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getText().replace(/\n$/, ''));
      b.innerHTML = DONE;
      b.classList.add('done');
      setTimeout(() => {
        b.innerHTML = COPY;
        b.classList.remove('done');
      }, 1500);
    } catch {}
  });
  wrap.appendChild(b);
}
document.querySelectorAll<HTMLElement>('.note-body pre').forEach((pre) => addCopyButton(pre));

render();
subscribe(render);
