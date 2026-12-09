import { get } from '../api.js';
import { news } from '../legacy-store.js';
import { state } from '../state.js';
import { emptyHTML, errorHTML, taskHTML } from '../tasks-ui.js';
import { $, deadlineInfo, esc, formatLongDate } from '../utils.js';
import { refreshTaskCounts } from './tasks.js';

const tz = () => state.user?.timezone || 'Asia/Jakarta';

export async function renderDashboard() {
  $('#todayDate').textContent = formatLongDate(new Date(), tz());
  const s = await refreshTaskCounts();
  if (s) {
    $('#statTasks').textContent = String(s.todo + s.doing);
    $('#statDeadline').textContent = s.nextDeadline ? deadlineInfo(s.nextDeadline, new Date(), tz())[0] : '—';
  }
  try {
    const { tasks } = await get('/tasks?status=active');
    $('#dashboardTasks').innerHTML =
      tasks
        .slice(0, 3)
        .map((t) => taskHTML(t, { tz: tz() }))
        .join('') || emptyHTML('Belum ada tugas aktif. Tambahkan tugas pertamamu!');
  } catch (err) {
    $('#dashboardTasks').innerHTML = errorHTML(err.message);
  }
  $('#dashboardNews').innerHTML = news
    .slice(0, 3)
    .map(
      (n) =>
        `<div class="news-mini"><span class="news-category">${esc(n.category.toUpperCase())}</span><b>${esc(n.title)}</b><small>${esc(n.date)} · ${esc(n.source)}</small></div>`,
    )
    .join('');
}
