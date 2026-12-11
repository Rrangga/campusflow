/** Menu dropdown kecil (ellipsis). items: [{ label, icon?, danger?, run }]. Esc / klik luar menutup. */
import { esc } from '../utils.js';
import { icon } from './icon.js';

let current = null;

export function closeMenu({ restore = false } = {}) {
  if (!current) return;
  const { el, anchor, cleanup } = current;
  current = null;
  cleanup();
  el.remove();
  anchor.setAttribute('aria-expanded', 'false');
  if (restore) anchor.focus();
}

export function openMenu(anchor, items) {
  const reopen = current?.anchor === anchor;
  closeMenu();
  if (reopen) return;
  const el = document.createElement('div');
  el.className = 'menu';
  el.setAttribute('role', 'menu');
  el.innerHTML = items
    .map(
      (it, i) =>
        `<button type="button" role="menuitem" data-i="${i}"${it.danger ? ' class="danger"' : ''}>${it.icon ? icon(it.icon) : ''}${esc(it.label)}</button>`,
    )
    .join('');
  document.body.append(el);
  const r = anchor.getBoundingClientRect();
  const h = el.offsetHeight;
  const top = r.bottom + 4 + h > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4;
  el.style.top = `${top}px`;
  el.style.left = `${Math.max(8, Math.min(r.right - 220, innerWidth - 228))}px`;
  anchor.setAttribute('aria-expanded', 'true');
  const buttons = [...el.querySelectorAll('button')];
  buttons[0]?.focus();
  const onClick = (e) => {
    const b = e.target.closest('.menu button');
    if (b && el.contains(b)) {
      closeMenu({ restore: true });
      items[Number(b.dataset.i)].run();
    } else if (!anchor.contains(e.target)) closeMenu();
  };
  const onKey = (e) => {
    const i = buttons.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeMenu({ restore: true });
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = buttons.length;
      buttons[(i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n].focus();
    } else if (e.key === 'Tab') closeMenu();
  };
  // Tutup saat halaman bergulir, tapi abaikan event scroll tanpa perpindahan (mis. akibat fokus).
  const onScroll = () => {
    if (Math.abs(anchor.getBoundingClientRect().top - r.top) > 2) closeMenu();
  };
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
  addEventListener('scroll', onScroll, { passive: true, capture: true });
  addEventListener('resize', onScroll);
  current = {
    el,
    anchor,
    cleanup: () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      removeEventListener('scroll', onScroll, { capture: true });
      removeEventListener('resize', onScroll);
    },
  };
}
