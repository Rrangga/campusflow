import { $$ } from './utils.js';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
let lastFocus = null;

export function openModal(modal) {
  lastFocus = document.activeElement;
  modal.classList.remove('hidden');
  const first =
    modal.querySelector('input:not([type=hidden]),select,textarea') || modal.querySelector(FOCUSABLE);
  first?.focus();
}

export function closeModal(modal) {
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  if (lastFocus instanceof HTMLElement && lastFocus.isConnected) lastFocus.focus();
  modal.dispatchEvent(new CustomEvent('modal:close'));
}

/** Tutup modal via [data-close-modal] / Esc, dan jebak fokus Tab di dalam modal. */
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
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
}
