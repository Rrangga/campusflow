import { closeModal, openModal } from './modal.js';
import { $ } from './utils.js';

/** Dialog konfirmasi; resolve true jika user menekan tombol konfirmasi. */
export function confirmDialog({ title = 'Yakin?', message = '', confirmLabel = 'Hapus' } = {}) {
  const modal = $('#confirmModal');
  $('#confirmTitle').textContent = title;
  $('#confirmMessage').textContent = message;
  const ok = $('#confirmOk');
  ok.textContent = confirmLabel;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      ok.removeEventListener('click', onOk);
      resolve(value);
    };
    const onOk = () => {
      finish(true);
      closeModal(modal);
    };
    const observer = new MutationObserver(() => {
      if (modal.classList.contains('hidden')) finish(false);
    });
    observer.observe(modal, { attributes: true, attributeFilter: ['class'] });
    ok.addEventListener('click', onOk);
    openModal(modal);
    ok.focus();
  });
}
