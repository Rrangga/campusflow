import { $ } from '../utils.js';
import { closeModal, openModal } from './overlay.js';

/**
 * Dialog konfirmasi (#confirmModal); resolve true bila tombol konfirmasi ditekan.
 * tone 'danger' (default) memakai tombol destruktif di kanan; 'primary' untuk aksi biasa.
 */
export function confirmDialog({ title = 'Yakin?', message = '', confirmLabel = 'Hapus', tone } = {}) {
  const modal = $('#confirmModal');
  $('#confirmTitle').textContent = title;
  $('#confirmMessage').textContent = message;
  const ok = $('#confirmOk');
  ok.textContent = confirmLabel;
  const danger = tone ? tone === 'danger' : /hapus|nonaktif|cabut|buang|keluar/i.test(confirmLabel);
  ok.className = `btn ${danger ? 'danger' : 'primary'}`;
  return new Promise((resolve) => {
    const done = (value) => {
      ok.removeEventListener('click', onOk);
      modal.removeEventListener('modal:close', onClose);
      resolve(value);
    };
    const onOk = () => {
      modal.removeEventListener('modal:close', onClose);
      closeModal(modal);
      done(true);
    };
    const onClose = () => done(false);
    ok.addEventListener('click', onOk);
    modal.addEventListener('modal:close', onClose);
    openModal(modal, { focus: false });
    ok.focus();
  });
}
