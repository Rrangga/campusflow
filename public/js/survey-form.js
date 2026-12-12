/**
 * Tampilan formulir responden yang SAMA untuk popup mahasiswa dan pratinjau admin.
 * Semua teks dari formulir di-escape; tidak ada style inline (CSP).
 */
import { clearErrors, handleFormError, showErrors, withBusy } from './forms.js';
import { closeModal, openModal } from './ui/overlay.js';
import { icon } from './ui/icon.js';
import { esc } from './utils.js';

/** Sama dengan DEFAULT_CONSENT_TEXT di server (dicek oleh test). */
export const DEFAULT_CONSENT_TEXT =
  'Data yang kamu isi digunakan untuk penelitian proyek Computational Thinking tentang pengelolaan waktu belajar mahasiswa. Data dikumpulkan seminimal mungkin, hanya diakses oleh tim proyek, tidak dipublikasikan dengan identitas pribadi, dan akan dihapus ketika tidak lagi diperlukan. Mengisi formulir ini bersifat sukarela.';
export const CONSENT_LABEL = 'Saya memahami dan setuju untuk berpartisipasi.';
export const SHORT_TEXT_MAX = 300;
export const LONG_TEXT_MAX = 3000;
export const TYPE_LABEL = {
  single: 'Pilihan tunggal',
  multiple: 'Pilihan ganda (checkbox)',
  scale: 'Skala 1–5',
  short_text: 'Teks singkat',
  long_text: 'Teks panjang',
};

const fieldName = (q) => `answers.${q.id}`;
const reqMark = (q) =>
  q.required ? ' <span class="sr-only">(wajib)</span>' : ' <span class="opt">(opsional)</span>';

function questionHTML(q, i, total, prefix = 'sq') {
  const name = esc(fieldName(q));
  const base = `${prefix}${i}`;
  const err = `<small class="field-error" data-error-for="${name}" id="${base}-err"></small>`;
  const no = `<span class="small text-2 sq-no">Pertanyaan ${i + 1} dari ${total}</span>`;
  const legend = `<legend class="label">${no}${esc(q.label)}${reqMark(q)}</legend>`;
  const wrap = (inner) =>
    `<fieldset class="field sq" data-qid="${esc(q.id)}" data-req="${q.required ? 1 : ''}" aria-describedby="${base}-err">${legend}${inner}${err}</fieldset>`;
  switch (q.type) {
    case 'single':
    case 'multiple': {
      const type = q.type === 'single' ? 'radio' : 'checkbox';
      const hint = q.type === 'multiple' ? '<small class="hint">Boleh pilih lebih dari satu.</small>' : '';
      const opts = (q.options ?? [])
        .map(
          (o, j) =>
            `<label class="choice" for="${base}-${j}"><input type="${type}" id="${base}-${j}" name="${name}" value="${esc(o)}"><span>${esc(o)}</span></label>`,
        )
        .join('');
      return wrap(`${hint}<div class="sq-opts">${opts}</div>`);
    }
    case 'scale': {
      const min = q.scaleMin ?? 1;
      const max = q.scaleMax ?? 5;
      const items = [];
      for (let n = min; n <= max; n++)
        items.push(
          `<label for="${base}-${n}"><input type="radio" class="sr-only" id="${base}-${n}" name="${name}" value="${n}">${n}</label>`,
        );
      const ends =
        q.minLabel || q.maxLabel
          ? `<div class="scale-ends"><span>${esc(q.minLabel ?? '')}</span><span>${esc(q.maxLabel ?? '')}</span></div>`
          : '';
      return wrap(`<div><div class="scale">${items.join('')}</div>${ends}</div>`);
    }
    case 'long_text':
      return wrap(
        `<label for="${base}" class="sr-only">${esc(q.label)}</label><textarea id="${base}" name="${name}" rows="4" maxlength="${LONG_TEXT_MAX}"></textarea>`,
      );
    default:
      return wrap(
        `<label for="${base}" class="sr-only">${esc(q.label)}</label><input id="${base}" name="${name}" maxlength="${SHORT_TEXT_MAX}" autocomplete="off">`,
      );
  }
}

/** Pratinjau statis di samping editor admin. */
export const questionsPreviewHTML = (questions) =>
  questions.map((q, i) => questionHTML(q, i, questions.length, 'pv')).join('');

const minutes = (n) => Math.max(1, Math.round(n / 2));

/**
 * Isi .modal-card untuk formulir. Tiga langkah: undangan (persetujuan), pertanyaan, terima kasih.
 * Mobile: satu pertanyaan per layar; desktop: semua pertanyaan digulir.
 * @param {{title:string, description?:string|null, consentText:string, questions:any[]}} survey
 * @param {{ preview?: boolean, startAtForm?: boolean }} [opts] startAtForm = dibuka sendiri dari Profil
 */
function surveyCardHTML(survey, { preview = false, startAtForm = false } = {}) {
  const n = survey.questions.length;
  const banner = preview
    ? '<p class="alert note" role="note">Mode pratinjau: tampilan sama seperti yang dilihat mahasiswa. Jawaban tidak dikirim.</p>'
    : '';
  const close = `<button type="button" class="icon-btn" data-survey-act="close" aria-label="Tutup">${icon('x')}</button>`;
  const later = startAtForm
    ? '<button type="button" class="btn secondary" data-survey-act="close">Batal</button>'
    : '<button type="button" class="btn secondary" data-survey-act="snooze">Nanti saja</button>';
  return `<div data-survey-step="intro" class="stack">
      <div class="modal-head"><div><p class="caption">${esc(survey.title)}</p><h2 id="surveyTitle">Bantu kami ${minutes(n)} menit?</h2></div>${close}</div>
      ${banner}
      ${survey.description ? `<p>${esc(survey.description)}</p>` : ''}
      <p class="small text-2">${n} pertanyaan · ±${minutes(n)} menit</p>
      <div class="sv-consent small text-2" tabindex="0" role="region" aria-label="Teks persetujuan">${esc(survey.consentText)}</div>
      <label class="choice sv-check" for="surveyConsent"><input type="checkbox" id="surveyConsent" name="consent" form="surveyForm"><span>${esc(CONSENT_LABEL)}</span></label>
      <div class="modal-foot">${later}<button type="button" class="btn primary" data-survey-act="start" disabled>Isi sekarang</button></div>
      ${startAtForm ? '' : '<button type="button" class="link sv-never" data-survey-act="dismiss">Jangan tampilkan lagi</button>'}
    </div>
    <form data-survey-step="form" id="surveyForm" class="sv-form" novalidate hidden>
      <div class="modal-head"><h2 tabindex="-1">${esc(survey.title)}</h2>${close}</div>
      ${banner}
      <small class="field-error" data-error-for="consent"></small>
      <div class="bar sv-bar"><i></i></div>
      ${survey.questions.map((q, i) => questionHTML(q, i, n)).join('')}
      <div class="form-error" role="alert"></div>
      <div class="modal-foot"><button type="button" class="btn secondary sv-prev" data-survey-act="prev">Kembali</button><button type="button" class="btn primary sv-next" data-survey-act="next">Lanjut</button><button type="submit" class="btn primary sv-submit"><span data-label>Kirim jawaban</span></button></div>
    </form>
    <div data-survey-step="done" class="empty sv-done" hidden>${icon('circle-check')}<h3 tabindex="-1">Terima kasih!</h3><p>${preview ? 'Pratinjau selesai: semua jawaban valid. Tidak ada data yang dikirim.' : 'Jawabanmu sudah tersimpan. Formulir ini tidak akan muncul lagi.'}</p><button type="button" class="btn primary" data-survey-act="close">Tutup</button></div>`;
}

/** Tampilkan satu langkah (intro | form | done) dan pindahkan fokus. */
function showStep(card, step) {
  card.querySelectorAll('[data-survey-step]').forEach((el) => (el.hidden = el.dataset.surveyStep !== step));
  if (step === 'form') goTo(card, 0);
  const target = card.querySelector(`[data-survey-step="${step}"]`);
  target?.querySelector(step === 'intro' ? 'input' : 'h3, h2[tabindex]')?.focus();
}

/** Mobile: tampilkan pertanyaan ke-i saja (CSS menyembunyikan .is-off di bawah 834px). */
function goTo(card, i) {
  const qs = [...card.querySelectorAll('.sq')];
  const last = qs.length - 1;
  const idx = Math.max(0, Math.min(i, last));
  card.dataset.q = String(idx);
  qs.forEach((q, j) => q.classList.toggle('is-off', j !== idx));
  card.querySelector('.sv-bar i').style.width = `${qs.length ? ((idx + 1) / qs.length) * 100 : 100}%`;
  card.querySelector('.sv-prev').disabled = idx === 0;
  card.querySelector('.sv-next').classList.toggle('is-last', idx === last || !qs.length);
  card.querySelector('.sv-submit').classList.toggle('is-last', idx === last || !qs.length);
  card.scrollTop = 0;
}

/** "Lanjut" di mobile: cek pertanyaan wajib yang sedang tampil. */
function next(card) {
  const i = Number(card.dataset.q || 0);
  const q = card.querySelectorAll('.sq')[i];
  if (q?.dataset.req) {
    const filled = [...q.querySelectorAll('input, textarea')].some((el) =>
      el.type === 'radio' || el.type === 'checkbox' ? el.checked : el.value.trim(),
    );
    const slot = q.querySelector('.field-error');
    slot.textContent = filled ? '' : 'Wajib diisi';
    if (!filled) return;
  }
  goTo(card, i + 1);
}

/** Ambil jawaban dari form; jawaban kosong tidak dimasukkan. */
function collectAnswers(form, questions) {
  const answers = {};
  for (const q of questions) {
    const name = CSS.escape(fieldName(q));
    if (q.type === 'multiple') {
      const vals = [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((el) => el.value);
      if (vals.length) answers[q.id] = vals;
    } else if (q.type === 'single' || q.type === 'scale') {
      const el = form.querySelector(`input[name="${name}"]:checked`);
      if (el) answers[q.id] = q.type === 'scale' ? Number(el.value) : el.value;
    } else {
      const el = form.querySelector(`[name="${name}"]`);
      const v = el ? el.value.trim() : '';
      if (v) answers[q.id] = v;
    }
  }
  return answers;
}

/** Validasi lokal (sama dengan server) → { field: pesan }. */
function validateLocal(form, questions, answers) {
  const fields = {};
  if (!form.elements.namedItem('consent').checked) fields.consent = 'Centang persetujuan terlebih dahulu';
  for (const q of questions) {
    const v = answers[q.id];
    if (q.required && v === undefined) fields[fieldName(q)] = 'Wajib diisi';
    else if (q.type === 'short_text' && typeof v === 'string' && v.length > SHORT_TEXT_MAX)
      fields[fieldName(q)] = `Maksimal ${SHORT_TEXT_MAX} karakter`;
    else if (q.type === 'long_text' && typeof v === 'string' && v.length > LONG_TEXT_MAX)
      fields[fieldName(q)] = `Maksimal ${LONG_TEXT_MAX} karakter`;
  }
  return fields;
}

/** Gulir ke pesan error pertama (grup radio tidak bisa difokuskan oleh showErrors). */
function revealFirstError(form) {
  const slot = [...form.querySelectorAll('[data-error-for]')].find((el) => el.textContent);
  if (!slot) return;
  const box = slot.closest('.sq') ?? slot;
  const card = document.getElementById('surveyCard');
  const qs = [...card.querySelectorAll('.sq')];
  if (qs.includes(box)) goTo(card, qs.indexOf(box));
  else if (slot.dataset.errorFor === 'consent') return showStep(card, 'intro');
  box.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const input = box.querySelector('input, textarea');
  input?.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- Kontroler modal

let current = null; // { survey, preview, handlers, openedAt, acted }

/**
 * Buka #surveyModal.
 * @param {object} survey
 * @param {{ preview?: boolean, startAtForm?: boolean,
 *   onStart?: () => void, onSnooze?: () => void, onDismiss?: () => void,
 *   onSubmit?: (body: {consent: true, answers: object, durationSeconds: number}) => Promise<void>,
 *   onClose?: (acted: boolean) => void }} opts
 */
export function openSurveyModal(survey, opts = {}) {
  const modal = document.getElementById('surveyModal');
  const card = document.getElementById('surveyCard');
  initSurveyModal();
  card.innerHTML = surveyCardHTML(survey, opts);
  current = { survey, opts, openedAt: null, acted: false };
  openModal(modal, { focus: false });
  showStep(card, 'intro');
}

function finish(kind) {
  if (!current) return;
  current.acted = true;
  const modal = document.getElementById('surveyModal');
  if (kind === 'snooze') current.opts.onSnooze?.();
  if (kind === 'dismiss') current.opts.onDismiss?.();
  closeModal(modal);
}

async function onSubmit(e) {
  e.preventDefault();
  if (!current) return;
  const form = e.target;
  const { survey, opts } = current;
  // Mobile: Enter di pertanyaan yang belum terakhir = "Lanjut" (tombol kirim sedang disembunyikan).
  if (!form.querySelector('.sv-submit').offsetParent) return next(document.getElementById('surveyCard'));
  clearErrors(form);
  const answers = collectAnswers(form, survey.questions);
  const fields = validateLocal(form, survey.questions, answers);
  if (Object.keys(fields).length) {
    showErrors(form, fields, 'Masih ada isian yang perlu dilengkapi.');
    revealFirstError(form);
    return;
  }
  const durationSeconds = current.openedAt ? Math.round((Date.now() - current.openedAt) / 1000) : 0;
  await withBusy(form.querySelector('button[type=submit]'), async () => {
    try {
      await opts.onSubmit?.({ consent: true, answers, durationSeconds });
      current.acted = true;
      showStep(document.getElementById('surveyCard'), 'done');
    } catch (err) {
      handleFormError(form, err);
      revealFirstError(form);
    }
  });
}

let ready = false;
function initSurveyModal() {
  if (ready) return;
  ready = true;
  const modal = document.getElementById('surveyModal');
  const card = document.getElementById('surveyCard');
  modal.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-survey-act]');
    if (!btn || !current) return;
    const act = btn.dataset.surveyAct;
    if (act === 'start') {
      current.openedAt ??= Date.now();
      showStep(card, 'form');
      current.opts.onStart?.();
    } else if (act === 'next') next(card);
    else if (act === 'prev') goTo(card, Number(card.dataset.q || 0) - 1);
    else if (act === 'snooze' || act === 'dismiss') finish(act);
    else if (act === 'close') closeModal(modal);
  });
  card.addEventListener('submit', onSubmit);
  card.addEventListener('change', (e) => {
    if (e.target.id === 'surveyConsent')
      card.querySelector('[data-survey-act="start"]').disabled = !e.target.checked;
  });
  // Esc / tombol × / latar: beri tahu pemanggil apakah user sudah memilih sesuatu.
  modal.addEventListener('modal:close', () => {
    if (!current) return;
    const { opts, acted } = current;
    current = null;
    opts.onClose?.(acted);
  });
}
