/**
 * Tampilan formulir responden yang SAMA untuk popup mahasiswa dan pratinjau admin.
 * Semua teks dari formulir di-escape; tidak ada style inline (CSP).
 */
import { clearErrors, handleFormError, showErrors, withBusy } from './forms.js';
import { closeModal, openModal } from './ui/overlay.js';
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
  q.required
    ? ' <span class="req" aria-hidden="true">*</span><span class="visually-hidden">(wajib)</span>'
    : ' <span class="optional">(opsional)</span>';

function questionHTML(q, i) {
  const name = esc(fieldName(q));
  const base = `sq${i}`;
  const err = `<small class="field-error" data-error-for="${name}" id="${base}-err"></small>`;
  const legend = `<legend><span class="survey-qno">${i + 1}.</span> ${esc(q.label)}${reqMark(q)}</legend>`;
  switch (q.type) {
    case 'single':
    case 'multiple': {
      const type = q.type === 'single' ? 'radio' : 'checkbox';
      const hint = q.type === 'multiple' ? '<p class="survey-hint">Boleh pilih lebih dari satu.</p>' : '';
      const opts = (q.options ?? [])
        .map(
          (o, j) =>
            `<label class="survey-choice" for="${base}-${j}"><input type="${type}" id="${base}-${j}" name="${name}" value="${esc(o)}"> <span>${esc(o)}</span></label>`,
        )
        .join('');
      return `<fieldset class="survey-q" data-qid="${esc(q.id)}" aria-describedby="${base}-err">${legend}${hint}<div class="survey-choices">${opts}</div>${err}</fieldset>`;
    }
    case 'scale': {
      const min = q.scaleMin ?? 1;
      const max = q.scaleMax ?? 5;
      const items = [];
      for (let n = min; n <= max; n++)
        items.push(
          `<label class="scale-item" for="${base}-${n}"><input type="radio" id="${base}-${n}" name="${name}" value="${n}"><span>${n}</span></label>`,
        );
      const ends =
        q.minLabel || q.maxLabel
          ? `<div class="scale-ends"><span>${esc(q.minLabel ? `${min} = ${q.minLabel}` : '')}</span><span>${esc(q.maxLabel ? `${max} = ${q.maxLabel}` : '')}</span></div>`
          : '';
      return `<fieldset class="survey-q" data-qid="${esc(q.id)}" aria-describedby="${base}-err">${legend}<div class="scale-row">${items.join('')}</div>${ends}${err}</fieldset>`;
    }
    case 'long_text':
      return `<div class="survey-q" data-qid="${esc(q.id)}"><label class="survey-q-label" for="${base}"><span class="survey-qno">${i + 1}.</span> ${esc(q.label)}${reqMark(q)}</label><textarea id="${base}" name="${name}" rows="4" maxlength="${LONG_TEXT_MAX}"></textarea>${err}</div>`;
    default:
      return `<div class="survey-q" data-qid="${esc(q.id)}"><label class="survey-q-label" for="${base}"><span class="survey-qno">${i + 1}.</span> ${esc(q.label)}${reqMark(q)}</label><input id="${base}" name="${name}" maxlength="${SHORT_TEXT_MAX}" autocomplete="off">${err}</div>`;
  }
}

/**
 * Isi .modal-card untuk formulir. Tiga langkah: intro (persetujuan + tombol), form, selesai.
 * @param {{title:string, description?:string|null, consentText:string, questions:any[]}} survey
 * @param {{ preview?: boolean, startAtForm?: boolean }} [opts]
 */
export function surveyCardHTML(survey, { preview = false, startAtForm = false } = {}) {
  const banner = preview
    ? '<p class="preview-banner" role="note">Mode pratinjau — tampilan ini sama seperti yang dilihat mahasiswa. Jawaban tidak dikirim.</p>'
    : '';
  const desc = survey.description ? `<p class="survey-desc">${esc(survey.description)}</p>` : '';
  const consent = `<div class="consent-box"><b>Persetujuan</b><p>${esc(survey.consentText)}</p></div>`;
  return `<div class="modal-heading"><div><span class="eyebrow">FORMULIR RESPONDEN</span><h2 id="surveyTitle">${esc(survey.title)}</h2></div><button type="button" class="icon-btn" data-survey-act="close" aria-label="Tutup">×</button></div>
    ${banner}
    <div data-survey-step="intro"${startAtForm ? ' hidden' : ''}>
      ${desc}${consent}
      <p class="muted survey-meta">${survey.questions.length} pertanyaan · sekitar ${Math.max(1, Math.round(survey.questions.length / 2))} menit</p>
      <div class="survey-intro-actions">
        <button type="button" class="btn primary" data-survey-act="start">Isi sekarang</button>
        <button type="button" class="btn ghost" data-survey-act="snooze">Nanti saja</button>
        <button type="button" class="text-button" data-survey-act="dismiss">Jangan tampilkan lagi</button>
      </div>
    </div>
    <form data-survey-step="form" class="survey-form" novalidate${startAtForm ? '' : ' hidden'}>
      ${startAtForm ? `${desc}${consent}` : ''}
      <label class="consent-check" for="surveyConsent"><input type="checkbox" id="surveyConsent" name="consent"> <span>${esc(CONSENT_LABEL)}</span></label>
      <small class="field-error" data-error-for="consent"></small>
      ${survey.questions.map(questionHTML).join('')}
      <div class="form-error" role="alert"></div>
      <div class="modal-actions"><button type="button" class="btn ghost" data-survey-act="snooze">Nanti saja</button><button type="submit" class="btn primary"><span data-label>Kirim jawaban</span></button></div>
    </form>
    <div data-survey-step="done" hidden><div class="survey-done"><span class="survey-done-icon" aria-hidden="true">✓</span><h3 tabindex="-1">Terima kasih!</h3><p class="muted">${preview ? 'Pratinjau selesai: semua jawaban valid. Tidak ada data yang dikirim.' : 'Jawabanmu sudah tersimpan. Formulir ini tidak akan muncul lagi.'}</p><button type="button" class="btn primary" data-survey-act="close">Tutup</button></div></div>`;
}

/** Tampilkan satu langkah (intro | form | done) dan pindahkan fokus. */
export function showStep(card, step) {
  card.querySelectorAll('[data-survey-step]').forEach((el) => (el.hidden = el.dataset.surveyStep !== step));
  const target = card.querySelector(`[data-survey-step="${step}"]`);
  const focusable = target?.querySelector('h3, input, button');
  focusable?.focus();
}

/** Ambil jawaban dari form; jawaban kosong tidak dimasukkan. */
export function collectAnswers(form, questions) {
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
export function validateLocal(form, questions, answers) {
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
export function revealFirstError(form) {
  const slot = [...form.querySelectorAll('[data-error-for]')].find((el) => el.textContent);
  if (!slot) return;
  const box = slot.closest('.survey-q, .consent-check') ?? slot;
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
  card.innerHTML = surveyCardHTML(survey, opts);
  current = { survey, opts, openedAt: opts.startAtForm ? Date.now() : null, acted: false };
  openModal(modal);
  card.scrollTop = 0;
  if (opts.startAtForm) opts.onStart?.();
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

export function initSurveyModal() {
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
    } else if (act === 'snooze' || act === 'dismiss') finish(act);
    else if (act === 'close') closeModal(modal);
  });
  card.addEventListener('submit', onSubmit);
  // Esc / tombol × / latar: beri tahu pemanggil apakah user sudah memilih sesuatu.
  modal.addEventListener('modal:close', () => {
    if (!current) return;
    const { opts, acted } = current;
    current = null;
    opts.onClose?.(acted);
  });
}
