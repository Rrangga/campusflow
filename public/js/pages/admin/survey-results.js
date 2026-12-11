import { get, remove } from '../../api.js';
import { confirmDialog } from '../../ui/confirm.js';
import { closeModal, openModal } from '../../ui/overlay.js';
import { state } from '../../state.js';
import { emptyHTML, errorHTML, loadingHTML } from '../../ui/feedback.js';
import { $, $$, debounce, esc, formatDateTime, toast } from '../../utils.js';
import { card } from './overview.js';
import { registerSurveyResults } from './surveys.js';

let surveyId = null;
let questions = [];
let responses = [];
let detailId = null;
const table = { q: '', page: 1 };
let seq = 0;

const tz = () => state.user?.timezone || 'Asia/Jakarta';
const pct = (n) => `${String(n).replace('.', ',')}%`;
const num = (n) => String(n).replace('.', ',');

function duration(sec) {
  if (sec === null || sec === undefined) return '—';
  if (sec < 60) return `${sec} dtk`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m} mnt ${s} dtk` : `${m} mnt`;
}

/** Bar horizontal: lebar di-set lewat JS (CSP melarang style inline). */
function barRow(label, count, percent, extraClass = '') {
  return `<div class="bar-row ${extraClass}"><div class="bar-label"><span>${esc(label)}</span><b>${esc(`${count} · ${pct(percent)}`)}</b></div><div class="bar-track" aria-hidden="true"><div class="bar-fill" data-w="${Number(percent) || 0}"></div></div></div>`;
}

function questionSummaryHTML(q, i) {
  const head = `<h4><span class="survey-qno">${i + 1}.</span> ${esc(q.label)}</h4><p class="muted small-note">${esc(`${q.answered} menjawab`)}</p>`;
  let body;
  if (q.type === 'single' || q.type === 'multiple') {
    const total = q.answered;
    body =
      Object.entries(q.counts)
        .map(([opt, n]) => barRow(opt, n, q.percentages[opt] ?? 0))
        .join('') +
      (q.type === 'multiple' && total
        ? '<p class="muted small-note">Pilihan ganda: persentase dari responden yang menjawab, totalnya bisa lebih dari 100%.</p>'
        : '');
  } else if (q.type === 'scale') {
    const dist = Object.entries(q.distribution);
    const ends =
      q.minLabel || q.maxLabel
        ? `<p class="muted small-note">${esc([q.minLabel && `1 = ${q.minLabel}`, q.maxLabel && `5 = ${q.maxLabel}`].filter(Boolean).join(' · '))}</p>`
        : '';
    body = `<p class="scale-avg">Rata-rata <b>${q.average === null ? '—' : esc(num(q.average))}</b> <span class="muted">dari 5</span></p>${ends}${dist
      .map(([k, n]) => barRow(k, n, q.answered ? Math.round((n / q.answered) * 1000) / 10 : 0, 'bar-scale'))
      .join('')}`;
  } else {
    body = q.samples.length
      ? `<ul class="text-samples">${q.samples.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>${q.answered > q.samples.length ? `<p class="muted small-note">${esc(`Menampilkan 10 jawaban terbaru dari ${q.answered}. Lihat semuanya di tabel atau ekspor CSV.`)}</p>` : ''}`
      : '<p class="muted">Belum ada jawaban.</p>';
  }
  return `<section class="panel q-summary">${head}${body}</section>`;
}

function applyBarWidths(root) {
  $$('.bar-fill[data-w]', root).forEach((el) => (el.style.width = `${Math.min(100, Number(el.dataset.w))}%`));
}

async function loadSummary() {
  const box = $('#svSummary');
  box.innerHTML = loadingHTML('Menghitung ringkasan…');
  try {
    const s = await get(`/admin/surveys/${encodeURIComponent(surveyId)}/summary`);
    $('#svStats').innerHTML =
      card('Tampil', esc(s.shown), 'Mahasiswa yang melihat formulir', '◉', 'blue') +
      card('Mengisi', esc(s.completed), 'Jawaban terkirim', '✓', 'teal') +
      card('Menolak', esc(s.dismissed), `${esc(s.snoozed)} memilih "Nanti saja"`, '✕', 'orange') +
      card('Tingkat respons', esc(pct(s.responseRate)), 'Mengisi ÷ tampil', '%', 'purple') +
      card(
        'Rata-rata lama mengisi',
        esc(duration(s.avgDurationSeconds)),
        'Dari "Isi sekarang" sampai kirim',
        '◷',
        'blue',
      );
    box.innerHTML = s.completed
      ? s.questions.map(questionSummaryHTML).join('')
      : emptyHTML('Belum ada jawaban masuk. Ringkasan per pertanyaan muncul setelah mahasiswa mengisi.');
    applyBarWidths(box);
  } catch (err) {
    box.innerHTML = errorHTML(err.message || 'Gagal memuat ringkasan.');
  }
}

async function loadTable() {
  const n = ++seq;
  const wrap = $('#svResponses');
  wrap.innerHTML = loadingHTML('Memuat jawaban…');
  const qs = new URLSearchParams();
  if (table.q) qs.set('q', table.q);
  if (table.page > 1) qs.set('page', String(table.page));
  try {
    const res = await get(
      `/admin/surveys/${encodeURIComponent(surveyId)}/responses${qs.size ? `?${qs}` : ''}`,
    );
    if (n !== seq) return;
    responses = res.items;
    const pages = Math.max(1, Math.ceil(res.total / res.pageSize));
    if (table.page > pages && res.total) {
      table.page = pages;
      return loadTable();
    }
    $('#svRespCount').textContent = `${res.total} jawaban${table.q ? ' cocok' : ''}`;
    wrap.innerHTML = responses.length
      ? `<div class="table-wrap"><table class="data-table resp-table"><thead><tr><th scope="col">Nama</th><th scope="col">NIM</th><th scope="col">Kelas</th><th scope="col">Dikirim</th><th scope="col">Lama</th><th scope="col"><span class="visually-hidden">Aksi</span></th></tr></thead><tbody>${responses
          .map(
            (r) =>
              `<tr><td><button type="button" class="link-button" data-resp="${esc(r.id)}">${esc(r.user.name)}</button></td><td>${esc(r.user.nim)}</td><td>${esc(r.user.classGroup || '—')}</td><td>${esc(formatDateTime(r.createdAt, tz()))}</td><td>${esc(duration(r.durationSeconds))}</td><td><div class="user-actions"><button type="button" class="btn ghost small" data-resp="${esc(r.id)}">Detail</button><button type="button" class="btn ghost small danger-text" data-resp-delete="${esc(r.id)}">Hapus</button></div></td></tr>`,
          )
          .join('')}</tbody></table></div>`
      : emptyHTML(table.q ? 'Tidak ada jawaban yang cocok dengan pencarian.' : 'Belum ada jawaban.');
    $('#svPager').hidden = pages <= 1;
    $('#svPageInfo').textContent = `Halaman ${table.page} dari ${pages}`;
    $('#svPager [data-page-step="-1"]').disabled = table.page <= 1;
    $('#svPager [data-page-step="1"]').disabled = table.page >= pages;
  } catch (err) {
    if (n === seq) wrap.innerHTML = errorHTML(err.message || 'Gagal memuat jawaban.');
  }
}

function answerText(q, v) {
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return null;
  if (Array.isArray(v)) return v.join('; ');
  if (q.type === 'scale') return `${v} dari 5`;
  return String(v);
}

async function showDetail(id) {
  detailId = id;
  const body = $('#responseDetail');
  body.innerHTML = loadingHTML();
  openModal($('#responseModal'));
  try {
    const { response: r } = await get(
      `/admin/surveys/${encodeURIComponent(surveyId)}/responses/${encodeURIComponent(id)}`,
    );
    const meta = [r.user.nim, r.user.classGroup, r.user.studyProgram].filter(Boolean).join(' · ');
    body.innerHTML = `<p class="resp-who"><b>${esc(r.user.name)}</b><span class="muted">${esc(meta)}</span><span class="muted">${esc(`Dikirim ${formatDateTime(r.createdAt, tz())} · lama mengisi ${duration(r.durationSeconds)}`)}</span></p>
      <ol class="resp-answers">${questions
        .map((q) => {
          const a = answerText(q, r.answers[q.id]);
          return `<li><span class="resp-q">${esc(q.label)}</span>${a === null ? '<span class="muted">(tidak dijawab)</span>' : `<span class="resp-a">${esc(a)}</span>`}</li>`;
        })
        .join('')}</ol>`;
  } catch (err) {
    body.innerHTML = errorHTML(err.message);
  }
}

async function deleteResponse(id) {
  const r = responses.find((x) => x.id === id);
  const ok = await confirmDialog({
    title: 'Hapus jawaban?',
    message: `Jawaban ${r ? r.user.name : 'ini'} akan dihapus permanen dan ringkasan dihitung ulang. Mahasiswa tersebut bisa mengisi formulir lagi.`,
    confirmLabel: 'Hapus jawaban',
  });
  if (!ok) return;
  try {
    await remove(`/admin/surveys/${encodeURIComponent(surveyId)}/responses/${encodeURIComponent(id)}`);
    toast('Jawaban dihapus.');
    closeModal($('#responseModal'));
    loadSummary();
    loadTable();
  } catch (err) {
    toast(err.message);
  }
}

/** Tampilan hasil responden (#admin?tab=surveys&id=…&view=results). */
async function renderResults(id, box) {
  if (surveyId !== id) Object.assign(table, { q: '', page: 1 });
  surveyId = id;
  box.innerHTML = loadingHTML('Memuat hasil…');
  let s;
  try {
    ({ survey: s } = await get(`/admin/surveys/${encodeURIComponent(id)}`));
  } catch (err) {
    box.innerHTML = `<button type="button" class="text-button back-link" data-sv-back>← Semua formulir</button>${errorHTML(err.message)}`;
    return;
  }
  questions = s.questions;
  const base = `/api/admin/surveys/${encodeURIComponent(id)}/export.csv`;
  box.innerHTML = `<button type="button" class="text-button back-link" data-sv-back>← Semua formulir</button>
    <section class="panel survey-results-head"><div class="assign-head"><div><span class="eyebrow">HASIL RESPONDEN</span><h2>${esc(s.title)}</h2><p class="muted">${esc(`${s.isActive ? 'Aktif' : 'Nonaktif'} · ${s.questions.length} pertanyaan`)}</p></div>
      <div class="assign-actions"><a class="btn ghost small" href="${base}" download>⇩ Ekspor CSV</a><a class="btn ghost small" href="${base}?anonymous=true" download>⇩ Ekspor CSV (anonim)</a><button type="button" class="btn ghost small" data-sv-edit="${esc(s.id)}">Edit formulir</button></div></div>
      <p class="muted small-note">CSV anonim tanpa nama, NIM, dan email (ID diganti R001, R002, …). Simpan file ekspor di tempat yang aman.</p></section>
    <div class="stats-grid stats-5" id="svStats" aria-live="polite"></div>
    <h3 class="results-heading">Ringkasan per pertanyaan</h3>
    <div id="svSummary" class="q-summary-grid"></div>
    <h3 class="results-heading">Jawaban per responden</h3>
    <div class="panel resp-toolbar"><label for="svRespQ">Cari nama atau NIM</label><input id="svRespQ" type="search" maxlength="100" autocomplete="off" placeholder="Ketik nama atau NIM" value="${esc(table.q)}"><span class="muted small-note" id="svRespCount" aria-live="polite"></span></div>
    <div id="svResponses"></div>
    <nav class="pager" id="svPager" aria-label="Halaman jawaban" hidden><button type="button" class="btn ghost small" data-page-step="-1">‹ Sebelumnya</button><span id="svPageInfo"></span><button type="button" class="btn ghost small" data-page-step="1">Berikutnya ›</button></nav>`;
  loadSummary();
  loadTable();
}

const onSearch = debounce(() => {
  table.q = $('#svRespQ').value.trim();
  table.page = 1;
  loadTable();
}, 300);

export function initSurveyResults() {
  registerSurveyResults(renderResults);
  const box = $('#adminSurveys');
  box.addEventListener('input', (e) => {
    if (e.target.id === 'svRespQ') onSearch();
  });
  box.addEventListener('click', (e) => {
    if (!$('#svResponses')) return;
    const step = e.target.closest('#svPager [data-page-step]');
    if (step) {
      table.page = Math.max(1, table.page + Number(step.dataset.pageStep));
      loadTable();
      return;
    }
    const d = e.target.closest('[data-resp]');
    if (d) return showDetail(d.dataset.resp);
    const del = e.target.closest('[data-resp-delete]');
    if (del) return deleteResponse(del.dataset.respDelete);
  });
  $('#responseDelete').addEventListener('click', () => detailId && deleteResponse(detailId));
  // Navigasi keluar dari hasil → kosongkan cache agar tidak bocor ke formulir lain.
  window.addEventListener('hashchange', () => {
    if (!location.hash.includes('view=results')) {
      surveyId = null;
      responses = [];
    }
  });
}
