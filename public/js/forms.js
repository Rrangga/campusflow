import { ApiError } from './api.js';
import { icon } from './ui/icon.js';
import { toast } from './utils.js';

let errorSeq = 0;

export function clearErrors(form) {
  form.querySelectorAll('[data-error-for]').forEach((el) => (el.textContent = ''));
  form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  const fe = form.querySelector('.form-error');
  if (fe) fe.textContent = '';
}

/** Tampilkan pesan per kolom di bawah input (dan pesan umum di .form-error). */
export function showErrors(form, fields = {}, message = '') {
  const leftovers = [];
  let first = null;
  for (const [name, msg] of Object.entries(fields)) {
    const slot = form.querySelector(`[data-error-for="${CSS.escape(name)}"]`);
    const input = form.elements.namedItem(name);
    if (!slot) {
      leftovers.push(msg);
      continue;
    }
    slot.textContent = msg;
    if (input instanceof HTMLElement) {
      slot.id ||= `err-${++errorSeq}`;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', slot.id);
      first ??= input;
    }
  }
  const fe = form.querySelector('.form-error');
  const general = [message, ...leftovers].filter(Boolean).join(' ');
  if (fe) fe.textContent = general;
  else if (general) toast(general);
  first?.focus();
}

/** Tangani error dari API untuk sebuah form. */
export function handleFormError(form, err) {
  if (err instanceof ApiError && err.fields && Object.keys(err.fields).length) {
    showErrors(form, err.fields, err.code === 'VALIDATION_ERROR' ? '' : err.message);
  } else {
    showErrors(form, {}, err?.message || 'Terjadi kesalahan. Coba lagi.');
  }
}

/** Jalankan aksi async dengan state loading di tombol. */
export async function withBusy(button, fn) {
  if (!button) return fn();
  const label = button.querySelector('[data-label]') ?? button;
  const text = label.textContent;
  button.setAttribute('aria-busy', 'true');
  button.disabled = true;
  label.textContent = 'Memuat…';
  try {
    return await fn();
  } finally {
    button.removeAttribute('aria-busy');
    button.disabled = false;
    label.textContent = text;
  }
}

export function fillSemesterOptions(select) {
  if (select.options.length > 1) return;
  for (let i = 1; i <= 14; i++) select.add(new Option(String(i), String(i)));
}

/** Ambil nilai input (trim) dari form berdasarkan name. */
export function fieldValue(form, name) {
  const el = form.elements.namedItem(name);
  return el && 'value' in el ? String(el.value).trim() : '';
}

/** Tombol mata [data-reveal] (tampilkan password) + hapus tanda galat saat field diubah. */
export function initPasswordToggles() {
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.getAttribute?.('aria-invalid') !== 'true') return;
    el.removeAttribute('aria-invalid');
    const slot = el.form?.querySelector(`[data-error-for="${CSS.escape(el.name)}"]`);
    if (slot) slot.textContent = '';
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-reveal]');
    const input = btn?.parentElement.querySelector('input');
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
    btn.innerHTML = icon(show ? 'eye-off' : 'eye');
  });
}
