/** Ikon dari sprite Lucide. Naikkan versi ?v= bila sprite.svg berubah (di-cache 30 hari). */
const SPRITE = '/icons/sprite.svg?v=1';

/** @param {string} name id simbol, mis. 'bell' @param {string} [cls] kelas tambahan, mis. 'i-sm' */
export const icon = (name, cls = '') =>
  `<svg class="i${cls ? ` ${cls}` : ''}" aria-hidden="true"><use href="${SPRITE}#${name}"/></svg>`;
