import { post } from '../api.js';
import { clearErrors, fieldValue, handleFormError, showErrors, withBusy } from '../forms.js';
import { state } from '../state.js';
import { $, $$, toast } from '../utils.js';
import { intent } from './join-intent.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let onAuthenticated = () => {};

const VIEWS = ['login', 'register', 'forgot', 'reset', 'onboarding', 'path', 'join'];
/** Alasan gagal dari callback Google: `/#masuk?error=…`. */
const GOOGLE_ERRORS = {
  google: 'Masuk dengan Google gagal atau dibatalkan. Coba lagi, atau masuk dengan password.',
  closed: 'Pendaftaran akun baru sedang ditutup. Akun yang sudah ada tetap bisa masuk.',
  disabled: 'Akun ini dinonaktifkan. Hubungi pengelola.',
};
const RESET_HASH = '#reset?token=';

/** Token dari tautan reset yang sedang dibuka, atau '' bila bukan tautan reset. */
export const resetToken = () =>
  location.hash.startsWith(RESET_HASH) ? location.hash.slice(RESET_HASH.length) : '';

export function selectAuthTab(tab) {
  const view = VIEWS.includes(tab) ? tab : 'login';
  // Meninggalkan form reset: buang token dari alamat dan riwayat.
  if (view !== 'reset' && resetToken()) history.replaceState(null, '', location.pathname);
  $('#loginScreen').dataset.view = view;
  const entry = view === 'login' || view === 'register';
  $('#loginScreen .seg').hidden = !entry;
  $('#googleBox').hidden = !entry || !state.meta?.googleLogin;
  $$('[role=tab][data-auth-tab]').forEach((b) =>
    b.setAttribute('aria-selected', String(b.dataset.authTab === view)),
  );
  VIEWS.forEach((v) => ($(`#${v}Form`).hidden = v !== view));
  $('#googleBtn').href = intent.get()
    ? `/api/auth/google/start?next=${encodeURIComponent(`/#join/${intent.get()}`)}`
    : '/api/auth/google/start';
  if (view === 'forgot') showForgot();
  const first = $$('input', $(`#${view}Form`)).find((i) => i.offsetParent);
  (first ?? $(`#${view}Title`))?.focus({ preventScroll: true });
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
      : `Fitur email belum aktif. ${state.meta?.googleLogin ? 'Masuk dengan Google' : 'Coba ingat lagi passwordmu'} atau buat akun baru.`;
  $('#forgotField').hidden = sent || !byEmail;
  form.querySelector('[type=submit]').hidden = sent || !byEmail;
}

/** Tampilkan satu panel layar penuh (dipakai juga oleh onboarding dan halaman gabung kelas). */
export function showAuthView(view) {
  $('#app').classList.add('hidden');
  $('#loginScreen').classList.remove('hidden');
  selectAuthTab(view);
  // Hiasan: dimuat terpisah agar form tidak menunggunya.
  import('../ui/orbit.js').then((m) => m.startOrbit($('#authOrbit'))).catch(() => {});
}

/** Ambil alasan gagal login Google dari alamat lalu bersihkan alamatnya. */
function takeGoogleError() {
  if (!location.hash.startsWith('#masuk')) return '';
  const reason = new URLSearchParams(location.hash.split('?')[1] ?? '').get('error');
  history.replaceState(null, '', location.pathname);
  return reason ? (GOOGLE_ERRORS[reason] ?? GOOGLE_ERRORS.google) : '';
}

export function showAuthScreen(tab = 'login') {
  VIEWS.forEach((v) => {
    $(`#${v}Form`).reset();
    clearErrors($(`#${v}Form`));
  });
  const closed = Boolean(state.meta && !state.meta.registrationOpen);
  $('#registrationClosed').hidden = !closed;
  $('#registerForm button[type=submit]').disabled = closed;
  showAuthView(tab);
  const error = takeGoogleError();
  if (error) $('#loginForm .form-error').textContent = error;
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
  const email = fieldValue(form, 'email').toLowerCase();
  const password = form.elements.namedItem('password').value;
  if (!name) fields.name = 'Nama wajib diisi';
  if (!email) fields.email = 'Email wajib diisi';
  else if (!EMAIL_RE.test(email)) fields.email = 'Format email tidak valid';
  if (!password) fields.password = 'Password wajib diisi';
  else if (password.length < 8) fields.password = 'Password minimal 8 karakter';
  else if (password.trim().toLowerCase() === email)
    fields.password = 'Password tidak boleh sama dengan email';
  return fields;
}

export function initAuth(callback) {
  onAuthenticated = callback;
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
        onAuthenticated(user);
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
    await withBusy(regForm.querySelector('button[type=submit]'), async () => {
      try {
        const { user } = await post('/auth/register', {
          name: fieldValue(regForm, 'name'),
          email: fieldValue(regForm, 'email'),
          password: regForm.elements.namedItem('password').value,
        });
        onAuthenticated(user);
      } catch (err) {
        handleFormError(regForm, err);
      }
    });
  });
}
