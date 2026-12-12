import { get } from '../../api.js';
import { pct, sizeBars, statsHTML } from '../../ui/data.js';
import { actionBtn, emptyHTML, errorHTML, loadingHTML } from '../../ui/feedback.js';
import { $, esc } from '../../utils.js';
import { assignmentTable } from './assignments.js';

/** Tab Ringkasan: angka dari GET /api/admin/stats + lima penugasan terbaru. */
export async function renderOverview() {
  const stats = $('#adminStats');
  const recent = $('#adminRecent');
  stats.innerHTML = loadingHTML('Memuat ringkasan…');
  recent.innerHTML = '';
  try {
    const [s, { items }] = await Promise.all([get('/admin/stats'), get('/admin/assignments')]);
    const sv = s.activeSurvey;
    stats.innerHTML = `${statsHTML([
      [s.students, 'Mahasiswa aktif'],
      [s.activeLast7d, 'Membuka aplikasi 7 hari ini', 'v-accent'],
      [s.assignments, 'Penugasan'],
      [sv ? pct(sv.responseRate) : '–', 'Respons formulir'],
    ])}<p class="small text-2">${sv ? `Formulir aktif: ${esc(sv.title)} · ${esc(sv.responses)} jawaban` : 'Belum ada formulir yang aktif.'}</p>`;
    recent.innerHTML = items.length
      ? assignmentTable(items.slice(0, 5), false)
      : emptyHTML(
          'Belum ada penugasan',
          'Kirim tugas pertama ke mahasiswa.',
          actionBtn('Buat penugasan', 'data-admin-go="assignments" data-admin-action="new"'),
        );
    sizeBars(recent);
  } catch (err) {
    stats.innerHTML = errorHTML(err.message || 'Gagal memuat ringkasan.');
    stats.querySelector('[data-retry]')?.addEventListener('click', renderOverview);
  }
}
