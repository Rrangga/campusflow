import { ApiError, get, patch, post, remove } from '../../api.js';
import { confirmDialog } from '../../ui/confirm.js';
import { clearErrors, handleFormError, showErrors, withBusy } from '../../forms.js';
import { navigate } from '../../router.js';
import {
  DEFAULT_CONSENT_TEXT,
  TYPE_LABEL,
  openSurveyModal,
  questionsPreviewHTML,
} from '../../survey-form.js';
import { backBtn, menuBtn, pct, tableHTML } from '../../ui/data.js';
import { actionBtn, emptyHTML, errorHTML, loadingHTML } from '../../ui/feedback.js';
import { icon } from '../../ui/icon.js';
import { openMenu } from '../../ui/menu.js';
import { $, esc, toast } from '../../utils.js';
import { registerAdminTab } from './index.js';

const MAX_QUESTIONS = 40;
const OPT = '<span class="opt">(opsional)</span>';
const CHOICE = new Set(['single', 'multiple']);
let items = [];
/** Draf editor: { id?, title, description, consentText, delaySeconds, questions[], locked, isActive, counts } */
let draft = null;
let dirty = false;

const box = () => $('#adminSurveys');
const params = () => new URLSearchParams(location.hash.split('?')[1] || '');

// ---------------------------------------------------------------- Daftar

const rowHTML = (s) =>
  `<tr><td><a class="link" href="#admin?tab=surveys&amp;id=${esc(s.id)}&amp;view=results">${esc(s.title)}</a><small>${esc(`${s.questions.length} pertanyaan · muncul setelah ${s.delaySeconds} detik`)}</small></td><td><span class="pill ${s.isActive ? 't-safe' : 't-done'}">${s.isActive ? 'Aktif' : 'Nonaktif'}</span></td><td data-label="Tampil">${s.counts.shown}</td><td data-label="Mengisi">${s.counts.completed}</td><td data-label="Menolak">${s.counts.dismissed}</td><td data-label="Respons">${pct(s.counts.responseRate)}</td><td class="t-act">${menuBtn('data-sv-menu', s.id, `Opsi ${s.title}`)}</td></tr>`;

async function renderList() {
  box().innerHTML = `<div class="page-head"><p>Satu formulir aktif pada satu waktu. Formulir aktif muncul sebagai popup untuk mahasiswa.</p>${actionBtn('Buat formulir', 'data-sv-new')}</div><div id="svList">${loadingHTML('Memuat formulir…')}</div>`;
  try {
    ({ items } = await get('/admin/surveys'));
    $('#svList').innerHTML = items.length
      ? tableHTML(['Formulir', 'Status', 'Tampil', 'Mengisi', 'Menolak', 'Respons', ''], items.map(rowHTML))
      : emptyHTML('Belum ada formulir', 'Buat formulir untuk menyusun pertanyaan.');
  } catch (err) {
    $('#svList').innerHTML = errorHTML(err.message || 'Gagal memuat formulir.');
  }
}

function surveyMenu(btn) {
  const id = btn.dataset.svMenu;
  const s = items.find((x) => x.id === id);
  const go = (view) => () => navigate('admin', { tab: 'surveys', id, view });
  openMenu(btn, [
    { label: 'Lihat hasil', icon: 'list', run: go('results') },
    { label: 'Ubah', icon: 'pencil', run: go('edit') },
    { label: 'Pratinjau', icon: 'eye', run: () => previewSurvey(s) },
    s.isActive
      ? { label: 'Nonaktifkan', icon: 'eye-off', run: () => deactivate(id) }
      : { label: 'Aktifkan', icon: 'circle-check', run: () => activate(id) },
    { label: 'Duplikat', icon: 'plus', run: () => duplicate(id) },
    { label: 'Hapus', icon: 'trash-2', danger: true, run: () => del(id) },
  ]);
}

// ---------------------------------------------------------------- Editor

const blankQuestion = (type = 'single') => ({
  type,
  label: '',
  required: true,
  options: CHOICE.has(type) ? ['', ''] : undefined,
  minLabel: '',
  maxLabel: '',
});

const iconBtn = (attr, label, name, disabled = false, cls = '') =>
  `<button type="button" class="icon-btn" ${attr} aria-label="${esc(label)}"${disabled ? ' disabled' : ''}>${icon(name, cls)}</button>`;

function optionRow(i, j, value, locked) {
  return `<div class="row"><label class="sr-only" for="q${i}o${j}">Opsi ${j + 1} pertanyaan ${i + 1}</label><input class="grow" id="q${i}o${j}" name="questions.${i}.options.${j}" data-opt="${j}" value="${esc(value)}" maxlength="200" placeholder="Opsi ${j + 1}"${locked ? ' disabled' : ''}>${
    locked
      ? ''
      : iconBtn(
          `data-opt-remove="${j}"`,
          `Hapus opsi ${j + 1}`,
          'x',
          (draft.questions[i].options?.length ?? 0) <= 2,
        )
  }</div>`;
}

const textField = (id, name, label, field, value, max, placeholder, dis) =>
  `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${name}" data-field="${field}" value="${esc(value)}" maxlength="${max}" placeholder="${placeholder}"${dis}><small class="field-error" data-error-for="${name}"></small></div>`;

function questionCard(q, i) {
  const locked = draft.locked;
  const n = draft.questions.length;
  const dis = locked ? ' disabled' : '';
  const types = Object.entries(TYPE_LABEL)
    .map(([v, l]) => `<option value="${v}"${q.type === v ? ' selected' : ''}>${esc(l)}</option>`)
    .join('');
  const tools = locked
    ? ''
    : `<span>${iconBtn('data-q-move="-1"', `Naikkan pertanyaan ${i + 1}`, 'chevron-down', i === 0, 'flip')}${iconBtn('data-q-move="1"', `Turunkan pertanyaan ${i + 1}`, 'chevron-down', i === n - 1)}${iconBtn('data-q-remove', `Hapus pertanyaan ${i + 1}`, 'trash-2')}</span>`;
  let extra = '';
  if (CHOICE.has(q.type)) {
    const opts = (q.options ?? []).map((o, j) => optionRow(i, j, o, locked)).join('');
    extra = `<div class="field"><span class="label">Opsi jawaban</span>${opts}${
      locked || (q.options?.length ?? 0) >= 10
        ? ''
        : `<button type="button" class="btn ghost sm fit" data-opt-add>${icon('plus', 'i-sm')}Tambah opsi</button>`
    }<small class="field-error" data-error-for="questions.${i}.options"></small></div>`;
  } else if (q.type === 'scale') {
    extra = `<div class="form-row">${textField(`q${i}min`, `questions.${i}.minLabel`, `Label angka 1 ${OPT}`, 'minLabel', q.minLabel ?? '', 50, 'Tidak pernah', dis)}${textField(`q${i}max`, `questions.${i}.maxLabel`, `Label angka 5 ${OPT}`, 'maxLabel', q.maxLabel ?? '', 50, 'Sangat sering', dis)}</div>`;
  }
  return `<div class="card stack" data-q="${i}" role="group" aria-labelledby="q${i}title">
    <div class="sec-head"><h3 id="q${i}title">Pertanyaan ${i + 1}</h3>${tools}</div>
    ${textField(`q${i}label`, `questions.${i}.label`, 'Teks pertanyaan', 'label', q.label, 300, 'Tulis pertanyaan', dis)}
    <div class="field"><label for="q${i}type">Tipe</label><select id="q${i}type" name="questions.${i}.type" data-field="type"${dis}>${types}</select></div>
    ${extra}
    <label class="choice fit" for="q${i}req"><input type="checkbox" id="q${i}req" data-field="required"${q.required ? ' checked' : ''}${dis}>Wajib diisi</label>
  </div>`;
}

/** Pratinjau mobile di kolom kanan (desktop), mengikuti draf. */
function renderPreview() {
  $('#svPreview').innerHTML = draft.questions.length
    ? questionsPreviewHTML(
        draft.questions.map((q) => ({ ...q, id: '', label: q.label || 'Teks pertanyaan' })),
      )
    : emptyHTML('Belum ada pertanyaan');
}

function renderQuestions(focusSel) {
  const list = $('#svQuestions');
  list.innerHTML = draft.questions.length
    ? draft.questions.map(questionCard).join('')
    : emptyHTML('Belum ada pertanyaan', 'Tambahkan minimal satu sebelum mengaktifkan formulir.');
  $('#svQCount').textContent = `${draft.questions.length}/${MAX_QUESTIONS}`;
  const add = $('#svAddQuestion');
  if (add) add.disabled = draft.questions.length >= MAX_QUESTIONS;
  renderPreview();
  if (focusSel) list.querySelector(focusSel)?.focus();
}

function editorHTML() {
  const d = draft;
  const isNew = !d.id;
  const status = isNew
    ? 'Belum disimpan'
    : `${d.isActive ? 'Aktif' : 'Nonaktif'} · ${d.counts.completed} jawaban masuk`;
  const lockNote = d.locked
    ? `<div class="alert note" role="note"><div><b>Pertanyaan terkunci</b><p>Sudah ada ${d.counts.completed} jawaban. Untuk mengubah pertanyaan, duplikat formulir menjadi versi baru.</p></div><button type="button" class="btn secondary" data-sv-duplicate="${esc(d.id)}">Duplikat</button></div>`
    : '';
  const toggle = isNew
    ? ''
    : d.isActive
      ? `<button type="button" class="btn secondary" data-sv-deactivate="${esc(d.id)}">Nonaktifkan</button>`
      : `<button type="button" class="btn secondary" data-sv-activate="${esc(d.id)}">Aktifkan</button>`;
  const err = (n) => `<small class="field-error" data-error-for="${n}"></small>`;
  return `${backBtn('data-sv-back', 'Semua formulir')}
  <div class="page-head"><div><h2>${esc(d.title || 'Formulir baru')}</h2><p class="small">${esc(status)}</p></div><div class="choices"><button type="button" class="btn secondary" data-sv-preview-draft>${icon('eye')}Pratinjau</button>${toggle}</div></div>
  <div class="editor"><form id="surveyEditor" class="stack" novalidate>
    <div class="card stack">
      <div class="field"><label for="svTitle">Judul</label><input id="svTitle" name="title" maxlength="150" value="${esc(d.title)}" placeholder="Misalnya, Survei pengelolaan waktu belajar">${err('title')}</div>
      <div class="field"><label for="svDesc">Deskripsi ${OPT}</label><textarea id="svDesc" name="description" rows="2" maxlength="1000" placeholder="Tujuan singkat formulir">${esc(d.description ?? '')}</textarea>${err('description')}</div>
      <div class="field"><label for="svConsent">Teks persetujuan</label><textarea id="svConsent" name="consentText" rows="4" maxlength="2000">${esc(d.consentText)}</textarea><small class="hint">Mahasiswa wajib menyetujuinya sebelum mengisi.</small>${err('consentText')}</div>
      <div class="field"><label for="svDelay">Jeda popup (detik pemakaian aktif)</label><input id="svDelay" name="delaySeconds" type="number" inputmode="numeric" min="10" max="3600" step="1" value="${esc(d.delaySeconds)}">${err('delaySeconds')}</div>
    </div>
    <h2>Pertanyaan <span class="small text-2" id="svQCount"></span></h2>
    ${lockNote}
    <div id="svQuestions" class="stack"></div>
    ${err('questions')}
    ${d.locked ? '' : `<button type="button" class="btn secondary" id="svAddQuestion" data-q-add>${icon('plus')}Tambah pertanyaan</button>`}
    <div class="form-error" role="alert"></div>
    <div class="modal-foot"><button type="button" class="btn secondary" data-sv-back>Batal</button><button type="submit" class="btn primary"><span data-label>Simpan formulir</span></button></div>
  </form>
  <aside aria-label="Pratinjau mobile" tabindex="0"><p class="group-label">Pratinjau di HP</p><div class="card stack" id="svPreview" inert></div></aside></div>`;
}

function fromServer(s) {
  return {
    id: s.id,
    title: s.title,
    description: s.description ?? '',
    consentText: s.consentText,
    delaySeconds: s.delaySeconds,
    isActive: s.isActive,
    locked: s.locked,
    counts: s.counts,
    questions: s.questions.map((q) => ({
      ...q,
      options: q.options ? [...q.options] : undefined,
      minLabel: q.minLabel ?? '',
      maxLabel: q.maxLabel ?? '',
    })),
  };
}

async function renderEditor(id) {
  dirty = false;
  if (id) {
    box().innerHTML = loadingHTML('Memuat formulir…');
    try {
      const { survey } = await get(`/admin/surveys/${encodeURIComponent(id)}`);
      draft = fromServer(survey);
    } catch (err) {
      box().innerHTML = `${backBtn('data-sv-back', 'Semua formulir')}${errorHTML(err.message)}`;
      return;
    }
  } else {
    draft = {
      title: '',
      description: '',
      consentText: DEFAULT_CONSENT_TEXT,
      delaySeconds: 60,
      isActive: false,
      locked: false,
      counts: { completed: 0 },
      questions: [blankQuestion('single')],
    };
  }
  box().innerHTML = editorHTML();
  renderQuestions();
  if (!id) $('#svTitle').focus();
}

/** Bentuk pertanyaan untuk API (tanpa kolom kosong / milik tipe lain). */
function cleanQuestion(q) {
  const out = { type: q.type, label: q.label.trim(), required: Boolean(q.required) };
  if (q.id) out.id = q.id;
  if (CHOICE.has(q.type)) out.options = (q.options ?? []).map((o) => o.trim());
  if (q.type === 'scale') {
    if (q.minLabel?.trim()) out.minLabel = q.minLabel.trim();
    if (q.maxLabel?.trim()) out.maxLabel = q.maxLabel.trim();
  }
  return out;
}

function localErrors() {
  const f = {};
  if (!draft.title.trim()) f.title = 'Judul wajib diisi';
  const delay = Number(draft.delaySeconds);
  if (!Number.isInteger(delay) || delay < 10 || delay > 3600) f.delaySeconds = 'Jeda harus 10–3600 detik';
  if (!draft.consentText.trim()) f.consentText = 'Teks persetujuan wajib diisi';
  if (draft.locked) return f;
  draft.questions.forEach((q, i) => {
    if (!q.label.trim()) f[`questions.${i}.label`] = 'Pertanyaan wajib diisi';
    if (CHOICE.has(q.type)) {
      const opts = (q.options ?? []).map((o) => o.trim());
      if (opts.some((o) => !o)) f[`questions.${i}.options`] = 'Opsi tidak boleh kosong';
      else if (opts.length < 2) f[`questions.${i}.options`] = 'Pilihan harus 2–10 opsi';
      else if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length)
        f[`questions.${i}.options`] = 'Opsi tidak boleh kembar';
    }
  });
  return f;
}

/** Error API "questions.0.options.1" → slot "questions.0.options". */
function foldFields(fields = {}) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    const m =
      /^questions\.(\d+)\.(options)\.\d+$/.exec(k) || /^questions\.(\d+)\.(id|type|required)$/.exec(k);
    const key = m ? `questions.${m[1]}.${m[2] === 'options' ? 'options' : 'label'}` : k;
    out[key] ??= v;
  }
  return out;
}

async function save(e) {
  e.preventDefault();
  const form = e.target;
  clearErrors(form);
  const local = localErrors();
  if (Object.keys(local).length) {
    showErrors(form, local, 'Periksa kembali isian yang ditandai.');
    return;
  }
  const body = {
    title: draft.title.trim(),
    description: draft.description.trim() || null,
    consentText: draft.consentText.trim(),
    delaySeconds: Number(draft.delaySeconds),
  };
  if (!draft.locked) body.questions = draft.questions.map(cleanQuestion);
  await withBusy(form.querySelector('button[type=submit]'), async () => {
    try {
      const { survey } = draft.id
        ? await patch(`/admin/surveys/${encodeURIComponent(draft.id)}`, body)
        : await post('/admin/surveys', body);
      dirty = false;
      toast('Formulir disimpan.');
      if (!draft.id) {
        history.replaceState(null, '', `#admin?tab=surveys&id=${encodeURIComponent(survey.id)}&view=edit`);
      }
      draft = fromServer(survey);
      box().innerHTML = editorHTML();
      renderQuestions();
    } catch (err) {
      if (err instanceof ApiError && err.fields) err.fields = foldFields(err.fields);
      handleFormError(form, err);
    }
  });
}

function onEditorInput(e) {
  if (!draft) return;
  const t = e.target;
  const card = t.closest('[data-q]');
  if (card) {
    const q = draft.questions[Number(card.dataset.q)];
    if (t.dataset.opt !== undefined) q.options[Number(t.dataset.opt)] = t.value;
    else if (t.dataset.field === 'required') q.required = t.checked;
    else if (t.dataset.field === 'type') {
      q.type = t.value;
      if (CHOICE.has(q.type) && !(q.options?.length >= 2))
        q.options = [...(q.options ?? []), '', ''].slice(0, 2);
      renderQuestions(`[data-q="${card.dataset.q}"] [data-field="type"]`);
    } else if (t.dataset.field) q[t.dataset.field] = t.value;
  } else if (['title', 'description', 'consentText', 'delaySeconds'].includes(t.name)) {
    draft[t.name] = t.value;
  }
  if (card) renderPreview();
  dirty = true;
}

function onEditorClick(e) {
  if (!draft || draft.locked) return;
  const t = e.target;
  if (t.closest('[data-q-add]')) {
    if (draft.questions.length >= MAX_QUESTIONS) return;
    draft.questions.push(blankQuestion('single'));
    dirty = true;
    renderQuestions(`[data-q="${draft.questions.length - 1}"] [data-field="label"]`);
    return;
  }
  const card = t.closest('[data-q]');
  if (!card) return;
  const i = Number(card.dataset.q);
  const q = draft.questions[i];
  const move = t.closest('[data-q-move]');
  if (move) {
    const j = i + Number(move.dataset.qMove);
    if (j < 0 || j >= draft.questions.length) return;
    [draft.questions[i], draft.questions[j]] = [draft.questions[j], draft.questions[i]];
    dirty = true;
    renderQuestions(
      `[data-q="${j}"] [data-q-move="${move.dataset.qMove}"]:not([disabled]), [data-q="${j}"] [data-field="label"]`,
    );
    return;
  }
  if (t.closest('[data-q-remove]')) {
    draft.questions.splice(i, 1);
    dirty = true;
    renderQuestions(`[data-q="${Math.min(i, draft.questions.length - 1)}"] [data-field="label"]`);
    if (!draft.questions.length) $('#svAddQuestion')?.focus();
    return;
  }
  if (t.closest('[data-opt-add]')) {
    q.options.push('');
    dirty = true;
    renderQuestions(`[data-q="${i}"] [data-opt="${q.options.length - 1}"]`);
    return;
  }
  const rm = t.closest('[data-opt-remove]');
  if (rm && q.options.length > 2) {
    q.options.splice(Number(rm.dataset.optRemove), 1);
    dirty = true;
    renderQuestions(`[data-q="${i}"] [data-opt="${Math.max(0, Number(rm.dataset.optRemove) - 1)}"]`);
  }
}

// ---------------------------------------------------------------- Aksi bersama

function previewSurvey(s) {
  const questions = s.questions.map((q, i) => ({ ...cleanQuestion(q), id: q.id || `pratinjau${i}` }));
  if (!questions.length) return toast('Tambahkan minimal satu pertanyaan untuk melihat pratinjau.');
  openSurveyModal(
    {
      title: s.title.trim() || 'Formulir tanpa judul',
      description: (s.description ?? '').trim() || null,
      consentText: s.consentText,
      questions,
    },
    {
      preview: true,
      onSubmit: async () => {},
      onSnooze: () => toast('Pratinjau: "Nanti saja" menunda popup 24 jam untuk mahasiswa.'),
      onDismiss: () => toast('Pratinjau: "Jangan tampilkan lagi" menutup popup permanen untuk mahasiswa.'),
    },
  );
}

async function findSurvey(id) {
  if (draft?.id === id) return draft;
  const hit = items.find((s) => s.id === id);
  return hit ?? (await get(`/admin/surveys/${encodeURIComponent(id)}`)).survey;
}

async function rerender() {
  renderSurveys(params());
}

async function activate(id) {
  if (draft?.id === id && dirty) return toast('Simpan perubahan dulu sebelum mengaktifkan.');
  if (!items.length) items = (await get('/admin/surveys').catch(() => ({ items: [] }))).items;
  const active = items.find((s) => s.isActive && s.id !== id);
  const s = await findSurvey(id);
  const ok = await confirmDialog({
    title: 'Aktifkan formulir?',
    message: active
      ? `"${s.title}" akan muncul sebagai popup untuk mahasiswa. Formulir yang sedang aktif ("${active.title}") otomatis dinonaktifkan.`
      : `"${s.title}" akan muncul sebagai popup untuk mahasiswa setelah ${s.delaySeconds} detik pemakaian aktif.`,
    confirmLabel: 'Aktifkan',
  });
  if (!ok) return;
  try {
    await post(`/admin/surveys/${encodeURIComponent(id)}/activate`);
    toast('Formulir diaktifkan.');
    rerender();
  } catch (err) {
    toast(err.fields?.questions ?? err.message);
  }
}

async function deactivate(id) {
  try {
    await post(`/admin/surveys/${encodeURIComponent(id)}/deactivate`);
    toast('Formulir dinonaktifkan. Popup tidak lagi muncul.');
    rerender();
  } catch (err) {
    toast(err.message);
  }
}

async function duplicate(id) {
  try {
    const { survey } = await post(`/admin/surveys/${encodeURIComponent(id)}/duplicate`);
    toast('Salinan dibuat (nonaktif). Kamu bisa mengubah pertanyaannya.');
    navigate('admin', { tab: 'surveys', id: survey.id, view: 'edit' });
  } catch (err) {
    toast(err.message);
  }
}

async function del(id) {
  const s = await findSurvey(id);
  const n = s.counts?.completed ?? 0;
  const ok = await confirmDialog({
    title: 'Hapus formulir?',
    message: n
      ? `"${s.title}" beserta ${n} jawaban yang sudah masuk akan dihapus permanen. Ekspor CSV dulu jika datanya masih diperlukan.`
      : `"${s.title}" akan dihapus permanen.`,
    confirmLabel: 'Hapus formulir',
  });
  if (!ok) return;
  try {
    await remove(`/admin/surveys/${encodeURIComponent(id)}${n ? '?confirm=true' : ''}`);
    toast('Formulir dihapus.');
    navigate('admin', { tab: 'surveys' });
  } catch (err) {
    toast(err.message);
  }
}

async function back() {
  if (
    dirty &&
    !(await confirmDialog({
      title: 'Buang perubahan?',
      message: 'Perubahan yang belum disimpan akan hilang.',
      confirmLabel: 'Buang',
    }))
  )
    return;
  dirty = false;
  navigate('admin', { tab: 'surveys' });
}

const resultRenderers = [];
/** ADM-11 mendaftarkan tampilan hasil responden di sini. */
export function registerSurveyResults(fn) {
  resultRenderers.push(fn);
}

/** Tab Formulir: daftar, editor (?view=new / ?id=&view=edit), atau hasil (?id=&view=results). */
export function renderSurveys(p) {
  const view = p?.get('view');
  const id = p?.get('id');
  if (view === 'new') return renderEditor(null);
  if (id && view === 'results' && resultRenderers[0]) {
    draft = null;
    return resultRenderers[0](id, box());
  }
  if (id) return renderEditor(id);
  draft = null;
  return renderList();
}

export function initSurveys() {
  registerAdminTab('surveys', renderSurveys);
  const b = box();
  b.addEventListener('input', onEditorInput);
  b.addEventListener('submit', (e) => {
    if (e.target.id === 'surveyEditor') save(e);
  });
  b.addEventListener('click', (e) => {
    const t = e.target;
    const id = (attr) => t.closest(`[${attr}]`)?.getAttribute(attr);
    if (t.closest('[data-sv-new]')) return navigate('admin', { tab: 'surveys', view: 'new' });
    if (t.closest('[data-sv-back]')) return back();
    if (t.closest('[data-retry]')) return rerender();
    if (t.closest('[data-sv-preview-draft]')) return previewSurvey(draft);
    if (id('data-sv-edit'))
      return navigate('admin', { tab: 'surveys', id: id('data-sv-edit'), view: 'edit' });
    const menu = t.closest('[data-sv-menu]');
    if (menu) return surveyMenu(menu);
    if (id('data-sv-activate')) return activate(id('data-sv-activate'));
    if (id('data-sv-deactivate')) return deactivate(id('data-sv-deactivate'));
    if (id('data-sv-duplicate')) return duplicate(id('data-sv-duplicate'));
    onEditorClick(e);
  });
}
