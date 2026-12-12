/** State kosong, memuat (skeleton), dan galat. Teks selalu di-escape; `action` = HTML tombol yang sudah aman. */
import { esc } from '../utils.js';
import { icon } from './icon.js';

export const emptyHTML = (title, text = '', action = '') =>
  `<div class="empty">${icon('star4', 'i-sm')}<strong>${esc(title)}</strong>${text ? `<p>${esc(text)}</p>` : ''}${action}</div>`;

export const loadingHTML = (label = 'Memuat…') =>
  `<div class="skel" role="status"><span class="sr-only">${esc(label)}</span><i></i><i></i><i></i></div>`;

export const errorHTML = (msg, title = 'Belum bisa dimuat') =>
  `<div class="alert error" role="alert"><div><b>${esc(title)}</b><p>${esc(msg || 'Coba muat ulang beberapa saat lagi.')}</p></div><button type="button" class="btn secondary" data-retry>Coba lagi</button></div>`;

/** Tombol aksi untuk emptyHTML: `data-*` dari objek attrs. */
export const actionBtn = (label, attrs = '', cls = 'primary') =>
  `<button type="button" class="btn ${cls}" ${attrs}>${esc(label)}</button>`;
