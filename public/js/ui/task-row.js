/** Baris tugas (REDESIGN §4.6) dan pill deadline (§4.5). Semua data user di-escape. */
import { PRIORITY_LABEL, clock, deadlineInfo, esc, shortDate } from '../utils.js';
import { icon } from './icon.js';

export const NEXT_STATUS_LABEL = {
  todo: 'Mulai kerjakan',
  doing: 'Tandai selesai',
  done: 'Kembalikan ke belum',
};

export function pill(task, tz) {
  const [label, tone] = deadlineInfo(task, new Date(), tz);
  return `<span class="pill ${tone}">${esc(label)}</span>`;
}

/** "Jaringan Komputer · Kam, 10 Des · 23.59" */
export const taskMeta = (t, tz) => `${t.course} · ${shortDate(t.dueAt, tz)} · ${clock(t.dueAt, tz)}`;

/**
 * @param {any} t tugas dari API
 * @param {{ tz?: string, focus?: boolean, why?: string }} [opts] why = alasan (Fokus hari ini)
 */
export function taskRow(t, { tz, focus = false, why = '' } = {}) {
  const done = t.status === 'done';
  const assigned = Boolean(t.assignment);
  const cls = `task${done ? ' is-done' : ''}${t.status === 'doing' ? ' is-doing' : ''}${focus ? ' is-focus' : ''}`;
  const from = assigned
    ? `<span class="task-from">${esc(`Dari kelas · ${t.assignment.courseName}`)}</span>`
    : '';
  const menuLabel = assigned ? `Tugas dari kelas, ubah status: ${t.title}` : `Aksi tugas: ${t.title}`;
  return `<article class="${cls}" data-task-id="${esc(t.id)}">
<button type="button" class="task-status" data-cycle="${esc(t.id)}" aria-label="${esc(`${NEXT_STATUS_LABEL[t.status]}: ${t.title}`)}">${icon(done ? 'circle-check' : 'circle')}</button>
<button type="button" class="task-body" data-open="${esc(t.id)}"><span class="task-title">${esc(t.title)}</span><span class="task-meta">${esc(taskMeta(t, tz))}</span>${why ? `<span class="task-why">${esc(why)}</span>` : ''}${from}</button>
<div class="task-side">${pill(t, tz)}<span class="prio"><span class="dot prio-${esc(t.priority)}"></span><span class="sr-only">Prioritas </span>${esc(PRIORITY_LABEL[t.priority] ?? '')}</span><button type="button" class="icon-btn" data-task-menu="${esc(t.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(menuLabel)}">${icon(assigned ? 'lock' : 'ellipsis')}</button></div>
</article>`;
}
