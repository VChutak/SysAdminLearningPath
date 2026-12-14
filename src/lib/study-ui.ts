// Runs on every page: due-card badge, sidebar progress, note status control,
// interactive checklists and copy buttons on code blocks.
import { getState, subscribe, update, now, today, logActivity, getStatus, statusText } from './progress-client';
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

/* ---------- sync status: a small chip, the full story in its tooltip ---------- */
const CLOUD_OFF = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.35 10.04A7.49 7.49 0 0 0 12 4c-1.48 0-2.85.43-4.01 1.17l1.46 1.46A5.497 5.497 0 0 1 17.5 11.5v.5H19c1.66 0 3 1.34 3 3 0 1.13-.64 2.11-1.56 2.62l1.45 1.45C23.16 18.16 24 16.68 24 15c0-2.64-2.05-4.78-4.65-4.96zM3 5.27l2.75 2.74C2.56 8.15 0 10.77 0 14c0 3.31 2.69 6 6 6h11.73l2 2L21 20.73 4.27 4 3 5.27zM7.73 10l8 8H6c-2.21 0-4-1.79-4-4s1.79-4 4-4h1.73z"/></svg>';
const CLOUD_OK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM10 17l-3.5-3.5 1.41-1.41L10 14.17 15.18 9l1.41 1.41L10 17z"/></svg>';
function renderSync() {
  const st = getStatus();
  const short =
    st.kind === 'local' ? 'This device only'
      : st.kind === 'syncing' ? 'Syncing…'
      : st.kind === 'error' ? 'Sync failed'
      : `Synced ${new Date(st.at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  const icon = st.kind === 'local' || st.kind === 'error' ? CLOUD_OFF : CLOUD_OK;
  document.querySelectorAll<HTMLElement>('[data-sync-status]').forEach((el) => {
    el.classList.add('sync-chip');
    el.dataset.kind = st.kind;
    el.title = statusText(st);
    // while local, the chip is the way to turn syncing on
    el.innerHTML = st.kind === 'local'
      ? `<button type="button" data-unlock="Syncing your progress across devices needs your edit password.">${icon}<span>${short}</span></button>`
      : `${icon}<span>${short}</span>`;
  });
}
subscribe(renderSync);
renderSync();

/* ---------- long intros: two lines on phones, tap for the rest ---------- */
document.querySelectorAll<HTMLElement>('.exam-intro').forEach((p) => {
  if ((p.textContent || '').length < 140) return;
  p.classList.add('clamp');
  p.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a, button')) return;
    p.classList.remove('clamp');
  });
});
