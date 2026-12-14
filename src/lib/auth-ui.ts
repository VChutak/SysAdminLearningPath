// Shared bits for the edit password: the toast, asking to unlock (with the
// reason shown in the unlock dialog), and what happens when the saved
// password stops working. Every tutor feature goes through these, so a locked
// site always behaves the same way: clicking the feature opens the unlock dialog.

export function toast(msg: string, ms = 4000) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.innerHTML = msg;
  t.hidden = false;
  clearTimeout((t as any)._h);
  if (ms) (t as any)._h = setTimeout(() => (t.hidden = true), ms);
}

export const isUnlocked = () => !!localStorage.getItem('editPassword');

/** Open the unlock dialog, saying why it is needed ("Verify my work uses the tutor"). */
export function requestUnlock(reason = '') {
  const r = document.getElementById('unlock-reason');
  if (r) {
    r.textContent = reason;
    r.hidden = !reason;
  }
  if (!isUnlocked()) document.getElementById('lock-btn')?.click();
}

/** The server said the saved password is wrong (it was changed or removed): forget it, and say so. */
export function passwordRejected() {
  if (!isUnlocked()) return;
  localStorage.removeItem('editPassword');
  document.documentElement.classList.remove('can-edit');
  toast('Your saved password no longer works (was it changed in Vercel?). Unlock again with the lock icon.', 8000);
}

// any [data-unlock] button opens the dialog, with its data-unlock text as the reason
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-unlock]');
  if (b) (e.preventDefault(), requestUnlock(b.dataset.unlock || ''));
});
