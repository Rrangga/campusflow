import { get, patch, post, remove } from '../api.js';
import { clearErrors, fieldValue, handleFormError, showErrors, withBusy } from '../forms.js';
import { aiModes, state } from '../state.js';
import { confirmDialog } from '../ui/confirm.js';
import { actionBtn, emptyHTML, errorHTML, loadingHTML } from '../ui/feedback.js';
import { icon } from '../ui/icon.js';
import { openMenu } from '../ui/menu.js';
import { closeModal, openModal } from '../ui/overlay.js';
import { mountTaskDocs } from '../ui/task-docs.js';
import { NEXT_STATUS_LABEL, pill, taskMeta, taskRow } from '../ui/task-row.js';
import {
  $,
  $$,
  PRIORITY_LABEL,
  STATUS_LABEL,
  addDays,
  courseUrl,
  dateKey,
  debounce,
  emit,
  esc,
  timeKey,
  toast,
  zonedToIso,
} from '../utils.js';

let filter = 'active';
let sort = 'due';
let tasksCache = [];
let requestSeq = 0;
/** Semua tugas yang pernah dirender (Beranda + Tugas), untuk menu & detail tanpa fetch ulang. */
const known = new Map();

const tz = () => state.user?.timezone || 'Asia/Jakarta';
const PRIO_RANK = { high: 0, medium: 1, low: 2 };
const STEPS = ['todo', 'doing', 'done'];
const STEP_LABEL = { todo: 'Belum', doing: 'Proses', done: 'Selesai' };

export const rememberTasks = (list) => list.forEach((t) => known.set(t.id, t));

async function findTask(id) {
  if (known.has(id)) return known.get(id);
  const { task } = await get(`/tasks/${encodeURIComponent(id)}`);
  known.set(id, task);
  return task;
}

/** Ringkasan angka (filter & badge navigasi). */
export async function refreshTaskCounts({ throwOnError = false } = {}) {
  try {
    const s = await get('/tasks/summary');
    state.summary = s;
    const counts = { active: s.todo + s.doing, overdue: s.overdue, done: s.done, all: s.total };
    for (const [k, v] of Object.entries(counts)) $(`#cnt-${k}`).textContent = String(v);
    $('#taskNavCount').textContent = counts.active ? String(counts.active) : '';
    return s;
  } catch (err) {
    if (throwOnError) throw err;
    return null;
  }
}

// ---------------- Daftar ----------------
function compare(a, b) {
  if (sort === 'priority' && a.priority !== b.priority) return PRIO_RANK[a.priority] - PRIO_RANK[b.priority];
  if (sort === 'course' && a.course !== b.course) return a.course.localeCompare(b.course, 'id');
  return new Date(a.dueAt) - new Date(b.dueAt);
}

/** Grup Terlambat / Hari ini / Besok / Minggu ini / Nanti (+ Selesai). */
function groupTasks(tasks) {
  const now = Date.now();
  const today = dateKey(new Date(), tz());
  const groups = { Terlambat: [], 'Hari ini': [], Besok: [], 'Minggu ini': [], Nanti: [], Selesai: [] };
  for (const t of tasks) {
    const key = dateKey(t.dueAt, tz());
    if (t.status === 'done') groups.Selesai.push(t);
    else if (new Date(t.dueAt).getTime() < now) groups.Terlambat.push(t);
    else if (key === today) groups['Hari ini'].push(t);
    else if (key === addDays(today, 1)) groups.Besok.push(t);
    else if (key <= addDays(today, 7)) groups['Minggu ini'].push(t);
    else groups.Nanti.push(t);
  }
  groups.Selesai.sort((a, b) => new Date(b.completedAt ?? b.dueAt) - new Date(a.completedAt ?? a.dueAt));
  return Object.entries(groups).filter(([, list]) => list.length);
}

const EMPTY = {
  active: ['Tidak ada tugas aktif', 'Semua beres. Catat tugas baru kapan pun.'],
  overdue: ['Tidak ada yang terlambat', 'Mantap, semua tugas masih aman.'],
  done: ['Belum ada yang selesai', 'Tugas yang kamu tandai selesai muncul di sini.'],
  all: ['Belum ada tugas', 'Catat satu dulu, sisanya biar CampusFlow yang ingat.'],
};

export async function renderTasks(params) {
  if (params instanceof URLSearchParams) {
    if (params.has('q')) $('#taskSearch').value = params.get('q');
    if (params.get('focus')) openTaskDetail(params.get('focus'));
  }
  const list = $('#allTasks');
  const seq = ++requestSeq;
  if (!tasksCache.length) list.innerHTML = loadingHTML('Memuat tugas…');
  const qs = new URLSearchParams({ status: filter });
  const q = $('#taskSearch').value.trim();
  if (q) qs.set('q', q);
  try {
    const { tasks } = await get(`/tasks?${qs}`);
    if (seq !== requestSeq) return;
    tasksCache = tasks;
    rememberTasks(tasks);
    if (!tasks.length) {
      const none = !q && (filter === 'all' || state.summary?.total === 0);
      const [title, text] = q
        ? ['Tidak ditemukan', `Tidak ada tugas yang cocok dengan "${q}".`]
        : EMPTY[none ? 'all' : filter];
      const action = none ? actionBtn('Tambah tugas', 'data-add-task') : '';
      list.innerHTML = `<div class="card">${emptyHTML(title, text, action)}</div>`;
    } else {
      list.innerHTML = groupTasks([...tasks].sort(compare))
        .map(
          ([label, items]) =>
            `<section aria-label="${esc(label)}"><h2 class="group-label">${esc(label)} <span class="text-2">${items.length}</span></h2>${items.map((t) => taskRow(t, { tz: tz() })).join('')}</section>`,
        )
        .join('');
    }
  } catch (err) {
    if (seq !== requestSeq) return;
    list.innerHTML = errorHTML(err.message, 'Tugas belum bisa dimuat');
  }
  refreshTaskCounts();
}

// ---------------- Form tambah/ubah ----------------
function renderCourseChips() {
  const current = fieldValue($('#taskForm'), 'course').toLowerCase();
  const courses = [...new Set([...(state.courses || []), ...[...known.values()].map((t) => t.course)])]
    .sort((a, b) => a.localeCompare(b, 'id'))
    .slice(0, 8);
  $('#taskCourseChips').innerHTML = courses
    .map(
      (c) =>
        `<button type="button" class="chip round" data-course="${esc(c)}" aria-pressed="${c.toLowerCase() === current}">${esc(c)}</button>`,
    )
    .join('');
}

export function openTaskModal(task = null) {
  const form = $('#taskForm');
  form.reset();
  clearErrors(form);
  $('#taskModalTitle').textContent = task ? 'Ubah tugas' : 'Tambah tugas';
  form.querySelector('[data-label]').textContent = task ? 'Simpan perubahan' : 'Simpan tugas';
  const set = (name, v) => (form.elements.namedItem(name).value = v);
  set('id', task?.id ?? '');
  if (task) {
    set('title', task.title);
    set('course', task.course);
    set('description', task.description ?? '');
    set('date', dateKey(task.dueAt, tz()));
    set('time', timeKey(task.dueAt, tz()));
    set('priority', task.priority);
    set('status', task.status);
  } else {
    set('date', addDays(dateKey(new Date(), tz()), 3));
    set('time', '23:59');
  }
  renderCourseChips();
  openModal($('#taskModal'));
}

async function afterChange() {
  emit('tasks:changed');
  if ($('#page-tasks').classList.contains('active-page')) await renderTasks();
}

async function onSubmit(e) {
  e.preventDefault();
  const form = e.currentTarget;
  clearErrors(form);
  const fields = {};
  if (!fieldValue(form, 'title')) fields.title = 'Nama tugas wajib diisi';
  if (!fieldValue(form, 'course')) fields.course = 'Mata kuliah wajib diisi';
  if (!fieldValue(form, 'date')) fields.dueAt = 'Tanggal tenggat wajib diisi';
  if (Object.keys(fields).length) return showErrors(form, fields);
  const id = fieldValue(form, 'id');
  const body = {
    title: fieldValue(form, 'title'),
    course: fieldValue(form, 'course'),
    description: fieldValue(form, 'description') || null,
    dueAt: zonedToIso(fieldValue(form, 'date'), fieldValue(form, 'time') || '23:59', tz()),
    priority: fieldValue(form, 'priority') || 'medium',
    status: fieldValue(form, 'status'),
  };
  await withBusy(form.querySelector('button[type=submit]'), async () => {
    try {
      const { task } = id
        ? await patch(`/tasks/${encodeURIComponent(id)}`, body)
        : await post('/tasks', body);
      known.set(task.id, task);
      closeModal($('#taskModal'));
      toast(id ? 'Tugas diperbarui.' : 'Tugas disimpan.');
      await afterChange();
    } catch (err) {
      handleFormError(form, err);
    }
  });
}

// ---------------- Detail ----------------
function reminderText() {
  const s = state.user?.settings ?? {};
  const parts = [s.notify24h && 'H-1', s.notify3h && '3 jam sebelum tenggat'].filter(Boolean);
  return parts.length
    ? `Pengingat dikirim ${parts.join(' dan ')} ke perangkat yang terdaftar.`
    : 'Pengingat deadline sedang dimatikan. Atur di Profil.';
}

function detailHTML(t) {
  const assigned = Boolean(t.assignment);
  const steps = STEPS.map(
    (s) =>
      `<button type="button" data-set-status="${s}" aria-pressed="${t.status === s}">${t.status === s ? icon('check', 'i-sm') : ''}${STEP_LABEL[s]}</button>`,
  ).join('');
  const notes = t.description
    ? `<div><h3 class="label">Catatan</h3><p class="text-2 pre">${esc(t.description)}</p></div>`
    : '';
  const foot = assigned
    ? `<p class="alert note small">${esc(`Dari kelas · ${t.assignment.courseName}`)}. Tugas ini hanya bisa diubah statusnya.</p>${t.assignment.postId ? `<a class="btn secondary" data-close-modal href="${esc(courseUrl(t.assignment.classId, t.assignment.courseId, t.assignment.postId))}">Lihat instruksi lengkap</a>` : ''}`
    : `<div class="modal-foot"><button type="button" class="btn secondary" data-detail-delete>${icon('trash-2')}Hapus</button><button type="button" class="btn primary" data-detail-edit>${icon('pencil')}Ubah tugas</button></div>`;
  return `<div class="stack-sm"><h3>${esc(t.title)}</h3><p class="text-2 small">${esc(taskMeta(t, tz()))}</p><div class="row">${pill(t, tz())}<span class="small text-2"><span class="dot prio-${esc(t.priority)}"></span> Prioritas ${esc(PRIORITY_LABEL[t.priority])}</span></div></div>
<div><h3 class="label" id="stepLabel">Status</h3><div class="seg" role="group" aria-labelledby="stepLabel">${steps}</div></div>
<div class="row small text-2">${icon('bell', 'i-sm')}<span>${esc(reminderText())}</span></div>
${notes}<div id="taskDocsBox"></div>${aiModes().length ? `<a class="btn secondary" data-close-modal href="#assistant?task=${esc(t.id)}">${icon('chat')}Tanya AI tentang tugas ini</a>` : ''}${foot}`;
}

function renderDetail(t) {
  const body = $('#taskDetailBody');
  body.innerHTML = detailHTML(t);
  const docsBox = $('#taskDocsBox');
  if (docsBox) {
    mountTaskDocs(docsBox, {
      basePath: `/tasks/${encodeURIComponent(t.id)}`,
      canManage: !t.assignment,
      isClass: Boolean(t.assignment),
    });
  }
}

let detailId = null;
export async function openTaskDetail(id) {
  const modal = $('#taskDetail');
  const body = $('#taskDetailBody');
  detailId = id;
  body.innerHTML = loadingHTML();
  if (modal.classList.contains('hidden')) openModal(modal, { focus: false });
  try {
    const t = await findTask(id);
    if (detailId !== id) return;
    renderDetail(t);
    body.querySelector('[aria-pressed=true]')?.focus();
  } catch (err) {
    body.innerHTML = errorHTML(err.message, 'Tugas tidak ditemukan');
  }
}

async function setStatus(id, status) {
  try {
    const { task } = await patch(`/tasks/${encodeURIComponent(id)}`, { status });
    known.set(id, task);
    toast(status === 'done' ? 'Tugas ditandai selesai.' : `Status: ${STATUS_LABEL[status]}.`);
    if (detailId === id && !$('#taskDetail').classList.contains('hidden')) {
      renderDetail(task);
      $(`#taskDetailBody [data-set-status="${status}"]`)?.focus();
    }
    await afterChange();
  } catch (err) {
    toast(err.message);
  }
}

async function deleteTask(t) {
  const ok = await confirmDialog({
    title: 'Hapus tugas ini?',
    message: `"${t.title}" akan dihapus dan tidak bisa dipulihkan.`,
    confirmLabel: 'Hapus',
  });
  if (!ok) return;
  try {
    await remove(`/tasks/${encodeURIComponent(t.id)}`);
    known.delete(t.id);
    closeModal($('#taskDetail'));
    toast('Tugas dihapus.');
    await afterChange();
  } catch (err) {
    toast(err.message);
  }
}

function menuItems(t) {
  if (t.assignment)
    return STEPS.filter((s) => s !== t.status).map((s) => ({
      label: `Tandai ${STATUS_LABEL[s].toLowerCase()}`,
      icon: s === 'done' ? 'circle-check' : 'circle',
      run: () => setStatus(t.id, s),
    }));
  return [
    { label: 'Ubah tugas', icon: 'pencil', run: () => openTaskModal(t) },
    { label: NEXT_STATUS_LABEL[t.status], icon: 'check', run: () => cycle(t.id) },
    { label: 'Hapus tugas', icon: 'trash-2', danger: true, run: () => deleteTask(t) },
  ];
}

async function cycle(id, button) {
  if (button) button.disabled = true;
  try {
    const { task } = await post(`/tasks/${encodeURIComponent(id)}/cycle-status`);
    known.set(id, task);
    toast(task.status === 'done' ? 'Tugas ditandai selesai.' : `Status: ${STATUS_LABEL[task.status]}.`);
    await afterChange();
  } catch (err) {
    toast(err.message);
    if (button) button.disabled = false;
  }
}

/** Aksi pada baris tugas (dipakai Beranda & Tugas). */
export async function handleTaskAction(e) {
  const t = e.target;
  const c = t.closest('[data-cycle]');
  if (c) return cycle(c.dataset.cycle, c);
  const open = t.closest('[data-open]');
  if (open) return openTaskDetail(open.dataset.open);
  const menu = t.closest('[data-task-menu]');
  if (menu) {
    const task = await findTask(menu.dataset.taskMenu).catch(() => null);
    if (task) openMenu(menu, menuItems(task));
  }
}

export function initTasks() {
  $('#taskForm').addEventListener('submit', onSubmit);
  $('#taskForm').addEventListener('input', (e) => {
    if (e.target.name === 'course') renderCourseChips();
  });
  $('#taskCourseChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-course]');
    if (!chip) return;
    $('#taskCourse').value = chip.dataset.course;
    renderCourseChips();
  });
  $('#taskDetail').addEventListener('click', async (e) => {
    const step = e.target.closest('[data-set-status]');
    const task = detailId && known.get(detailId);
    if (!task) return;
    if (step && step.dataset.setStatus !== task.status) setStatus(task.id, step.dataset.setStatus);
    if (e.target.closest('[data-detail-edit]')) {
      closeModal($('#taskDetail'));
      openTaskModal(task);
    }
    if (e.target.closest('[data-detail-delete]')) deleteTask(task);
  });
  $$('#taskFilters [data-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      filter = b.dataset.filter;
      $$('#taskFilters [data-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      renderTasks();
    }),
  );
  $('#taskSort').addEventListener('change', (e) => {
    sort = e.target.value;
    renderTasks();
  });
  $('#taskSearch').addEventListener(
    'input',
    debounce(() => renderTasks(), 250),
  );
  $('#page-tasks').addEventListener('click', (e) => {
    if (e.target.closest('[data-add-task]')) return openTaskModal();
    if (e.target.closest('[data-retry]')) return renderTasks();
    handleTaskAction(e);
  });
}
