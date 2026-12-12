/** Form di drawer (desktop) / bottom sheet (HP) yang dibangun dari JS: satu modal #sheet untuk semua form kelas. */
import { clearErrors, handleFormError, withBusy } from '../forms.js';
import { $, esc } from '../utils.js';
import { closeModal, openModal } from './overlay.js';

let seq = 0;

const label = (id, text, opt) =>
  `<label for="${id}">${esc(text)}${opt ? ' <span class="opt">(opsional)</span>' : ''}</label>`;
export const errorSlot = (name) => `<small class="field-error" data-error-for="${esc(name)}"></small>`;

/**
 * Satu isian form (nilai di-escape). `rows` → textarea, `options` ([[nilai, label]]) → select.
 * @param {{ name: string, text: string, value?: any, opt?: boolean, max?: number, rows?: number, type?: string, placeholder?: string, options?: Array<[string, string]>, attrs?: string }} f
 */
export function field({
  name,
  text,
  value = '',
  opt = false,
  max,
  rows,
  type = 'text',
  placeholder = '',
  options,
  attrs = '',
}) {
  const id = `f${++seq}`;
  const common = `id="${id}" name="${esc(name)}"${max ? ` maxlength="${max}"` : ''}${opt ? '' : ' required'} ${attrs}`;
  const hint = placeholder ? ` placeholder="${esc(placeholder)}"` : '';
  let control;
  if (options)
    control = `<select ${common}>${options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  else if (rows) control = `<textarea ${common} rows="${rows}"${hint}>${esc(value ?? '')}</textarea>`;
  else control = `<input ${common} type="${type}" value="${esc(value ?? '')}" autocomplete="off"${hint}>`;
  return `<div class="field">${label(id, text, opt)}${control}${errorSlot(name)}</div>`;
}

/** Pilihan tunggal sebagai segmented control. */
export const segField = ({ name, text, value, options }) =>
  `<fieldset class="field"><legend class="label">${esc(text)}</legend><div class="seg">${options
    .map(
      ([v, t]) =>
        `<label><input type="radio" name="${esc(name)}" value="${esc(v)}"${v === value ? ' checked' : ''}>${esc(t)}</label>`,
    )
    .join('')}</div>${errorSlot(name)}</fieldset>`;

/**
 * Buka sheet berisi form. `onSubmit(form)` melempar ApiError → ditampilkan per kolom;
 * mengembalikan `false` → sheet tetap terbuka.
 */
export function openSheet({ title, body, submit = 'Simpan', danger = false, onSubmit, onReady }) {
  const modal = $('#sheet');
  $('#sheetTitle').textContent = title;
  const box = $('#sheetBody');
  box.innerHTML = `<form novalidate>${body}<div class="form-error" role="alert"></div><div class="modal-foot"><button type="button" class="btn secondary" data-close-modal>Batal</button><button type="submit" class="btn ${danger ? 'danger' : 'primary'}"><span data-label>${esc(submit)}</span></button></div></form>`;
  const form = box.firstElementChild;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    await withBusy(form.querySelector('[type=submit]'), async () => {
      try {
        if ((await onSubmit(form)) !== false) closeModal(modal);
      } catch (err) {
        handleFormError(form, err);
      }
    });
  });
  onReady?.(form);
  openModal(modal);
  return form;
}
