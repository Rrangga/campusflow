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
export async function loadInformation() {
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
  return `<article class="news-card"><div class="news-card-top"><span class="soft-tag">${esc(n.category)}</span><span class="sample-badge" title="Data contoh, bukan pengumuman resmi">Contoh</span><small class="muted">${esc(fmtDate(n.date))}</small></div><h2 class="h3">${esc(n.title)}</h2><p>${esc(n.summary)}</p><div class="news-source"><span>Sumber: ${esc(n.source)}</span>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Kunjungi sumber ↗</a>` : ''}</div></article>`;
}

export async function renderInformation() {
  const list = $('#newsList');
  if (!cache) list.innerHTML = loadingHTML('Memuat informasi…');
  try {
    const items = (await loadInformation()).filter((n) => !category || n.category === category);
    list.innerHTML = items.length
      ? items.map(cardHTML).join('')
      : emptyHTML('Belum ada informasi pada kategori ini.');
  } catch (err) {
    list.innerHTML = errorHTML(err.message || 'Gagal memuat informasi.');
  }
}

/** Panel "Pengumuman Terbaru" di Beranda (3 teratas). */
export async function renderDashboardNews() {
  const box = $('#dashboardNews');
  try {
    const items = (await loadInformation()).slice(0, 3);
    box.innerHTML = items.length
      ? items
          .map(
            (n) =>
              `<div class="news-mini"><span class="news-category">${esc(n.category.toUpperCase())}</span> <span class="sample-badge">Contoh</span><b>${esc(n.title)}</b><small>${esc(fmtDate(n.date))} · ${esc(n.source)}</small></div>`,
          )
          .join('')
      : emptyHTML('Belum ada pengumuman.');
  } catch (err) {
    box.innerHTML = errorHTML(err.message || 'Gagal memuat pengumuman.');
  }
}

export function initInformation() {
  $$('[data-news-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      category = b.dataset.newsFilter;
      $$('[data-news-filter]').forEach((x) => {
        x.classList.toggle('selected', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      renderInformation();
    }),
  );
}
