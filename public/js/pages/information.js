import { $, $$, esc } from '../utils.js';
import { news } from '../legacy-store.js';

let newsFilter = 'Semua';

export function renderNews() {
  $('#newsList').innerHTML = news
    .filter((n) => newsFilter === 'Semua' || n.category === newsFilter)
    .map(
      (n) =>
        `<article class="news-card"><div class="news-card-top"><span class="soft-tag">${esc(n.category)}</span><small class="muted">${esc(n.date)}</small></div><h3>${esc(n.title)}</h3><p>${esc(n.desc)}</p><div class="news-source"><span>Sumber: ${esc(n.source)}</span><a href="${esc(n.url)}" target="_blank" rel="noopener">Kunjungi sumber ↗</a></div></article>`,
    )
    .join('');
}

export function initInformation() {
  $$('[data-news-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      newsFilter = b.dataset.newsFilter;
      $$('[data-news-filter]').forEach((x) => x.classList.toggle('selected', x === b));
      renderNews();
    }),
  );
}
