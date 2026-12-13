/**
 * Panel bersama untuk lampiran dokumen tugas dan panduan pengerjaan (dipakai di Detail Tugas & halaman Mata kuliah).
 * Semua teks user/nama berkas di-escape; panduan dirender lewat markdown().
 */
import { get, post, put, remove, uploadFile } from '../api.js';
import { aiModes } from '../state.js';
import { esc, toast } from '../utils.js';
import { confirmDialog } from './confirm.js';
import { icon } from './icon.js';
import { markdown } from './markdown.js';

const enc = encodeURIComponent;

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function attachmentRowHTML(a) {
  const warn =
    a.extractStatus !== 'ok'
      ? `<p class="small doc-warn">${icon('triangle-alert', 'i-sm')}<span>Teks tidak terbaca (mungkin hasil scan). AI tidak bisa membaca dokumen ini.</span></p>`
      : '';
  return `<li class="doc-item"><div class="row"><a class="grow doc-link" href="/api/attachments/${enc(a.id)}" download>${icon('file-down', 'i-sm')}<span class="doc-name">${esc(a.fileName)}</span></a><span class="small text-2">${esc(formatSize(a.sizeBytes))}</span>${a.canDelete ? `<button type="button" class="icon-btn" data-doc-del="${esc(a.id)}" aria-label="${esc(`Hapus ${a.fileName}`)}">${icon('trash-2', 'i-sm')}</button>` : ''}</div>${warn}</li>`;
}

/**
 * Pasang dan muat panel lampiran + panduan ke dalam `container`.
 * @param {HTMLElement} container
 * @param {{ basePath: string, canManage: boolean, isClass: boolean }} opts
 */
export function mountTaskDocs(container, { basePath, canManage, isClass }) {
  let attachments = [];
  let guide = null;
  let loading = true;
  let uploading = false;
  let generating = false;
  let saving = false;
  let editing = false;
  let draftBody = '';
  let draftFromAi = false;
  let errorMsg = '';

  function draw() {
    if (loading) {
      container.innerHTML = '<p class="small text-2">Memuat lampiran dan panduan…</p>';
      return;
    }
    const err = errorMsg ? `<p class="alert error small" role="alert">${esc(errorMsg)}</p>` : '';
    const listHTML = attachments.length
      ? `<ul class="doc-list">${attachments.map(attachmentRowHTML).join('')}</ul>`
      : `<p class="small text-2">${canManage ? 'Belum ada dokumen terlampir. Lampirkan soal atau instruksi (PDF, DOCX, .txt) agar AI paham tugasnya.' : 'Belum ada dokumen terlampir.'}</p>`;
    const uploadBtn = canManage
      ? `<label class="btn secondary sm doc-pick${uploading ? ' is-busy' : ''}">${icon('plus', 'i-sm')}<span>${uploading ? 'Mengunggah…' : 'Lampirkan dokumen'}</span><input type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" data-doc-input ${uploading ? 'disabled' : ''}></label>`
      : '';

    const hasAi = aiModes().length > 0;
    let guideBodyHTML = '';
    if (editing) {
      guideBodyHTML = `<div class="stack-sm">
        ${draftFromAi ? '<p class="small text-2">Draf disusun AI. Periksa dan sesuaikan sebelum disimpan.</p>' : ''}
        <textarea class="doc-guide-input" rows="10" maxlength="10000" data-guide-text placeholder="Tulis kerangka, sumber, persiapan, dan langkah pengerjaan…">${esc(draftBody)}</textarea>
        <div class="row wrap">
          ${isClass ? `<button type="button" class="btn secondary sm" data-guide-save="draft" ${saving ? 'disabled' : ''}>Simpan draf</button><button type="button" class="btn primary sm" data-guide-save="published" ${saving ? 'disabled' : ''}>${saving ? 'Menyimpan…' : 'Terbitkan ke anggota'}</button>` : `<button type="button" class="btn primary sm" data-guide-save="published" ${saving ? 'disabled' : ''}>${saving ? 'Menyimpan…' : 'Simpan panduan'}</button>`}
          <button type="button" class="btn ghost sm" data-guide-cancel ${saving ? 'disabled' : ''}>Batal</button>
          ${guide ? `<button type="button" class="btn ghost sm" data-guide-del ${saving ? 'disabled' : ''}>Hapus</button>` : ''}
        </div>
      </div>`;
    } else if (guide) {
      const badge =
        isClass && guide.status === 'draft'
          ? '<span class="pill t-today">Draf · belum terlihat anggota</span>'
          : guide.aiGenerated
            ? '<span class="pill t-info">Dibuat AI · periksa kembali</span>'
            : '<span class="pill t-safe">Panduan pengerjaan</span>';
      guideBodyHTML = `<div class="stack-sm"><div class="row wrap">${badge}</div><div class="md doc-guide-body">${markdown(guide.body)}</div></div>`;
    } else {
      guideBodyHTML = `<p class="small text-2">${canManage ? 'Belum ada panduan pengerjaan. Kamu bisa membuatnya dengan AI dari dokumen/catatan, lalu meninjaunya.' : 'Belum ada panduan pengerjaan.'}</p>`;
    }

    const guideTools =
      canManage && !editing
        ? `<div class="row wrap">
            ${hasAi ? `<button type="button" class="btn secondary sm" data-guide-gen ${generating ? 'disabled' : ''}>${icon('star4', 'i-sm')}${generating ? 'Menyusun panduan…' : guide ? 'Susun ulang dengan AI' : 'Buat panduan AI'}</button>` : ''}
            <button type="button" class="btn ghost sm" data-guide-edit ${generating ? 'disabled' : ''}>${icon('pencil', 'i-sm')}${guide ? 'Ubah panduan' : 'Tulis manual'}</button>
          </div>`
        : '';

    container.innerHTML = `<div class="stack doc-panel">
      ${err}
      <section class="stack-sm">
        <div class="row wrap"><h4 class="label grow">Lampiran dokumen</h4>${uploadBtn}</div>
        ${listHTML}
      </section>
      <section class="stack-sm">
        <div class="row wrap"><h4 class="label grow">Panduan pengerjaan</h4></div>
        ${guideBodyHTML}
        ${guideTools}
      </section>
    </div>`;
  }

  async function load() {
    loading = true;
    errorMsg = '';
    draw();
    try {
      const [attRes, guideRes] = await Promise.all([
        get(`${basePath}/attachments`),
        get(`${basePath}/guide`),
      ]);
      attachments = attRes.attachments ?? [];
      guide = guideRes.guide ?? null;
    } catch (err) {
      errorMsg = err.message;
    } finally {
      loading = false;
      draw();
    }
  }

  container.addEventListener('change', async (e) => {
    const input = e.target.closest('[data-doc-input]');
    if (!input || !input.files?.[0]) return;
    const file = input.files[0];
    input.value = '';
    uploading = true;
    errorMsg = '';
    draw();
    try {
      const { attachment } = await uploadFile(`${basePath}/attachments`, file);
      attachments = [...attachments, attachment];
      toast(
        attachment.extractStatus === 'ok'
          ? 'Dokumen dilampirkan dan teks berhasil dibaca.'
          : 'Dokumen dilampirkan, tetapi teksnya tidak terbaca oleh AI.',
      );
    } catch (err) {
      errorMsg = err.message;
      toast(err.message, 5000);
    } finally {
      uploading = false;
      draw();
    }
  });

  container.addEventListener('input', (e) => {
    if (e.target.matches('[data-guide-text]')) {
      draftBody = e.target.value;
      draftFromAi = false;
    }
  });

  container.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-doc-del]');
    if (del) {
      const id = del.dataset.docDel;
      const item = attachments.find((a) => a.id === id);
      const ok = await confirmDialog({
        title: 'Hapus lampiran ini?',
        message: `"${item?.fileName ?? 'Dokumen'}" akan dihapus.`,
        confirmLabel: 'Hapus',
      });
      if (!ok) return;
      try {
        await remove(`/attachments/${enc(id)}`);
        attachments = attachments.filter((a) => a.id !== id);
        toast('Lampiran dihapus.');
        draw();
      } catch (err) {
        toast(err.message, 5000);
      }
      return;
    }
    if (e.target.closest('[data-guide-gen]')) {
      generating = true;
      errorMsg = '';
      draw();
      try {
        const res = await post(`${basePath}/guide/generate`, {});
        draftBody = res.body;
        draftFromAi = true;
        editing = true;
        toast('Draf panduan selesai disusun. Periksa sebelum menyimpan.');
      } catch (err) {
        errorMsg = err.message;
        toast(err.message, 5000);
      } finally {
        generating = false;
        draw();
      }
      return;
    }
    if (e.target.closest('[data-guide-edit]')) {
      draftBody = guide?.body ?? '';
      draftFromAi = Boolean(guide?.aiGenerated);
      editing = true;
      errorMsg = '';
      draw();
      container.querySelector('[data-guide-text]')?.focus();
      return;
    }
    if (e.target.closest('[data-guide-cancel]')) {
      editing = false;
      errorMsg = '';
      draw();
      return;
    }
    const save = e.target.closest('[data-guide-save]');
    if (save) {
      const status = save.dataset.guideSave;
      saving = true;
      errorMsg = '';
      draw();
      try {
        const res = await put(`${basePath}/guide`, { body: draftBody, status, fromAi: draftFromAi });
        guide = res.guide;
        editing = false;
        toast(status === 'published' && isClass ? 'Panduan diterbitkan ke anggota.' : 'Panduan disimpan.');
      } catch (err) {
        errorMsg = err.message;
        toast(err.message, 5000);
      } finally {
        saving = false;
        draw();
      }
      return;
    }
    if (e.target.closest('[data-guide-del]')) {
      const ok = await confirmDialog({
        title: 'Hapus panduan ini?',
        message: 'Panduan pengerjaan akan dihapus.',
        confirmLabel: 'Hapus',
      });
      if (!ok) return;
      try {
        await remove(`${basePath}/guide`);
        guide = null;
        editing = false;
        toast('Panduan dihapus.');
        draw();
      } catch (err) {
        toast(err.message, 5000);
      }
    }
  });

  load();
}
