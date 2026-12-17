// Runs on every page: due-card badge, sidebar progress, note status control,
// interactive checklists and copy buttons on code blocks.
import { iconSvg, SYM } from './icons';
import { getState, subscribe, update, now, today, logActivity, getStatus, statusText, deviceName, onLeave } from './progress-client';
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
        // status follows the ticks: one ticked = learning, all ticked = learned
        const ids = [...body.querySelectorAll<HTMLInputElement>('input[data-check]')].map((i) => i.dataset.check!);
        const done = ids.filter((c) => s.checks[c]?.d).length;
        const cur = s.notes[slug]?.s || 'none';
        const want = done === ids.length ? 'learned' : done > 0 ? 'learning' : cur;
        if (want === 'learned' && cur !== 'learned') logActivity(s);
        if (want !== cur) s.notes[slug] = { s: want as any, u: now() };
      }),
    );
  });
}

/* ---------- lesson labs: paste the LAB line from `lab check` to tick the lab ---------- */
for (const box of document.querySelectorAll<HTMLElement>('.callout[data-callout="lab"]')) {
  const id = box.querySelector('.callout-title code')?.textContent?.trim();
  const tick = box.querySelector<HTMLInputElement>('input[type=checkbox]');
  if (!id || !tick) continue;
  const form = document.createElement('div');
  form.className = 'cap-verify lab-verify';
  form.setAttribute('data-pagefind-ignore', '');
  form.innerHTML = `<div class="field compact"><input type="text" placeholder=" " autocomplete="off" spellcheck="false" /><label>Paste the LAB line here</label></div>
    <button type="button" class="btn-tonal">Record</button><p class="muted" aria-live="polite"></p>`;
  (box.querySelector('.callout-content') || box).append(form);
  const input = form.querySelector('input')!, msg = form.querySelector('p')!;
  input.id = `lab-in-${id}`;
  form.querySelector('label')!.htmlFor = input.id;
  const go = () => {
    const m = input.value.trim().match(/^LAB\s+([a-z0-9-]+)\s+(PASS|FAIL)\b(.*)$/i);
    if (!m) return void (msg.textContent = `Paste the last line that "lab check ${id}" prints, for example: LAB ${id} PASS`);
    if (m[1] !== id) return void (msg.textContent = `That line is for the lab ${m[1]}; this one is ${id}.`);
    if (m[2].toUpperCase() !== 'PASS') return void (msg.textContent = `Not passed yet: checks ${m[3].trim()} failed. Fix them and run the check again.`);
    if (!tick.checked) (tick.checked = true, tick.dispatchEvent(new Event('change')));
    msg.textContent = 'Recorded as practiced.';
    input.value = '';
  };
  form.querySelector('button')!.addEventListener('click', go);
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
}

/* ---------- capstone: paste a verify script's result to tick tasks ---------- */
const checkIt = document.getElementById('check-it');
const capH = document.getElementById('capstone-task');
if (checkIt && capH && slug) {
  // the capstone's own task list: the first task list after the Capstone heading
  let el: Element | null = capH.nextElementSibling;
  let list: Element | null = null;
  while (el && el !== checkIt && !list) {
    if (el.matches('ul.contains-task-list, ul:has(> li.task-list-item)')) list = el;
    el = el.nextElementSibling;
  }
  // put the box at the end of the "Check it" part (before the next heading)
  let end: Element = checkIt;
  while (end.nextElementSibling && !/^H[1-3]$/.test(end.nextElementSibling.tagName)) end = end.nextElementSibling;
  const box = document.createElement('div');
  box.className = 'cap-verify';
  box.setAttribute('data-pagefind-ignore', '');
  box.innerHTML = `<div class="field compact"><input type="text" id="cap-code" placeholder=" " autocomplete="off" spellcheck="false" /><label for="cap-code">Paste the CAPSTONE line here</label></div>
    <button type="button" class="btn-tonal" id="cap-go">Tick passed tasks</button><p class="muted" id="cap-msg" aria-live="polite"></p>`;
  end.after(box);
  const code = (slug.match(/^(d?\d{2})-/i) || [])[1]?.toLowerCase();
  box.querySelector('#cap-go')!.addEventListener('click', () => {
    const msg = box.querySelector('#cap-msg')!;
    const v = (box.querySelector('#cap-code') as HTMLInputElement).value.trim();
    const m = v.match(/CAPSTONE\s+(d?\d{2})\s+PASS\s+([\d,]+|none)\s+FAIL\s+([\d,]+|none)/i);
    if (!m) return void (msg.textContent = 'That does not look like the last line of the script: CAPSTONE dNN PASS ... FAIL ...');
    if (code && m[1].toLowerCase() !== code) return void (msg.textContent = `That result is for ${m[1]}, this page is ${code}.`);
    const boxes = list ? [...list.querySelectorAll<HTMLInputElement>(':scope > li.task-list-item input[type=checkbox]')] : [];
    const passed = m[2] === 'none' ? [] : m[2].split(',').map(Number);
    const failed = m[3] === 'none' ? [] : m[3].split(',').map(Number);
    let ticked = 0;
    for (const n of passed) {
      const cb = boxes[n - 1];
      if (cb && !cb.checked) (cb.checked = true, cb.dispatchEvent(new Event('change')), ticked++);
    }
    msg.textContent = `${passed.length} passed${ticked ? ` (${ticked} newly ticked)` : ''}${failed.length ? `, still to do: ${failed.join(', ')}` : ', nothing failed'}. Tasks the script skips are yours to tick.`;
  });
}

/* ---------- copy buttons ---------- */
const COPY = iconSvg(SYM.copy, 18);
const DONE = iconSvg(SYM.check, 18);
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
const CLOUD_OFF = iconSvg(SYM.cloudOff, 16);
const CLOUD_OK = iconSvg(SYM.cloudDone, 16);
function renderSync() {
  const st = getStatus();
  const short =
    st.kind === 'local' ? 'This device only'
      : st.kind === 'syncing' ? 'Syncing…'
      : st.kind === 'error' ? (st.message === 'offline' ? 'Offline, saved here' : 'Sync failed')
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

/* ---------- focus mode: F toggles, Esc leaves ---------- */
const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
};
const focusBtn = document.getElementById('focus-btn');
function setFocus(on: boolean, hint = true) {
  document.documentElement.classList.toggle('focus-mode', on);
  focusBtn?.setAttribute('aria-pressed', String(on));
  try {
    sessionStorage.setItem('focus-mode', on ? '1' : '0');
  } catch {}
  if (on) document.body.classList.remove('nav-open');
  if (on && hint) {
    document.querySelector('.focus-hint')?.remove();
    const h = document.createElement('div');
    h.className = 'focus-hint';
    h.textContent = 'Focus mode. Press F or Esc to leave; move to the top for the menu.';
    document.body.append(h);
    setTimeout(() => h.remove(), 2800);
  }
}
if (focusBtn && document.querySelector('.note-body')) {
  focusBtn.addEventListener('click', () => setFocus(!document.documentElement.classList.contains('focus-mode')));
  if (sessionStorage.getItem('focus-mode') === '1') setFocus(true, false);
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || document.querySelector('dialog[open]')) return;
    const on = document.documentElement.classList.contains('focus-mode');
    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      setFocus(!on);
    } else if (e.key === 'Escape' && on) setFocus(false);
  });
  // touch screens can't hover: a tap near the top shows the bar for a moment
  document.addEventListener('touchstart', (e) => {
    if (!document.documentElement.classList.contains('focus-mode')) return;
    if (e.touches[0].clientY < 40) {
      document.documentElement.classList.add('focus-peek');
      setTimeout(() => document.documentElement.classList.remove('focus-peek'), 3000);
    }
  }, { passive: true });
}

/* ---------- typing on phones: hide the bottom bar so it doesn't ride the keyboard ---------- */
document.addEventListener('focusin', (e) => {
  if (isTyping(e.target)) document.body.classList.add('kb-open');
});
document.addEventListener('focusout', () => document.body.classList.remove('kb-open'));

/* ---------- reading: progress line, resume where you left off, jump to a task ---------- */
const article = document.querySelector<HTMLElement>('.note-body');
if (article && slug) {
  const line = document.createElement('div');
  line.className = 'read-line';
  document.body.append(line);
  const POS = 'pos:' + slug;
  const heads = () => [...article.querySelectorAll<HTMLElement>('h2[id], h3[id]')];
  const pct = () => {
    const r = article.getBoundingClientRect();
    const span = r.height - innerHeight * 0.6;
    return span <= 0 ? 100 : Math.max(0, Math.min(100, Math.round(((-r.top + 80) / span) * 100)));
  };
  let tick = 0;
  const onScroll = () => {
    if (tick) return;
    tick = requestAnimationFrame(() => {
      tick = 0;
      const p = pct();
      line.style.width = p + '%';
      // the last heading above the top of the screen
      let h: HTMLElement | null = null;
      for (const x of heads()) {
        if (x.getBoundingClientRect().top < 120) h = x;
        else break;
      }
      try {
        localStorage.setItem(POS, JSON.stringify({ id: h?.id || '', t: h?.textContent?.trim() || '', p, at: Date.now() }));
      } catch {}
    });
  };

  // ?task=<id>: scroll to that hands-on task and flash it (from Mixed review)
  const task = new URLSearchParams(location.search).get('task');
  const target = task ? document.querySelector<HTMLInputElement>(`input[data-check="${CSS.escape(task)}"]`)?.closest('li') : null;
  let saved: { id: string; t: string; p: number; at: number; dev?: string } | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(POS) || 'null');
  } catch {}
  // the place you reached on another device, when that is newer
  const far = getState().sessions[POS];
  if (far && !far.end && far.u > (saved?.at || 0)) saved = { id: far.id, t: far.t, p: far.p, at: far.u, dev: far.dev !== deviceName() ? far.dev : undefined };
  // leaving the page: share the place with your other devices (one save per visit, not per scroll)
  onLeave(() => {
    let cur: { id: string; t: string; p: number } | null = null;
    try {
      cur = JSON.parse(localStorage.getItem(POS) || 'null');
    } catch {}
    const prev = getState().sessions[POS];
    if (!cur || (prev && prev.id === cur.id && prev.p === cur.p)) return;
    update((s) => {
      s.sessions[POS] = { id: cur!.id, t: cur!.t, p: cur!.p, dev: deviceName(), u: now() };
    });
  });
  if (target) {
    target.classList.add('flash-target');
    // folded sections open themselves when something inside is targeted
    // after the other scripts (folding) are wired
    setTimeout(() => {
      target.dispatchEvent(new CustomEvent('reveal', { bubbles: true }));
      target.scrollIntoView({ block: 'center' });
    }, 50);
  } else if (saved && !location.hash && saved.p >= 5 && saved.p <= 95 && saved.id && document.getElementById(saved.id)) {
    const bar = document.createElement('div');
    bar.className = 'resume-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML = `<span>Continue from <b></b>${saved.dev ? ` <i class="resume-dev"></i>` : ''}?</span><button type="button" data-go>Continue</button><button type="button" class="plain" data-x aria-label="Dismiss">Dismiss</button>`;
    bar.querySelector('b')!.textContent = saved.t || 'where you were';
    const dev = bar.querySelector('.resume-dev');
    if (dev) dev.textContent = `(on your ${saved.dev})`;
    document.body.append(bar);
    const close = () => bar.remove();
    bar.querySelector('[data-go]')!.addEventListener('click', () => {
      const el = document.getElementById(saved!.id);
      el?.dispatchEvent(new CustomEvent('reveal', { bubbles: true }));
      el?.scrollIntoView({ block: 'start' });
      close();
    });
    bar.querySelector('[data-x]')!.addEventListener('click', close);
    setTimeout(close, 12000);
    // reading on by yourself also answers the question
    addEventListener('scroll', () => scrollY > 400 && close(), { passive: true });
  }
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}

/* ---------- offline: a service worker caches the pages and data you've opened ---------- */
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
