import { get } from '../api.js';
import { emptyHTML, errorHTML, loadingHTML } from '../ui/feedback.js';
import { $, $$, esc } from '../utils.js';

let category = '';
let cache = null;

const fmtDate = (d) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** Semua item informasi (data contoh dari server), di-cache per sesi halaman. */
async function loadInformation() {
  if (!cache) cache = get('/information').then((r) => r.items);
  try {
    return await cache;
  } catch (err) {
    cache = null;
    throw err;
  }
}

/** Hanya izinkan tautan https (data dari server, tetap dipagari). */
const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);

function cardHTML(n) {
  const url = safeUrl(n.url);
  return `<article class="card stack-sm"><div class="row small"><span class="pill t-info">${esc(n.category)}</span><span class="pill t-done" title="Data contoh, bukan pengumuman resmi">Contoh</span><span class="text-2">${esc(fmtDate(n.date))}</span></div><h3>${esc(n.title)}</h3><p class="text-2">${esc(n.summary)}</p><p class="small text-2">Sumber: ${esc(n.source)}${url ? ` · <a class="link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Kunjungi sumber</a>` : ''}</p></article>`;
}

export async function renderInformation() {
  const list = $('#newsList');
  if (!cache) list.innerHTML = loadingHTML('Memuat informasi…');
  try {
    const items = (await loadInformation()).filter((n) => !category || n.category === category);
    list.innerHTML = items.length
      ? items.map(cardHTML).join('')
      : emptyHTML('Belum ada informasi', 'Coba kategori lain.');
  } catch (err) {
    list.innerHTML = errorHTML(err.message || 'Gagal memuat informasi.');
  }
}

export function initInformation() {
  $$('[data-news-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      category = b.dataset.newsFilter;
      $$('[data-news-filter]').forEach((x) => {
        x.setAttribute('aria-pressed', String(x === b));
      });
      renderInformation();
    }),
  );
}
