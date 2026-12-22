/**
 * Satu-satunya pembuat baris jadwal/kalender (Beranda, Jadwal, Kalender, Kelas).
 * Struktur wajib: .sched > .sched-main (waktu | bar | teks | trail) + .sched-side (pill/tombol).
 * Jangan menaruh pill atau tombol langsung di .sched: keduanya akan merebut kolom teks.
 */
import { esc } from '../utils.js';

/**
 * @param {{ start?: string, end?: string, title: string, meta?: string, cls?: string, color?: string,
 *   href?: string, attrs?: string, trail?: string, side?: string }} o
 * start/end = jam siap tampil; href → tautan, attrs → tombol, selain itu teks biasa.
 * attrs, trail, side = HTML tepercaya (pemanggil sudah meng-escape).
 */
export function schedItem({ start, end, title, meta, cls = '', color, href, attrs, trail = '', side = '' }) {
  const [open, close] = href
    ? [`<a href="${esc(href)}"`, 'a']
    : attrs
      ? [`<button type="button" ${attrs}`, 'button']
      : ['<div', 'div'];
  const time = start
    ? `${esc(start)}${end ? `<small>${esc(end)}</small>` : ''}`
    : '<small>Sepanjang hari</small>';
  return `<div class="sched${cls ? ` ${cls}` : ''}"${color ? ` data-color="${esc(color)}"` : ''}>${open} class="sched-main"><span class="sched-time">${time}</span><span class="sched-bar"></span><span class="sched-text"><span class="sched-name">${esc(title)}</span>${meta ? `<span class="sched-meta">${esc(meta)}</span>` : ''}</span>${trail}</${close}>${side ? `<div class="sched-side">${side}</div>` : ''}</div>`;
}
