import { esc, fmt } from './utils.js';

export function taskDays(t) {
  return Math.ceil((new Date(t.date + 'T23:59:00') - new Date()) / 86400000);
}
export function deadline(t) {
  if (t.status === 'done') return ['Selesai', 'deadline-safe'];
  const d = taskDays(t);
  if (d < 0) return [`Terlambat ${Math.abs(d)} hari`, 'deadline-late'];
  if (d === 0) return ['Hari ini', 'deadline-today'];
  if (d <= 3) return [`${d} hari lagi`, 'deadline-soon'];
  return [`${d} hari lagi`, 'deadline-safe'];
}
export function statusName(s) {
  return { todo: 'Belum dikerjakan', doing: 'Sedang dikerjakan', done: 'Selesai' }[s];
}
export function taskHTML(t, full = false) {
  const [dl, cls] = deadline(t);
  return `<article class="task-item"><div class="task-mark">${t.status === 'done' ? '✓' : '▤'}</div><div class="task-content"><b>${esc(t.title)}</b><small>${esc(t.course)} · Deadline ${fmt(t.date)}</small></div><div class="task-meta"><b class="deadline-pill ${cls}">${dl}</b><small>${statusName(t.status)}</small></div>${full ? `<div class="task-actions"><button data-cycle="${esc(t.id)}" title="Ubah status">↻</button><button data-delete="${esc(t.id)}" title="Hapus">×</button></div>` : ''}</article>`;
}
