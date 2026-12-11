import { get } from '../../api.js';
import { errorHTML, loadingHTML } from '../../ui/feedback.js';
import { $, esc } from '../../utils.js';

/** Kartu statistik; `valueHtml` dan `note` harus sudah di-escape oleh pemanggil. */
export const card = (label, valueHtml, note = '', icon = '▤', color = 'blue') =>
  `<article class="stat-card"><div class="stat-top"><span>${esc(label)}</span><span class="stat-icon ${color}" aria-hidden="true">${icon}</span></div><strong>${valueHtml}</strong>${note ? `<small class="stat-note">${note}</small>` : ''}</article>`;

/** Tab Ringkasan: angka dari GET /api/admin/stats. */
export async function renderOverview() {
  const box = $('#adminStats');
  box.innerHTML = loadingHTML('Memuat ringkasan…');
  try {
    const s = await get('/admin/stats');
    const survey = s.activeSurvey
      ? card(
          'Formulir aktif',
          `<span class="admin-stat-title">${esc(s.activeSurvey.title)}</span>`,
          esc(`${s.activeSurvey.responses} jawaban · respons ${s.activeSurvey.responseRate}%`),
          '✎',
          'purple',
        )
      : card('Formulir aktif', '—', 'Belum ada formulir yang aktif', '✎', 'purple');
    box.innerHTML =
      card('Mahasiswa aktif', esc(s.students), 'Akun mahasiswa yang tidak dinonaktifkan', '♙', 'blue') +
      card('Aktif 7 hari terakhir', esc(s.activeLast7d), 'Mahasiswa yang membuka aplikasi', '◷', 'teal') +
      card('Penugasan', esc(s.assignments), 'Tugas yang dikirim admin', '▤', 'orange') +
      survey;
  } catch (err) {
    box.innerHTML = errorHTML(err.message || 'Gagal memuat ringkasan.');
    box.querySelector('[data-retry]')?.addEventListener('click', renderOverview);
  }
}
