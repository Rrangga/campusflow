/** Form posting (info/penugasan) dan laporan kehadiran dosen. */
import { patch, post } from '../../api.js';
import { fieldValue, showErrors } from '../../forms.js';
import { state } from '../../state.js';
import { icon } from '../../ui/icon.js';
import { errorSlot, field, openSheet, segField } from '../../ui/sheet.js';
import { $$, addDays, dateKey, emit, esc, timeKey, toast, zonedToIso } from '../../utils.js';
import { ATTENDANCE } from './common.js';

const linkRow = (l, i) =>
  `<div class="card stack-sm meeting" data-link><div class="row"><b class="grow small">Tautan ${i + 1}</b><button type="button" class="icon-btn" data-link-remove="${i}" aria-label="Hapus tautan ${i + 1}">${icon('trash-2')}</button></div>${field({ name: `links.${i}.label`, text: 'Nama', value: l.label, max: 40, placeholder: 'Slide pertemuan 5' })}${field({ name: `links.${i}.url`, text: 'Alamat', value: l.url, max: 300, type: 'url', placeholder: 'https://' })}</div>`;

const readLinks = (form) =>
  $$('[data-link]', form).map((_, i) => ({
    label: fieldValue(form, `links.${i}.label`),
    url: fieldValue(form, `links.${i}.url`),
  }));

/** @param {'info'|'assignment'} kind @param {any} p posting yang diubah, atau null */
export function openPostForm(base, kind, p, done) {
  const tz = state.user.timezone;
  const isTask = kind === 'assignment';
  const due = p?.assignment?.dueAt;
  const name = isTask ? 'penugasan' : 'info';
  openSheet({
    title: `${p ? 'Ubah' : 'Buat'} ${name}`,
    submit: p ? 'Simpan' : isTask ? 'Kirim penugasan' : 'Kirim info',
    body: `${isTask && !p ? '<p class="text-2 small">Otomatis masuk ke daftar Tugas semua anggota kelas, lengkap dengan pengingat.</p>' : ''}
${field({ name: 'title', text: 'Judul', value: p?.title, max: 120 })}
${field({ name: 'body', text: isTask ? 'Instruksi' : 'Isi', value: p?.body, max: 4000, rows: 6 })}
${
  isTask
    ? `<div class="form-row">${field({ name: 'dueAt', text: 'Tanggal tenggat', type: 'date', value: due ? dateKey(due, tz) : '' })}${field({ name: 'time', text: 'Pukul', type: 'time', value: due ? timeKey(due, tz) : '23:59' })}</div>${segField(
        {
          name: 'priority',
          text: 'Prioritas',
          value: p?.assignment?.priority ?? 'medium',
          options: [
            ['low', 'Rendah'],
            ['medium', 'Sedang'],
            ['high', 'Tinggi'],
          ],
        },
      )}`
    : ''
}
<div class="stack-sm"><div class="sec-head"><h3>Tautan <span class="opt">(opsional)</span></h3><button type="button" class="btn ghost sm" data-link-add>${icon('plus', 'i-sm')}Tambah</button></div><div class="stack-sm" data-links></div>${errorSlot('links')}</div>
<label class="row"><span class="grow"><b>Sematkan di atas</b></span><input type="checkbox" class="switch" name="pinned"${p?.pinned ? ' checked' : ''}></label>`,
    onReady(form) {
      const box = form.querySelector('[data-links]');
      const drawLinks = (list) => {
        box.innerHTML = list.map(linkRow).join('');
        form.querySelector('[data-link-add]').disabled = list.length >= 5;
      };
      drawLinks(p?.links ?? []);
      form.addEventListener('click', (e) => {
        const rm = e.target.closest('[data-link-remove]');
        if (rm) drawLinks(readLinks(form).filter((_, i) => i !== Number(rm.dataset.linkRemove)));
        else if (e.target.closest('[data-link-add]')) drawLinks([...readLinks(form), {}]);
      });
    },
    async onSubmit(form) {
      const date = fieldValue(form, 'dueAt');
      if (isTask && !date) {
        showErrors(form, { dueAt: 'Tanggal tenggat wajib diisi' });
        return false;
      }
      const body = {
        title: fieldValue(form, 'title'),
        body: fieldValue(form, 'body'),
        links: readLinks(form),
        pinned: form.elements.namedItem('pinned').checked,
        ...(isTask
          ? {
              dueAt: zonedToIso(date, fieldValue(form, 'time') || '23:59', tz),
              priority: form.querySelector('[name=priority]:checked').value,
            }
          : {}),
      };
      if (p) await patch(`${base}/posts/${encodeURIComponent(p.id)}`, body);
      else await post(`${base}/posts`, { kind, ...body });
      if (isTask) emit('tasks:changed');
      toast(p ? 'Posting diperbarui.' : isTask ? 'Penugasan dikirim ke semua anggota.' : 'Info dikirim.');
      done();
    },
  });
}

/** Laporan baru, atau koreksi laporan yang ada (PJ/kosma, langsung terverifikasi). */
export function openAttendanceForm(base, { today, report, canManage, done }) {
  openSheet({
    title: report ? 'Ubah laporan' : 'Lapor kehadiran dosen',
    submit: canManage ? 'Simpan & verifikasi' : 'Kirim laporan',
    body: `<p class="text-2 small">${canManage ? 'Laporan darimu langsung berlabel Diverifikasi PJ dan dikabarkan ke semua anggota.' : 'PJ akan diminta memverifikasi laporanmu.'}</p>
${field({ name: 'meetingDate', text: 'Tanggal', type: 'date', value: report?.meetingDate ?? today, attrs: `min="${addDays(today, -7)}" max="${addDays(today, 7)}"${report ? ' readonly' : ''}` })}
<fieldset class="stack-sm"><legend class="label">Dosen…</legend>${Object.entries(ATTENDANCE)
      .map(
        ([k, [label]]) =>
          `<label class="choice"><input type="radio" name="status" value="${k}"${report?.status === k ? ' checked' : ''}>${esc(label)}</label>`,
      )
      .join('')}${errorSlot('status')}</fieldset>
${field({ name: 'note', text: 'Catatan', value: report?.note, max: 200, opt: true, placeholder: 'Misalnya, mulai 08.30' })}`,
    async onSubmit(form) {
      const status = form.querySelector('[name=status]:checked')?.value;
      if (!status) {
        showErrors(form, { status: 'Pilih status kehadiran' });
        return false;
      }
      await post(`${base}/attendance`, {
        meetingDate: fieldValue(form, 'meetingDate'),
        status,
        note: fieldValue(form, 'note'),
      });
      toast(canManage ? 'Kehadiran disimpan dan diverifikasi.' : 'Laporan terkirim. Menunggu verifikasi PJ.');
      done();
    },
  });
}
