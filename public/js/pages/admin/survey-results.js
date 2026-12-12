import { get, remove } from '../../api.js';
import { confirmDialog } from '../../ui/confirm.js';
import { closeModal, openModal } from '../../ui/overlay.js';
import { state } from '../../state.js';
import {
  backBtn,
  barHTML,
  dateTime,
  pagerHTML,
  pct,
  sizeBars,
  statsHTML,
  syncPager,
  tableHTML,
} from '../../ui/data.js';
import { emptyHTML, errorHTML, loadingHTML } from '../../ui/feedback.js';
import { icon } from '../../ui/icon.js';
import { $, $$, debounce, esc, toast } from '../../utils.js';
import { registerSurveyResults } from './surveys.js';

let surveyId = null;
let questions = [];
let responses = [];
let detailId = null;
const table = { q: '', page: 1 };
let seq = 0;

const tz = () => state.user?.timezone || 'Asia/Jakarta';
const num = (n) => String(n).replace('.', ',');

function duration(sec) {
  if (sec === null || sec === undefined) return '—';
  if (sec < 60) return `${sec} dtk`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m} mnt ${s} dtk` : `${m} mnt`;
}

function questionSummaryHTML(q, i) {
  let body;
  if (q.type === 'single' || q.type === 'multiple') {
    body =
      Object.entries(q.counts)
        .sort((a, b) => b[1] - a[1])
        .map(([opt, n]) => barHTML(opt, n, q.percentages[opt] ?? 0))
        .join('') +
      (q.type === 'multiple' && q.answered
        ? '<p class="small text-2">Boleh pilih lebih dari satu, jadi total bisa lebih dari 100%.</p>'
        : '');
  } else if (q.type === 'scale') {
    const ends = { 1: q.minLabel, 5: q.maxLabel };
    body = `<p><b class="display">${q.average === null ? '–' : esc(num(q.average))}</b> dari 5</p>${Object.entries(
      q.distribution,
    )
      .map(([k, n]) =>
        barHTML(
          ends[k] ? `${k} · ${ends[k]}` : k,
          n,
          q.answered ? Math.round((n / q.answered) * 1000) / 10 : 0,
        ),
      )
      .join('')}`;
  } else {
    body = q.samples.length
      ? `<ul class="qa-items">${q.samples.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>${q.answered > q.samples.length ? `<p class="small text-2">${esc(`Menampilkan ${q.samples.length} jawaban terbaru dari ${q.answered}.`)}</p>` : ''}`
      : '<p class="text-2">Belum ada jawaban.</p>';
  }
  return `<section class="card stack-sm"><h3>${i + 1}. ${esc(q.label)}</h3><p class="small text-2">${esc(`${q.answered} menjawab`)}</p>${body}</section>`;
}

async function loadSummary() {
  const box = $('#svSummary');
  box.innerHTML = loadingHTML('Menghitung ringkasan…');
  try {
    const s = await get(`/admin/surveys/${encodeURIComponent(surveyId)}/summary`);
    $('#svStats').innerHTML = statsHTML([
      [s.shown, 'Tampil'],
      [s.completed, 'Mengisi', 'v-safe'],
      [s.dismissed, 'Menolak'],
      [pct(s.responseRate), 'Respons', 'v-accent'],
      [duration(s.avgDurationSeconds), 'Rata-rata lama mengisi'],
    ]);
    box.innerHTML = s.completed
      ? s.questions.map(questionSummaryHTML).join('')
      : emptyHTML('Belum ada jawaban', 'Ringkasan per pertanyaan muncul setelah mahasiswa mengisi.');
    sizeBars(box);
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
      ? tableHTML(
          ['Nama', 'Kelas', 'Dikirim', 'Lama mengisi'],
          responses.map(
            (r) =>
              `<tr><td><button type="button" class="link" data-resp="${esc(r.id)}">${esc(r.user.name)}</button><small>${esc(r.user.nim)}</small></td><td data-label="Kelas">${esc(r.user.classGroup || '–')}</td><td data-label="Dikirim">${esc(dateTime(r.createdAt, tz()))}</td><td data-label="Lama mengisi">${esc(duration(r.durationSeconds))}</td></tr>`,
          ),
        )
      : table.q
        ? emptyHTML('Tidak ada yang cocok', 'Coba nama atau NIM lain.')
        : emptyHTML('Belum ada jawaban');
    syncPager('svPager', table.page, pages);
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
    body.innerHTML = `<div><h3>${esc(r.user.name)}</h3><p class="small text-2">${esc(meta)}</p><p class="small text-2">${esc(`${dateTime(r.createdAt, tz())} · lama mengisi ${duration(r.durationSeconds)}`)}</p></div>${questions
      .map((q) => {
        const a = answerText(q, r.answers[q.id]);
        return `<div><p class="small text-2">${esc(q.label)}</p><p class="pre">${a === null ? '(tidak dijawab)' : esc(a)}</p></div>`;
      })
      .join('')}`;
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
    box.innerHTML = `${backBtn('data-sv-back', 'Semua formulir')}${errorHTML(err.message)}`;
    return;
  }
  questions = s.questions;
  const base = `/api/admin/surveys/${encodeURIComponent(id)}/export.csv`;
  box.innerHTML = `${backBtn('data-sv-back', 'Semua formulir')}
    <div class="page-head"><div><h2>${esc(s.title)}</h2><p class="small">${esc(`${s.isActive ? 'Aktif' : 'Nonaktif'} · ${s.questions.length} pertanyaan`)}</p></div>
      <div class="choices"><a class="btn secondary" href="${base}" download>${icon('file-down')}Ekspor CSV</a><a class="btn secondary" href="${base}?anonymous=true" download>Ekspor CSV (anonim)</a><button type="button" class="btn ghost" data-sv-edit="${esc(s.id)}">Ubah</button></div></div>
    <div class="card" id="svStats" aria-live="polite"></div>
    <div class="seg fit section" role="tablist" aria-label="Tampilan hasil"><button type="button" role="tab" data-sv-tab="sum" aria-selected="true" aria-controls="svSummary">Ringkasan</button><button type="button" role="tab" data-sv-tab="resp" aria-selected="false" aria-controls="svPeople">Per responden</button></div>
    <div id="svSummary" class="sum-grid" role="tabpanel" aria-label="Ringkasan"></div>
    <div id="svPeople" role="tabpanel" aria-label="Per responden" hidden>
      <div class="control lead">${icon('search')}<label for="svRespQ" class="sr-only">Cari responden</label><input id="svRespQ" type="search" maxlength="100" autocomplete="off" placeholder="Cari nama atau NIM" value="${esc(table.q)}"></div>
      <p class="small text-2" id="svRespCount" aria-live="polite"></p>
      <div id="svResponses"></div>${pagerHTML('svPager', 'Halaman jawaban')}</div>`;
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
    const tab = e.target.closest('[data-sv-tab]');
    if (!tab) return;
    $$('[data-sv-tab]', box).forEach((b) => b.setAttribute('aria-selected', String(b === tab)));
    $('#svSummary').hidden = tab.dataset.svTab !== 'sum';
    $('#svPeople').hidden = tab.dataset.svTab !== 'resp';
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
