/** Modal, drawer (desktop) dan bottom sheet (HP): satu mekanisme `.modal` + kelas `.hidden`. */
import { $$ } from '../utils.js';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const stack = [];

export function openModal(modal, { focus = true } = {}) {
  stack.push({ modal, back: document.activeElement });
  modal.classList.remove('hidden');
  document.body.classList.add('has-modal');
  if (!focus) return;
  const first =
    modal.querySelector('[autofocus]') ||
    modal.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea') ||
    modal.querySelector(FOCUSABLE);
  first?.focus();
}

export function closeModal(modal) {
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  const i = stack.findIndex((s) => s.modal === modal);
  const [entry] = i >= 0 ? stack.splice(i, 1) : [];
  if (!stack.length) document.body.classList.remove('has-modal');
  if (entry?.back instanceof HTMLElement && entry.back.isConnected) entry.back.focus();
  modal.dispatchEvent(new CustomEvent('modal:close'));
}

/** Tutup lewat [data-close-modal] / Esc, dan jebak fokus Tab di overlay teratas. */
export function initModals() {
  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-close-modal]');
    if (closer) closeModal(closer.closest('.modal'));
  });
  document.addEventListener('keydown', (e) => {
    const open = $$('.modal:not(.hidden)').pop();
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal(open);
    } else if (e.key === 'Tab') {
      const items = [...open.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (!open.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
}
