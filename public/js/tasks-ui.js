import { PRIORITY_LABEL, STATUS_LABEL, deadlineInfo, esc, formatDateTime } from './utils.js';

const NEXT_STATUS_LABEL = { todo: 'Mulai kerjakan', doing: 'Tandai selesai', done: 'Kembalikan ke belum' };

/** HTML satu tugas. Semua data user di-escape. */
export function taskHTML(t, { full = false, focus = false, reasons = null, tz } = {}) {
  const [label, cls] = deadlineInfo(t, new Date(), tz);
  const done = t.status === 'done';
  const meta = reasons?.length
    ? reasons.join(' · ')
    : `${t.course} · Deadline ${formatDateTime(t.dueAt, tz)}`;
  const assigned = Boolean(t.assignment);
  // Tugas dari admin: hanya status yang bisa diubah (edit/hapus disembunyikan; server juga menolak).
  const editButtons = assigned
    ? ''
    : `<button type="button" data-edit="${esc(t.id)}" title="Edit" aria-label="${esc(`Edit tugas ${t.title}`)}">✎</button>
        <button type="button" data-delete="${esc(t.id)}" title="Hapus" aria-label="${esc(`Hapus tugas ${t.title}`)}">×</button>`;
  const actions = full
    ? `<div class="task-actions">
        <button type="button" data-cycle="${esc(t.id)}" title="${esc(NEXT_STATUS_LABEL[t.status])}" aria-label="${esc(`${NEXT_STATUS_LABEL[t.status]}: ${t.title}`)}">↻</button>
        ${editButtons}
      </div>`
    : '';
  const badge = assigned
    ? `<span class="assigned-badge">${esc(`Dari Admin · ${t.assignment.createdByName || 'Admin'}`)}</span>`
    : '';
  return `<article class="task-item${done ? ' is-done' : ''}${focus ? ' is-focus' : ''}" data-task-id="${esc(t.id)}">
    <div class="task-mark" aria-hidden="true">${done ? '✓' : '▤'}</div>
    <div class="task-content"><b>${esc(t.title)}</b>${badge}<small>${reasons?.length ? `${esc(t.course)} · ` : ''}${esc(meta)}</small></div>
    <div class="task-meta"><b class="deadline-pill ${cls}">${esc(label)}</b><small><span class="priority-badge priority-${esc(t.priority)}">${esc(PRIORITY_LABEL[t.priority])}</span> ${esc(STATUS_LABEL[t.status])}</small></div>
    ${actions}
  </article>`;
}

export const emptyHTML = (msg) => `<div class="empty-state">${esc(msg)}</div>`;
export const loadingHTML = (msg = 'Memuat…') =>
  `<div class="empty-state loading-state" role="status">${esc(msg)}</div>`;
export const errorHTML = (msg) =>
  `<div class="empty-state error-state" role="alert">${esc(msg)} <button type="button" class="text-button" data-retry>Coba lagi</button></div>`;
