import { post } from '../api.js';
import {
  clearErrors,
  fieldValue,
  fillSemesterOptions,
  handleFormError,
  showErrors,
  withBusy,
} from '../forms.js';
import { state } from '../state.js';
import { $, $$, toast } from '../utils.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let onAuthenticated = () => {};

const VIEWS = ['login', 'register', 'forgot', 'reset'];
const RESET_HASH = '#reset?token=';

/** Token dari tautan reset yang sedang dibuka, atau '' bila bukan tautan reset. */
export const resetToken = () =>
  location.hash.startsWith(RESET_HASH) ? location.hash.slice(RESET_HASH.length) : '';

export function selectAuthTab(tab) {
  const view = VIEWS.includes(tab) ? tab : 'login';
  // Meninggalkan form reset: buang token dari alamat dan riwayat.
  if (view !== 'reset' && resetToken()) history.replaceState(null, '', location.pathname);
  $('#loginScreen').dataset.view = view;
  $('#loginScreen .seg').hidden = view === 'forgot' || view === 'reset';
  $$('[role=tab][data-auth-tab]').forEach((b) =>
    b.setAttribute('aria-selected', String(b.dataset.authTab === view)),
  );
  VIEWS.forEach((v) => ($(`#${v}Form`).hidden = v !== view));
  if (view === 'forgot') showForgot();
  const first = $$('input', $(`#${view}Form`)).find((i) => i.offsetParent);
  (first ?? $('#forgotTitle')).focus({ preventScroll: true });
}

/** Siapkan layar lupa password; sent = permintaan email sudah diterima. */
function showForgot(sent = false) {
  const form = $('#forgotForm');
  const byEmail = Boolean(state.meta?.emailEnabled);
  clearErrors(form);
  $('#forgotTitle').textContent = sent ? 'Cek emailmu' : 'Lupa password?';
  $('#forgotIntro').textContent = sent
    ? 'Kalau akunnya terdaftar, tautan untuk membuat password baru sudah dikirim ke emailnya. Tautan berlaku 1 jam. Belum masuk? Periksa folder spam.'
    : byEmail
      ? 'Masukkan email atau NIM. Kami kirim tautan untuk membuat password baru ke email yang terdaftar.'
      : 'Hubungi admin CampusFlow di kampusmu dan sebutkan NIM-mu. Admin akan memberimu tautan untuk membuat password baru, berlaku 24 jam.';
  $('#forgotField').hidden = sent || !byEmail;
  form.querySelector('[type=submit]').hidden = sent || !byEmail;
}

export function showAuthScreen(tab = 'login') {
  $('#app').classList.add('hidden');
  $('#loginScreen').classList.remove('hidden');
  VIEWS.forEach((v) => {
    $(`#${v}Form`).reset();
    clearErrors($(`#${v}Form`));
  });
  const closed = Boolean(state.meta && !state.meta.registrationOpen);
  $('#registrationClosed').hidden = !closed;
  $('#registerForm button[type=submit]').disabled = closed;
  selectAuthTab(tab);
  // Hiasan: dimuat terpisah agar form tidak menunggunya.
  import('../ui/orbit.js').then((m) => m.startOrbit($('#authOrbit'))).catch(() => {});
}

function validateLogin(form) {
  const fields = {};
  if (!fieldValue(form, 'identifier')) fields.identifier = 'Email atau NIM wajib diisi';
  if (!form.elements.namedItem('password').value) fields.password = 'Password wajib diisi';
  return fields;
}

function validateRegister(form) {
  const fields = {};
  const name = fieldValue(form, 'name');
  const nim = fieldValue(form, 'nim');
  const email = fieldValue(form, 'email').toLowerCase();
  const password = form.elements.namedItem('password').value;
  if (!name) fields.name = 'Nama wajib diisi';
  if (!nim) fields.nim = 'NIM wajib diisi';
  else if (!/^\d{6,20}$/.test(nim)) fields.nim = 'NIM harus berupa 6–20 digit angka';
  if (!email) fields.email = 'Email wajib diisi';
  else if (!EMAIL_RE.test(email)) fields.email = 'Format email tidak valid';
  if (!password) fields.password = 'Password wajib diisi';
  else if (password.length < 8) fields.password = 'Password minimal 8 karakter';
  else if ([email, nim].includes(password.trim().toLowerCase()))
    fields.password = 'Password tidak boleh sama dengan email atau NIM';
  return fields;
}

export function initAuth(callback) {
  onAuthenticated = callback;
  fillSemesterOptions($('#regSemester'));
  $$('[data-auth-tab]').forEach((b) => b.addEventListener('click', () => selectAuthTab(b.dataset.authTab)));

  const loginForm = $('#loginForm');
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(loginForm);
    const fields = validateLogin(loginForm);
    if (Object.keys(fields).length) return showErrors(loginForm, fields);
    await withBusy(loginForm.querySelector('button[type=submit]'), async () => {
      try {
        const { user } = await post(
          '/auth/login',
          {
            identifier: fieldValue(loginForm, 'identifier'),
            password: loginForm.elements.namedItem('password').value,
          },
          { allow401: true },
        );
        onAuthenticated(user, false);
      } catch (err) {
        handleFormError(loginForm, err);
      }
    });
  });

  const forgotForm = $('#forgotForm');
  forgotForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(forgotForm);
    const identifier = fieldValue(forgotForm, 'identifier');
    if (!identifier) return showErrors(forgotForm, { identifier: 'Email atau NIM wajib diisi' });
    await withBusy(forgotForm.querySelector('button[type=submit]'), async () => {
      try {
        await post('/auth/forgot', { identifier });
        showForgot(true);
        $('#forgotTitle').focus();
      } catch (err) {
        handleFormError(forgotForm, err);
      }
    });
  });

  const resetForm = $('#resetForm');
  resetForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(resetForm);
    const password = resetForm.elements.namedItem('password').value;
    if (password.length < 8) return showErrors(resetForm, { password: 'Password minimal 8 karakter' });
    await withBusy(resetForm.querySelector('button[type=submit]'), async () => {
      try {
        await post('/auth/reset', { token: resetToken(), password });
        state.user = null;
        showAuthScreen('login');
        toast('Password baru tersimpan. Silakan masuk.');
      } catch (err) {
        handleFormError(resetForm, err);
      }
    });
  });

  const regForm = $('#registerForm');
  regForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(regForm);
    const fields = validateRegister(regForm);
    if (Object.keys(fields).length) return showErrors(regForm, fields);
    const semester = fieldValue(regForm, 'semester');
    await withBusy(regForm.querySelector('button[type=submit]'), async () => {
      try {
        const { user } = await post('/auth/register', {
          name: fieldValue(regForm, 'name'),
          nim: fieldValue(regForm, 'nim'),
          email: fieldValue(regForm, 'email'),
          password: regForm.elements.namedItem('password').value,
          studyProgram: fieldValue(regForm, 'studyProgram') || null,
          semester: semester ? Number(semester) : null,
          classGroup: fieldValue(regForm, 'classGroup') || null,
        });
        onAuthenticated(user, true);
      } catch (err) {
        handleFormError(regForm, err);
      }
    });
  });
}
