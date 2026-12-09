import { $ } from '../utils.js';
import { news, state } from '../legacy-store.js';
import { deadline, taskHTML } from '../tasks-ui.js';
import { renderCounts } from './tasks.js';
import { esc } from '../utils.js';

export function renderDashboard() {
  const active = state.tasks.filter((t) => t.status !== 'done');
  $('#statTasks').textContent = active.length;
  $('#taskNavCount').textContent = active.length;
  const sorted = [...active].sort((a, b) => a.date.localeCompare(b.date));
  $('#statDeadline').textContent = sorted[0] ? deadline(sorted[0])[0] : '—';
  $('#dashboardTasks').innerHTML =
    sorted
      .slice(0, 3)
      .map((t) => taskHTML(t))
      .join('') || '<div class="empty-state">Belum ada tugas aktif. Tambahkan tugas pertamamu!</div>';
  $('#dashboardNews').innerHTML = news
    .slice(0, 3)
    .map(
      (n) =>
        `<div class="news-mini"><span class="news-category">${esc(n.category.toUpperCase())}</span><b>${esc(n.title)}</b><small>${esc(n.date)} · ${esc(n.source)}</small></div>`,
    )
    .join('');
  $('#todayDate').textContent = new Date().toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  $('#progressBar').style.width = '67%';
  renderCounts();
}
