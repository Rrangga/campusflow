import { patch, putFile, remove } from '../api.js';
import {
  clearErrors,
  fieldValue,
  fillSemesterOptions,
  handleFormError,
  showErrors,
  withBusy,
} from '../forms.js';
import { state } from '../state.js';
import { openImageCropper } from '../ui/cropper.js';
import { renderUser } from '../user-ui.js';
import { $, toast } from '../utils.js';

/** Isi form profil dari data user saat ini. */
export function fillProfileForm() {
  const u = state.user;
  if (!u) return;
  const form = $('#profileForm');
  clearErrors(form);
  form.elements.namedItem('name').value = u.name ?? '';
  form.elements.namedItem('nim').value = u.nim ?? '';
  form.elements.namedItem('studyProgram').value = u.studyProgram ?? '';
  form.elements.namedItem('faculty').value = u.faculty ?? '';
  form.elements.namedItem('university').value = u.university ?? '';
  form.elements.namedItem('semester').value = u.semester ? String(u.semester) : '';
  form.elements.namedItem('classGroup').value = u.classGroup ?? '';
  form.elements.namedItem('whatsapp').value = u.whatsapp ? `+${u.whatsapp}` : '';
}

export function initProfile() {
  const form = $('#profileForm');
  fillSemesterOptions($('#profileSemester'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    const fields = {};
    const name = fieldValue(form, 'name');
    const nim = fieldValue(form, 'nim');
    if (!name) fields.name = 'Nama wajib diisi';
    if (nim && !/^\d{6,20}$/.test(nim)) fields.nim = 'NIM harus berupa 6–20 digit angka';
    if (Object.keys(fields).length) return showErrors(form, fields);
    const semester = fieldValue(form, 'semester');
    await withBusy(form.querySelector('button[type=submit]'), async () => {
      try {
        const { user } = await patch('/me', {
          name,
          nim: nim || undefined,
          studyProgram: fieldValue(form, 'studyProgram') || null,
          faculty: fieldValue(form, 'faculty') || null,
          university: fieldValue(form, 'university') || null,
          semester: semester ? Number(semester) : null,
          classGroup: fieldValue(form, 'classGroup') || null,
          whatsapp: fieldValue(form, 'whatsapp') || null,
        });
        state.user = user;
        renderUser(user);
        fillProfileForm();
        toast('Profil berhasil disimpan.');
      } catch (err) {
        handleFormError(form, err);
      }
    });
  });

  $('#avatarInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const cropped = await openImageCropper(file, { title: 'Atur foto profil', fileName: 'avatar' });
      if (!cropped) return;
      const { user } = await putFile('/me/avatar', cropped);
      state.user = user;
      renderUser(user);
      toast('Foto profil diperbarui.');
    } catch (err) {
      toast(err.message, 5000);
    }
  });

  $('#deleteAvatarBtn')?.addEventListener('click', async () => {
    try {
      await remove('/me/avatar');
      state.user = { ...state.user, avatarUrl: null };
      renderUser(state.user);
      toast('Foto profil dihapus.');
    } catch (err) {
      toast(err.message, 5000);
    }
  });
}
