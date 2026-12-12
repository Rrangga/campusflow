/** Onboarding sekali per akun: lengkapi profil, lalu pilih buat kelas / gabung / pakai sendiri. */
import { post } from '../api.js';
import { clearErrors, fieldValue, handleFormError, showErrors, withBusy } from '../forms.js';
import { state } from '../state.js';
import { $ } from '../utils.js';
import { showAuthView } from './auth.js';

const NIM_RE = /^\d{6,20}$/;
let finish = () => {};

/** Kode dari input bebas: kode polos, tautan /j/KODE, atau #join/KODE. '' bila tidak terbaca. */
export function parseClassCode(value) {
  const raw = value.trim();
  const fromLink = /(?:\/j\/|#join\/)([a-z0-9]+)/i.exec(raw)?.[1];
  const code = (fromLink ?? raw.replace(/[\s-]/g, '')).toUpperCase();
  return /^[A-Z0-9]{8}$/.test(code) ? code : '';
}

/** @param {(hash: string) => void} done dipanggil dengan hash tujuan setelah jalur dipilih */
export function startOnboarding(done) {
  finish = done;
  const form = $('#onboardingForm');
  clearErrors(form);
  for (const key of ['name', 'nim', 'university', 'studyProgram'])
    form.elements.namedItem(key).value = state.user[key] ?? '';
  showAuthView('onboarding');
}

export function initOnboarding() {
  const form = $('#onboardingForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    const body = Object.fromEntries(
      ['name', 'nim', 'university', 'studyProgram']
        .map((key) => [key, fieldValue(form, key)])
        .filter(([, v]) => v),
    );
    const fields = {};
    if (!body.name) fields.name = 'Nama wajib diisi';
    if (body.nim && !NIM_RE.test(body.nim)) fields.nim = 'NIM harus berupa 6–20 digit angka';
    if (Object.keys(fields).length) return showErrors(form, fields);
    await withBusy(form.querySelector('[type=submit]'), async () => {
      try {
        state.user = (await post('/me/onboarding', body)).user;
        $('#pathForm').reset();
        $('#pathJoin').hidden = true;
        $('[data-path=join]').setAttribute('aria-expanded', 'false');
        showAuthView('path');
      } catch (err) {
        handleFormError(form, err);
      }
    });
  });

  const path = $('#pathForm');
  path.addEventListener('click', (e) => {
    const choice = e.target.closest('[data-path]')?.dataset.path;
    if (choice === 'create') finish('#kelas?buat=1');
    else if (choice === 'solo') finish('#dashboard');
    else if (choice === 'join') {
      $('#pathJoin').hidden = false;
      $('[data-path=join]').setAttribute('aria-expanded', 'true');
      $('#pathCode').focus();
    }
  });
  path.addEventListener('submit', (e) => {
    e.preventDefault();
    clearErrors(path);
    const code = parseClassCode(fieldValue(path, 'code'));
    if (!code) return showErrors(path, { code: 'Kode kelas terdiri dari 8 huruf atau angka' });
    finish(`#join/${code}`);
  });
}
