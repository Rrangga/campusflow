/**
 * Modal crop foto 1:1 dengan panduan lingkaran memakai Canvas HTML5 (tanpa dependency luar).
 * Mendukung geser (pan/drag mouse & sentuh), zoom 1x–3x, rotasi 90°, dan output persegi 512x512 WebP/JPEG.
 */
import { $, esc } from '../utils.js';
import { closeModal, openModal } from './overlay.js';

const VIEW_SIZE = 280;
const OUT_SIZE = 512;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    // Pakai FileReader (data: URL) agar kompatibel dengan CSP ketat `img-src 'self' data:` (tanpa blob:).
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gambar tidak bisa dibaca.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(new Error('Gambar tidak bisa dibaca. Pilih file JPEG, PNG, atau WebP yang valid.'));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function canvasToFile(canvas, baseName) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (webp) => {
        if (webp && webp.type === 'image/webp') {
          return resolve(new File([webp], `${baseName}.webp`, { type: 'image/webp' }));
        }
        canvas.toBlob(
          (jpg) => {
            if (!jpg) return reject(new Error('Gagal memproses gambar.'));
            resolve(new File([jpg], `${baseName}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.88,
        );
      },
      'image/webp',
      0.85,
    );
  });
}

/**
 * Buka dialog crop 1:1 untuk `file` dan kembalikan `File` persegi 512x512, atau `null` bila dibatalkan.
 * @param {File} file
 * @param {{ title?: string, fileName?: string }} [opts]
 * @returns {Promise<File | null>}
 */
export async function openImageCropper(file, { title = 'Atur & potong foto', fileName = 'foto' } = {}) {
  const img = await loadImage(file);
  const sheet = $('#sheet');
  $('#sheetTitle').textContent = title;

  const box = document.createElement('div');
  box.className = 'stack crop-wrap';
  box.innerHTML = `<p class="small text-2">Geser gambar untuk mengatur posisi, lalu atur zoom atau rotasi.</p>
<div class="crop-stage"><canvas id="cropCanvas" width="${VIEW_SIZE}" height="${VIEW_SIZE}" aria-label="Pratinjau potongan gambar 1:1"></canvas><span class="crop-ring" aria-hidden="true"></span></div>
<div class="crop-ctrl"><label class="small text-2" for="cropZoom">Zoom</label><input id="cropZoom" type="range" min="1" max="3" step="0.02" value="1" class="grow"><button type="button" class="btn secondary sm" id="cropRotate">Putar 90°</button></div>
<div class="modal-foot"><button type="button" class="btn secondary" id="cropCancel">Batal</button><button type="button" class="btn primary" id="cropSave">Simpan & Unggah</button></div>`;
  $('#sheetBody').replaceChildren(box);

  const canvas = box.querySelector('#cropCanvas');
  const ctx = canvas.getContext('2d');
  const zoomInput = box.querySelector('#cropZoom');
  const rotBtn = box.querySelector('#cropRotate');
  const cancelBtn = box.querySelector('#cropCancel');
  const saveBtn = box.querySelector('#cropSave');

  let zoom = 1;
  let rot = 0; // 0, 90, 180, 270
  let ox = 0; // offset X dalam piksel viewport
  let oy = 0; // offset Y dalam piksel viewport
  let drag = null;

  /** Dimensi efektif gambar setelah rotasi 90/270. */
  const rotatedDims = () =>
    rot % 180 === 0 ? [img.naturalWidth, img.naturalHeight] : [img.naturalHeight, img.naturalWidth];

  /** Skala dasar agar sisi terpendek menutupi penuh kotak crop (cover). */
  const baseScale = (size) => {
    const [w, h] = rotatedDims();
    return Math.max(size / w, size / h);
  };

  /** Batasi pan agar tidak pernah menyisakan ruang kosong di tepi kotak crop. */
  function clamp() {
    const [w, h] = rotatedDims();
    const s = baseScale(VIEW_SIZE) * zoom;
    const maxX = Math.max(0, (w * s - VIEW_SIZE) / 2);
    const maxY = Math.max(0, (h * s - VIEW_SIZE) / 2);
    ox = Math.max(-maxX, Math.min(maxX, ox));
    oy = Math.max(-maxY, Math.min(maxY, oy));
  }

  function renderTo(targetCtx, size, withMask) {
    clamp();
    const ratio = size / VIEW_SIZE;
    const s = baseScale(size) * zoom;
    targetCtx.clearRect(0, 0, size, size);
    targetCtx.save();
    targetCtx.translate(size / 2 + ox * ratio, size / 2 + oy * ratio);
    targetCtx.rotate((rot * Math.PI) / 180);
    targetCtx.drawImage(
      img,
      (-img.naturalWidth * s) / 2,
      (-img.naturalHeight * s) / 2,
      img.naturalWidth * s,
      img.naturalHeight * s,
    );
    targetCtx.restore();
    if (withMask) {
      targetCtx.save();
      targetCtx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      targetCtx.beginPath();
      targetCtx.rect(0, 0, size, size);
      targetCtx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2, true);
      targetCtx.fill('evenodd');
      targetCtx.restore();
    }
  }

  const draw = () => renderTo(ctx, VIEW_SIZE, true);

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox, oy };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    ox = drag.ox + (e.clientX - drag.x);
    oy = drag.oy + (e.clientY - drag.y);
    draw();
  });
  const endDrag = (e) => {
    if (drag && e.pointerId === drag.id) drag = null;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom = Math.max(1, Math.min(3, zoom - Math.sign(e.deltaY) * 0.1));
      zoomInput.value = String(zoom);
      draw();
    },
    { passive: false },
  );

  zoomInput.addEventListener('input', () => {
    zoom = Number(zoomInput.value);
    draw();
  });
  rotBtn.addEventListener('click', () => {
    rot = (rot + 90) % 360;
    ox = 0;
    oy = 0;
    draw();
  });

  draw();
  openModal(sheet);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      sheet.removeEventListener('modal:close', onClose);
      closeModal(sheet);
      resolve(val);
    };
    const onClose = () => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    };
    sheet.addEventListener('modal:close', onClose);
    cancelBtn.addEventListener('click', () => finish(null));
    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Memproses…';
      try {
        const out = document.createElement('canvas');
        out.width = OUT_SIZE;
        out.height = OUT_SIZE;
        renderTo(out.getContext('2d'), OUT_SIZE, false);
        finish(await canvasToFile(out, fileName));
      } catch (err) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Simpan & Unggah';
        const p = document.createElement('p');
        p.className = 'alert error small';
        p.innerHTML = esc(err.message);
        box.prepend(p);
      }
    });
  });
}
