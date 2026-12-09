import { post, remove } from '../api.js';
import { clearErrors, handleFormError, showErrors, withBusy } from '../forms.js';
import { closeModal, openModal } from '../modal.js';
import { $, toast } from '../utils.js';

let onAccountDeleted = () => {};

export function initSettings({ accountDeleted }) {
  onAccountDeleted = accountDeleted;

  const pwForm = $('#passwordForm');
  pwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(pwForm);
    const currentPassword = pwForm.elements.namedItem('currentPassword').value;
    const newPassword = pwForm.elements.namedItem('newPassword').value;
    const fields = {};
    if (!currentPassword) fields.currentPassword = 'Password saat ini wajib diisi';
    if (newPassword.length < 8) fields.newPassword = 'Password minimal 8 karakter';
    if (Object.keys(fields).length) return showErrors(pwForm, fields);
    await withBusy(pwForm.querySelector('button[type=submit]'), async () => {
      try {
        await post('/me/password', { currentPassword, newPassword });
        pwForm.reset();
        toast('Password berhasil diganti. Perangkat lain telah keluar.');
      } catch (err) {
        handleFormError(pwForm, err);
      }
    });
  });

  const modal = $('#deleteModal');
  const delForm = $('#deleteForm');
  $('#deleteAccountBtn').addEventListener('click', () => {
    delForm.reset();
    clearErrors(delForm);
    openModal(modal);
  });
  delForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(delForm);
    const password = delForm.elements.namedItem('password').value;
    if (!password) return showErrors(delForm, { password: 'Password wajib diisi' });
    await withBusy(delForm.querySelector('button[type=submit]'), async () => {
      try {
        await remove('/me', { password });
        closeModal(modal);
        onAccountDeleted();
        toast('Akun dan seluruh datamu telah dihapus.');
      } catch (err) {
        handleFormError(delForm, err);
      }
    });
  });
}

/** Dipanggil setiap halaman Pengaturan dibuka. */
export function renderSettings() {
  clearErrors($('#passwordForm'));
}
