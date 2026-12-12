/** Potongan tampilan data padat untuk panel peneliti dan kelas: stat, bar progres, bar persentase, paginasi. */
import { $, $$, clock, esc, shortDate } from '../utils.js';
import { icon } from './icon.js';

export const pct = (n) => `${String(n).replace('.', ',')}%`;
/** "Kam, 10 Des · 23.59" */
export const dateTime = (iso, tz) => `${shortDate(iso, tz)} · ${clock(iso, tz)}`;

/** items: [[angka, label, kelas warna?]] */
export const statsHTML = (items) =>
  `<div class="stats">${items.map(([n, label, cls = '']) => `<div class="stat"><b class="${cls}">${esc(n)}</b><span>${esc(label)}</span></div>`).join('')}</div>`;

/** Bar bertumpuk Belum/Proses/Selesai dari { todo, doing, done, total }. */
export function progressHTML(p) {
  const w = (n) => (p.total ? (n / p.total) * 100 : 0);
  const text = `Belum ${p.todo} · Proses ${p.doing} · Selesai ${p.done}`;
  return `<div class="stackbar" aria-hidden="true">${['todo', 'doing', 'done'].map((k) => (p[k] ? `<i class="sb-${k}" data-w="${w(p[k])}"></i>` : '')).join('')}</div><small>${text}</small>`;
}

export const barHTML = (label, count, percent) =>
  `<div class="hbar"><span>${esc(label)}</span><b>${esc(`${count} · ${pct(percent)}`)}</b><div class="bar" aria-hidden="true"><i data-w="${Number(percent) || 0}"></i></div></div>`;

/** Lebar bar di-set lewat CSSOM (CSP melarang style inline). */
export const sizeBars = (root) =>
  $$('[data-w]', root).forEach((el) => (el.style.width = `${Math.min(100, Number(el.dataset.w))}%`));

export const menuBtn = (attr, id, label) =>
  `<button type="button" class="icon-btn" ${attr}="${esc(id)}" aria-label="${esc(label)}">${icon('ellipsis')}</button>`;
export const backBtn = (attr, label) =>
  `<button type="button" class="btn ghost sm" ${attr}>${icon('chevron-left', 'i-sm')}${esc(label)}</button>`;

export const tableHTML = (heads, rows) =>
  `<div class="card table-wrap"><table class="table cards"><thead><tr>${heads.map((h) => `<th scope="col">${h || '<span class="sr-only">Aksi</span>'}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

export const pagerHTML = (id, label) =>
  `<nav class="pager" id="${id}" aria-label="${esc(label)}" hidden><button type="button" data-page-step="-1" aria-label="Halaman sebelumnya">${icon('chevron-left')}</button><span class="small"></span><button type="button" data-page-step="1" aria-label="Halaman berikutnya">${icon('chevron-right')}</button></nav>`;

export function syncPager(id, page, pages) {
  const nav = $(`#${id}`);
  nav.hidden = pages <= 1;
  $('span', nav).textContent = `Halaman ${page} dari ${pages}`;
  $('[data-page-step="-1"]', nav).disabled = page <= 1;
  $('[data-page-step="1"]', nav).disabled = page >= pages;
}
