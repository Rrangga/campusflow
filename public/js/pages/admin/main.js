/** Panel peneliti (peran admin); diimpor dinamis oleh main.js agar mahasiswa tidak mengunduhnya. */
import { get } from '../../api.js';
import { pct, statsHTML } from '../../ui/data.js';
import { errorHTML, loadingHTML } from '../../ui/feedback.js';
import { $, esc } from '../../utils.js';
import { initSurveyResults } from './survey-results.js';
import { initSurveys, renderSurveys } from './surveys.js';

async function renderStats() {
  const box = $('#adminStats');
  box.innerHTML = loadingHTML('Memuat ringkasan…');
  try {
    const s = await get('/admin/stats');
    const sv = s.activeSurvey;
    box.innerHTML = `${statsHTML([
      [s.surveys, 'Formulir'],
      [s.responses, 'Jawaban masuk', 'v-accent'],
      [sv ? pct(sv.responseRate) : '–', 'Respons formulir aktif'],
    ])}<p class="small text-2">${sv ? `Formulir aktif: ${esc(sv.title)} · ${esc(sv.responses)} jawaban` : 'Belum ada formulir yang aktif.'}</p>`;
  } catch (err) {
    box.innerHTML = errorHTML(err.message || 'Gagal memuat ringkasan.');
    box.querySelector('[data-retry]')?.addEventListener('click', renderStats);
  }
}

/** Ringkasan hanya di daftar formulir; editor dan hasil memakai ruang penuh. */
export function renderAdmin(params) {
  const list = !params?.get('id') && !params?.get('view');
  $('#adminStats').hidden = !list;
  if (list) renderStats();
  renderSurveys(params);
}

initSurveys();
initSurveyResults();
