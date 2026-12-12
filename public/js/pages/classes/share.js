/** Kartu Bagikan (kosma): tautan, kode, teks ajakan, dan status pendaftaran. */
import { patch, post } from '../../api.js';
import { confirmDialog } from '../../ui/confirm.js';
import { icon } from '../../ui/icon.js';
import { $, esc, toast } from '../../utils.js';
import { copyText } from './common.js';

export const shareHTML = (
  c,
) => `<section class="card stack" id="shareCard" aria-labelledby="shareTitle"><div><h2 id="shareTitle">Bagikan kelas</h2><p class="small text-2">${c.joinMode === 'open' ? 'Siapa pun yang punya tautan ini bisa langsung masuk.' : 'Permintaan gabung menunggu persetujuanmu.'}</p></div>
<div class="field"><label for="shareLink">Tautan ajakan</label><div class="row"><input id="shareLink" class="grow" readonly value="${esc(c.shareLink)}"><button type="button" class="btn secondary" data-copy="shareLink">${icon('copy', 'i-sm')}Salin</button></div></div>
<div class="row"><span class="grow"><small class="text-2">Kode kelas</small><b class="join-code">${esc(c.joinCode)}</b></span><button type="button" class="btn ghost sm" data-new-code>Buat kode baru</button></div>
<div class="field"><label for="shareText">Teks ajakan</label><textarea id="shareText" rows="8">${esc(c.shareText)}</textarea><small class="hint">Bisa diedit dulu sebelum disalin, misalnya untuk deskripsi grup.</small></div>
<div class="row wrap"><button type="button" class="btn primary" data-copy="shareText">${icon('copy', 'i-sm')}Salin teks</button>${navigator.share ? `<button type="button" class="btn secondary" data-share>${icon('share', 'i-sm')}Bagikan</button>` : ''}<a class="btn secondary" data-wa href="https://wa.me/" target="_blank" rel="noopener noreferrer">${icon('chat', 'i-sm')}Kirim ke WhatsApp</a></div>
<label class="row"><span class="grow"><b>Pendaftaran dibuka</b><br><small class="text-2">Matikan bila semua teman sekelas sudah masuk.</small></span><input type="checkbox" class="switch" data-join-open${c.joinOpen ? ' checked' : ''}></label></section>`;

export function bindShare(root, cls, reload) {
  const card = $('#shareCard', root);
  const text = () => $('#shareText', card).value;
  card.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      const input = $(`#${copy.dataset.copy}`, card);
      if (await copyText(input.value)) return toast('Disalin.');
      input.select();
      return toast('Salin manual: teks sudah dipilih.');
    }
    const wa = e.target.closest('[data-wa]');
    if (wa) wa.href = `https://wa.me/?text=${encodeURIComponent(text())}`;
    else if (e.target.closest('[data-share]')) navigator.share({ text: text() }).catch(() => {});
    else if (e.target.closest('[data-new-code]')) {
      const ok = await confirmDialog({
        title: 'Buat kode baru?',
        message: 'Kode dan tautan lama langsung tidak berlaku. Anggota yang sudah masuk tidak terpengaruh.',
        confirmLabel: 'Buat kode baru',
        tone: 'primary',
      });
      if (!ok) return;
      try {
        await post(`/classes/${encodeURIComponent(cls.id)}/code/regenerate`);
        toast('Kode baru dibuat.');
        reload();
      } catch (err) {
        toast(err.message);
      }
    }
  });
  $('[data-join-open]', card).addEventListener('change', async ({ target }) => {
    try {
      await patch(`/classes/${encodeURIComponent(cls.id)}`, { joinOpen: target.checked });
      toast(target.checked ? 'Pendaftaran dibuka.' : 'Pendaftaran ditutup.');
    } catch (err) {
      target.checked = !target.checked;
      toast(err.message);
    }
  });
}
