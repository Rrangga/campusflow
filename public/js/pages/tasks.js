import { get, patch, post, remove } from '../api.js';
import { confirmDialog } from '../ui/confirm.js';
import { clearErrors, fieldValue, handleFormError, showErrors, withBusy } from '../forms.js';
import { closeModal, openModal } from '../ui/overlay.js';
import { state } from '../state.js';
import { emptyHTML, errorHTML, loadingHTML } from '../ui/feedback.js';
import { taskRow } from '../ui/task-row.js';
import { $, $$, addDays, dateKey, debounce, emit, esc, timeKey, toast, zonedToIso } from '../utils.js';

let filter = 'all';
let tasksCache = [];
let focusId = null;
let requestSeq = 0;

const tz = () => state.user?.timezone || 'Asia/Jakarta';

const EMPTY_MESSAGES = {
  all: 'Belum ada tugas. Klik "＋ Tambah Tugas" untuk mencatat tugas pertamamu.',
  todo: 'Tidak ada tugas yang belum dikerjakan.',
  doing: 'Tidak ada tugas yang sedang dikerjakan.',
  done: 'Belum ada tugas yang selesai.',
  overdue: 'Tidak ada tugas terlambat. Mantap!',
};

/** Ringkasan angka (kartu & badge navigasi). */
export async function refreshTaskCounts() {
  try {
    const s = await get('/tasks/summary');
    state.summary = s;
    $('#allTaskCount').textContent = s.total;
    $('#todoCount').textContent = s.todo;
    $('#doingCount').textContent = s.doing;
    $('#doneCount').textContent = s.done;
    $('#overdueCount').textContent = s.overdue ? String(s.overdue) : '';
    $('#taskNavCount').textContent = String(s.todo + s.doing);
    return s;
  } catch {
    return null;
  }
}

export async function renderTasks(params) {
  if (params instanceof URLSearchParams && params.get('focus')) focusId = params.get('focus');
  const list = $('#allTasks');
  const seq = ++requestSeq;
  if (!tasksCache.length) list.innerHTML = loadingHTML('Memuat tugas…');
  const qs = new URLSearchParams();
  if (filter !== 'all') qs.set('status', filter);
  const q = $('#taskSearch').value.trim();
  if (q) qs.set('q', q);
  try {
    const { tasks } = await get(`/tasks${qs.size ? `?${qs}` : ''}`);
    if (seq !== requestSeq) return;
    tasksCache = tasks;
    const item = (t) => taskRow(t, { full: true, focus: t.id === focusId, tz: tz() });
    if (!tasks.length) {
      list.innerHTML = emptyHTML(q ? `Tidak ada tugas yang cocok dengan "${q}".` : EMPTY_MESSAGES[filter]);
    } else if (filter === 'all') {
      // F04: tugas aktif terpisah dari tugas selesai
      const active = tasks.filter((t) => t.status !== 'done');
      const done = tasks.filter((t) => t.status === 'done');
      list.innerHTML =
        (active.length ? active.map(item).join('') : emptyHTML('Semua tugas sudah selesai. 🎉')) +
        (done.length
          ? `<h3 class="list-divider">Selesai <span>(${done.length})</span></h3>${done.map(item).join('')}`
          : '');
    } else {
      list.innerHTML = tasks.map(item).join('');
    }
    if (focusId) {
      const el = list.querySelector(`[data-task-id="${CSS.escape(focusId)}"]`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      focusId = null;
    }
  } catch (err) {
    if (seq !== requestSeq) return;
    list.innerHTML = errorHTML(err.message || 'Gagal memuat tugas.');
  }
  refreshTaskCounts();
}

function fillCourseSuggestions() {
  const courses = new Set([...(state.courses || []), ...tasksCache.map((t) => t.course)]);
  $('#courseSuggestions').innerHTML = [...courses]
    .sort()
    .map((c) => `<option value="${esc(c)}"></option>`)
    .join('');
}

export function openTaskModal(task = null) {
  const form = $('#taskForm');
  form.reset();
  clearErrors(form);
  fillCourseSuggestions();
  $('#taskModalTitle').textContent = task ? 'Edit Tugas' : 'Tambah Tugas';
  form.querySelector('[data-label]').textContent = task ? 'Simpan Perubahan' : 'Simpan Tugas';
  form.elements.namedItem('id').value = task?.id ?? '';
  if (task) {
    form.elements.namedItem('title').value = task.title;
    form.elements.namedItem('course').value = task.course;
    form.elements.namedItem('description').value = task.description ?? '';
    form.elements.namedItem('date').value = dateKey(task.dueAt, tz());
    form.elements.namedItem('time').value = timeKey(task.dueAt, tz());
    form.elements.namedItem('priority').value = task.priority;
    form.elements.namedItem('status').value = task.status;
  } else {
    form.elements.namedItem('date').value = addDays(dateKey(new Date(), tz()), 3);
    form.elements.namedItem('time').value = '23:59';
  }
  openModal($('#taskModal'));
}

function validateTaskForm(form) {
  const fields = {};
  if (!fieldValue(form, 'title')) fields.title = 'Nama tugas wajib diisi';
  if (!fieldValue(form, 'course')) fields.course = 'Mata kuliah wajib diisi';
  if (!fieldValue(form, 'date')) fields.dueAt = 'Tanggal deadline wajib diisi';
  return fields;
}

async function afterChange() {
  emit('tasks:changed');
  await renderTasks();
}

async function onSubmit(e) {
  e.preventDefault();
  const form = e.currentTarget;
  clearErrors(form);
  const fields = validateTaskForm(form);
  if (Object.keys(fields).length) return showErrors(form, fields);
  const id = fieldValue(form, 'id');
  const body = {
    title: fieldValue(form, 'title'),
    course: fieldValue(form, 'course'),
    description: fieldValue(form, 'description') || null,
    dueAt: zonedToIso(fieldValue(form, 'date'), fieldValue(form, 'time') || '23:59', tz()),
    priority: fieldValue(form, 'priority'),
    status: fieldValue(form, 'status'),
  };
  await withBusy(form.querySelector('button[type=submit]'), async () => {
    try {
      if (id) await patch(`/tasks/${encodeURIComponent(id)}`, body);
      else await post('/tasks', body);
      closeModal($('#taskModal'));
      toast(id ? 'Tugas berhasil diperbarui.' : 'Tugas berhasil ditambahkan!');
      await afterChange();
    } catch (err) {
      handleFormError(form, err);
    }
  });
}

/** Aksi pada daftar tugas (dipakai juga oleh Beranda). */
export async function handleTaskAction(e) {
  const cycle = e.target.closest('[data-cycle]');
  const edit = e.target.closest('[data-edit]');
  const del = e.target.closest('[data-delete]');
  const retry = e.target.closest('[data-retry]');
  if (retry) return renderTasks();
  if (cycle) {
    cycle.disabled = true;
    try {
      const { task } = await post(`/tasks/${encodeURIComponent(cycle.dataset.cycle)}/cycle-status`);
      toast(task.status === 'done' ? 'Tugas ditandai selesai ✓' : 'Status tugas diperbarui.');
      await afterChange();
    } catch (err) {
      toast(err.message);
      cycle.disabled = false;
    }
  } else if (edit) {
    const cached = tasksCache.find((t) => t.id === edit.dataset.edit);
    if (cached?.assignment) return toast('Tugas dari admin tidak bisa diubah atau dihapus.');
    try {
      openTaskModal(cached ?? (await get(`/tasks/${encodeURIComponent(edit.dataset.edit)}`)).task);
    } catch (err) {
      toast(err.message);
    }
  } else if (del) {
    const t = tasksCache.find((x) => x.id === del.dataset.delete);
    const ok = await confirmDialog({
      title: 'Hapus tugas?',
      message: t ? `"${t.title}" akan dihapus permanen.` : 'Tugas akan dihapus permanen.',
      confirmLabel: 'Hapus tugas',
    });
    if (!ok) return;
    try {
      await remove(`/tasks/${encodeURIComponent(del.dataset.delete)}`);
      toast('Tugas dihapus.');
      await afterChange();
    } catch (err) {
      toast(err.message);
    }
  }
}

export function initTasks() {
  $('#addTaskBtn').addEventListener('click', () => openTaskModal());
  $('#taskForm').addEventListener('submit', onSubmit);
  $$('.filter-tab[data-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      filter = b.dataset.filter;
      $$('.filter-tab[data-filter]').forEach((x) => {
        x.classList.toggle('selected', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      renderTasks();
    }),
  );
  $('#taskSearch').addEventListener(
    'input',
    debounce(() => renderTasks(), 250),
  );
  $('#allTasks').addEventListener('click', handleTaskAction);
}
