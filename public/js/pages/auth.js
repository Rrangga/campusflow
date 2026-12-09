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
import { $, $$ } from '../utils.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let onAuthenticated = () => {};

export function selectAuthTab(tab) {
  const isLogin = tab !== 'register';
  $$('.auth-tab').forEach((b) => {
    const selected = b.dataset.authTab === (isLogin ? 'login' : 'register');
    b.classList.toggle('selected', selected);
    b.setAttribute('aria-selected', String(selected));
  });
  $('#loginForm').classList.toggle('hidden', !isLogin);
  $('#registerForm').classList.toggle('hidden', isLogin);
  const form = isLogin ? $('#loginForm') : $('#registerForm');
  form.querySelector('input')?.focus();
}

export function showAuthScreen(tab = 'login') {
  $('#app').classList.add('hidden');
  $('#loginScreen').classList.remove('hidden');
  $('#loginForm').reset();
  $('#registerForm').reset();
  clearErrors($('#loginForm'));
  clearErrors($('#registerForm'));
  const closed = state.meta && !state.meta.registrationOpen;
  $('#registrationClosed').classList.toggle('hidden', !closed);
  $('#registerForm button[type=submit]').disabled = Boolean(closed);
  selectAuthTab(tab);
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
