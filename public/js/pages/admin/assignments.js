import { ApiError, get, patch, post, remove } from '../../api.js';
import { confirmDialog } from '../../ui/confirm.js';
import { clearErrors, fieldValue, handleFormError, showErrors, withBusy } from '../../forms.js';
import { closeModal, openModal } from '../../ui/overlay.js';
import { navigate } from '../../router.js';
import { state } from '../../state.js';
import { backBtn, dateTime, menuBtn, progressHTML, sizeBars, tableHTML } from '../../ui/data.js';
import { actionBtn, emptyHTML, errorHTML, loadingHTML } from '../../ui/feedback.js';
import { icon } from '../../ui/icon.js';
import { openMenu } from '../../ui/menu.js';
import {
  $,
  $$,
  PRIORITY_LABEL,
  STATUS_LABEL,
  addDays,
  dateKey,
  debounce,
  esc,
  timeKey,
  toast,
  zonedToIso,
} from '../../utils.js';
import { registerAdminTab } from './index.js';

const tz = () => state.user?.timezone || 'Asia/Jakarta';
let items = [];
let options = { classGroups: [], studyPrograms: [] };
/** Mahasiswa terpilih untuk target "users": id → { name, nim, classGroup } */
const picked = new Map();
let previewSeq = 0;

export function targetLabel(t, recipients) {
  switch (t.type) {
    case 'all':
      return 'Semua mahasiswa';
    case 'class_group':
      return `Kelas ${t.value}`;
    case 'study_program':
      return `Prodi ${t.value}`;
    default:
      return recipients === undefined ? 'Mahasiswa terpilih' : `${recipients} mahasiswa terpilih`;
  }
}

/** Tabel penugasan; dipakai tab Penugasan dan Ringkasan (tanpa menu aksi). */
export const assignmentTable = (list, actions = true) =>
  tableHTML(
    ['Tugas', 'Kirim ke', 'Deadline', 'Progres', ...(actions ? [''] : [])],
    list.map(
      (a) =>
        `<tr><td><a class="link" href="#admin?tab=assignments&amp;id=${esc(a.id)}">${esc(a.title)}</a><small>${esc(a.course)}</small></td><td data-label="Kirim ke">${esc(targetLabel(a.target, a.progress.total))}</td><td data-label="Deadline" class="nowrap">${esc(dateTime(a.dueAt, tz()))}</td><td class="t-prog">${progressHTML(a.progress)}</td>${actions ? `<td class="t-act">${menuBtn('data-asg-menu', a.id, `Opsi ${a.title}`)}</td>` : ''}</tr>`,
    ),
  );

async function renderList() {
  const box = $('#adminAssignments');
  box.innerHTML = `<div class="page-head"><p>Tugas yang kamu kirim muncul di daftar mahasiswa sebagai "Dari Admin".</p>${actionBtn('Buat penugasan', 'data-asg-new')}</div><div id="asgList">${loadingHTML('Memuat penugasan…')}</div>`;
  try {
    ({ items } = await get('/admin/assignments'));
    $('#asgList').innerHTML = items.length
      ? assignmentTable(items)
      : emptyHTML('Belum ada penugasan', 'Buat penugasan untuk mengirim tugas ke mahasiswa.');
    sizeBars(box);
  } catch (err) {
    $('#asgList').innerHTML = errorHTML(err.message || 'Gagal memuat penugasan.');
  }
}

const STATUS_TONE = { todo: 't-info', doing: 't-today', done: 't-done' };

async function renderDetail(id) {
  const box = $('#adminAssignments');
  const back = backBtn('data-asg-back', 'Semua penugasan');
  box.innerHTML = loadingHTML('Memuat rekap…');
  try {
    const { assignment: a, recipients } = await get(`/admin/assignments/${encodeURIComponent(id)}`);
    const rows = recipients.map(
      (r) =>
        `<tr><td>${esc(r.name)}<small>${esc(r.nim)}</small></td><td data-label="Kelas">${esc(r.classGroup || '–')}</td><td><span class="pill ${STATUS_TONE[r.status]}">${esc(STATUS_LABEL[r.status])}</span></td><td data-label="Selesai">${r.completedAt ? esc(dateTime(r.completedAt, tz())) : '–'}</td></tr>`,
    );
    box.innerHTML = `${back}<div class="stack">
      <div class="page-head"><div><h2>${esc(a.title)}</h2><p class="small">${esc(`${a.course} · ${dateTime(a.dueAt, tz())} · Prioritas ${PRIORITY_LABEL[a.priority].toLowerCase()}`)}</p><p class="small">${esc(`${targetLabel(a.target, a.progress.total)} · Dibuat oleh ${a.createdByName || 'Admin'}`)}</p></div>
        <div class="choices"><a class="btn secondary" href="/api/admin/assignments/${esc(a.id)}/export.csv" download>${icon('file-down')}Ekspor CSV</a>${menuBtn('data-asg-menu', a.id, `Opsi ${a.title}`)}</div></div>
      ${a.description ? `<p class="pre">${esc(a.description)}</p>` : ''}
      <div class="card">${progressHTML(a.progress)}</div>
      ${recipients.length ? tableHTML(['Mahasiswa', 'Kelas', 'Status', 'Selesai'], rows) : emptyHTML('Belum ada penerima', 'Tidak ada mahasiswa yang cocok dengan target ini.')}</div>`;
    sizeBars(box);
    items = [a, ...items.filter((x) => x.id !== a.id)];
  } catch (err) {
    box.innerHTML = `${back}${errorHTML(err.message || 'Gagal memuat rekap.')}`;
  }
}

/** Tab Penugasan: daftar, atau detail bila ada ?id=, atau buka form bila ?action=new. */
export function renderAssignments(params) {
  const id = params?.get('id');
  if (id) renderDetail(id);
  else renderList();
  if (params?.get('action') === 'new') {
    history.replaceState(null, '', '#admin?tab=assignments');
    openAssignmentModal();
  }
}

// ---------------- Form ----------------
const form = () => $('#assignmentForm');
const targetType = () => form().querySelector('input[name=targetType]:checked')?.value || 'all';

function fillSelect(select, values, emptyLabel) {
  select.innerHTML = values.length
    ? values.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('')
    : `<option value="">${esc(emptyLabel)}</option>`;
}

async function loadOptions() {
  try {
    options = await get('/admin/options');
  } catch {
    options = { classGroups: [], studyPrograms: [] };
  }
  fillSelect($('#asgClassGroup'), options.classGroups, 'Belum ada mahasiswa yang mengisi kelas');
  fillSelect($('#asgStudyProgram'), options.studyPrograms, 'Belum ada mahasiswa yang mengisi prodi');
}

function currentTarget() {
  const type = targetType();
  if (type === 'class_group') return { type, value: $('#asgClassGroup').value };
  if (type === 'study_program') return { type, value: $('#asgStudyProgram').value };
  if (type === 'users') return { type, userIds: [...picked.keys()] };
  return { type: 'all' };
}

function syncTargetPanels() {
  const type = targetType();
  const err = form().querySelector('[data-error-for=target]');
  if (err) err.textContent = '';
  $$('[data-target-panel]').forEach((p) => (p.hidden = p.dataset.targetPanel !== type));
  if (type === 'users') searchUsers();
  updatePreview();
}

const WHERE = { class_group: 'di kelas', study_program: 'di prodi' };

const updatePreview = debounce(async () => {
  const out = $('#asgPreview');
  const target = currentTarget();
  if ((target.type === 'class_group' || target.type === 'study_program') && !target.value) {
    out.textContent = 'Pilih target terlebih dahulu.';
    return;
  }
  if (target.type === 'users' && !target.userIds.length) {
    out.textContent = 'Belum ada mahasiswa yang dipilih.';
    return;
  }
  const seq = ++previewSeq;
  out.textContent = 'Menghitung penerima…';
  try {
    const { recipients } = await post('/admin/assignments/preview', { target });
    if (seq !== previewSeq) return;
    out.textContent = recipients
      ? `Akan dikirim ke ${recipients} mahasiswa${WHERE[target.type] ? ` ${WHERE[target.type]} ${target.value}` : ''}`
      : 'Tidak ada mahasiswa aktif yang cocok dengan target ini.';
  } catch (err) {
    if (seq === previewSeq) out.textContent = err.message;
  }
}, 250);

function renderPicked() {
  const box = $('#asgSelected');
  box.innerHTML = [...picked.entries()]
    .map(
      ([id, u]) =>
        `<button type="button" class="chip" data-unpick="${esc(id)}" aria-label="${esc(`Hapus ${u.name} dari pilihan`)}">${esc(u.name)}${icon('x', 'i-sm')}</button>`,
    )
    .join('');
}

const searchUsers = debounce(async () => {
  const box = $('#asgUserResults');
  const q = $('#asgUserSearch').value.trim();
  const qs = new URLSearchParams({ role: 'student' });
  if (q) qs.set('q', q);
  box.innerHTML = loadingHTML('Mencari…');
  try {
    const { items: users, total } = await get(`/admin/users?${qs}`);
    const list = users.filter((u) => u.isActive);
    box.innerHTML = list.length
      ? list
          .map(
            (u) =>
              `<label class="choice"><input type="checkbox" data-pick="${esc(u.id)}" data-name="${esc(u.name)}" data-nim="${esc(u.nim)}" ${picked.has(u.id) ? 'checked' : ''}><span><b>${esc(u.name)}</b><small>${esc(`${u.nim}${u.classGroup ? ` · ${u.classGroup}` : ''}${u.studyProgram ? ` · ${u.studyProgram}` : ''}`)}</small></span></label>`,
          )
          .join('') +
        (total > users.length
          ? '<p class="small text-2">Menampilkan 20 teratas. Persempit pencarian.</p>'
          : '')
      : emptyHTML('Tidak ada yang cocok', 'Coba kata kunci lain.');
  } catch (err) {
    box.innerHTML = errorHTML(err.message);
  }
}, 250);

export async function openAssignmentModal(a = null) {
  const f = form();
  f.reset();
  clearErrors(f);
  picked.clear();
  renderPicked();
  $('#asgUserResults').innerHTML = '';
  $('#assignmentModalTitle').textContent = a ? 'Ubah penugasan' : 'Buat penugasan';
  f.querySelector('[data-label]').textContent = a ? 'Simpan perubahan' : 'Kirim penugasan';
  f.elements.namedItem('id').value = a?.id ?? '';
  $('#asgTargetFieldset').hidden = Boolean(a);
  $('#asgEditNote').hidden = !a;
  if (a) {
    f.elements.namedItem('title').value = a.title;
    f.elements.namedItem('course').value = a.course;
    f.elements.namedItem('description').value = a.description ?? '';
    f.elements.namedItem('date').value = dateKey(a.dueAt, tz());
    f.elements.namedItem('time').value = timeKey(a.dueAt, tz());
    f.elements.namedItem('priority').value = a.priority;
  } else {
    f.elements.namedItem('date').value = addDays(dateKey(new Date(), tz()), 7);
    f.elements.namedItem('time').value = '23:59';
  }
  openModal($('#assignmentModal'));
  if (!a) {
    await loadOptions();
    syncTargetPanels();
  }
}

function validate(f, editing) {
  const fields = {};
  if (!fieldValue(f, 'title')) fields.title = 'Nama tugas wajib diisi';
  if (!fieldValue(f, 'course')) fields.course = 'Mata kuliah wajib diisi';
  if (!fieldValue(f, 'date')) fields.dueAt = 'Tanggal deadline wajib diisi';
  if (!editing) {
    const t = currentTarget();
    if ((t.type === 'class_group' || t.type === 'study_program') && !t.value)
      fields.target = 'Pilih target penerima';
    if (t.type === 'users' && !t.userIds.length) fields.target = 'Pilih minimal satu mahasiswa';
  }
  return fields;
}

async function onSubmit(e) {
  e.preventDefault();
  const f = e.currentTarget;
  clearErrors(f);
  const id = fieldValue(f, 'id');
  const fields = validate(f, Boolean(id));
  if (Object.keys(fields).length) return showErrors(f, fields);
  const body = {
    title: fieldValue(f, 'title'),
    course: fieldValue(f, 'course'),
    description: fieldValue(f, 'description') || null,
    dueAt: zonedToIso(fieldValue(f, 'date'), fieldValue(f, 'time') || '23:59', tz()),
    priority: fieldValue(f, 'priority'),
  };
  await withBusy(f.querySelector('button[type=submit]'), async () => {
    try {
      if (id) {
        await patch(`/admin/assignments/${encodeURIComponent(id)}`, body);
        toast('Penugasan diperbarui untuk semua penerima.');
      } else {
        const res = await post('/admin/assignments', { ...body, target: currentTarget() });
        toast(`Penugasan dikirim ke ${res.recipients} mahasiswa.`);
      }
      closeModal($('#assignmentModal'));
      const params = new URLSearchParams(location.hash.split('?')[1] || '');
      renderAssignments(params);
    } catch (err) {
      // Kolom target bersarang (target.value / target.userIds) → tampilkan di slot "target".
      if (err instanceof ApiError && err.fields) {
        for (const k of Object.keys(err.fields)) {
          if (k.startsWith('target')) err.fields.target ??= err.fields[k];
        }
      }
      handleFormError(f, err);
    }
  });
}

async function onDelete(id) {
  const a = items.find((x) => x.id === id);
  const n = a?.progress?.total ?? 0;
  const ok = await confirmDialog({
    title: 'Hapus penugasan?',
    message: `"${a?.title ?? 'Penugasan ini'}" beserta tugasnya di daftar ${n} mahasiswa akan dihapus permanen.`,
    confirmLabel: 'Hapus penugasan',
  });
  if (!ok) return;
  try {
    await remove(`/admin/assignments/${encodeURIComponent(id)}`);
    toast('Penugasan dihapus.');
    navigate('admin', { tab: 'assignments' });
  } catch (err) {
    toast(err.message);
  }
}

export function initAssignments() {
  registerAdminTab('assignments', renderAssignments);
  form().addEventListener('submit', onSubmit);
  form().addEventListener('change', (e) => {
    if (e.target.name === 'targetType') syncTargetPanels();
    else if (e.target.id === 'asgClassGroup' || e.target.id === 'asgStudyProgram') updatePreview();
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      if (pick.checked) picked.set(pick.dataset.pick, { name: pick.dataset.name, nim: pick.dataset.nim });
      else picked.delete(pick.dataset.pick);
      renderPicked();
      updatePreview();
    }
  });
  $('#asgUserSearch').addEventListener('input', searchUsers);
  $('#asgSelected').addEventListener('click', (e) => {
    const b = e.target.closest('[data-unpick]');
    if (!b) return;
    picked.delete(b.dataset.unpick);
    const cb = $(`#asgUserResults [data-pick="${CSS.escape(b.dataset.unpick)}"]`);
    if (cb) cb.checked = false;
    renderPicked();
    updatePreview();
  });
  $('#adminAssignments').addEventListener('click', (e) => {
    if (e.target.closest('[data-asg-new]')) return openAssignmentModal();
    if (e.target.closest('[data-asg-back]')) return navigate('admin', { tab: 'assignments' });
    if (e.target.closest('[data-retry]'))
      return renderAssignments(new URLSearchParams(location.hash.split('?')[1] || ''));
    const btn = e.target.closest('[data-asg-menu]');
    if (!btn) return;
    const id = btn.dataset.asgMenu;
    openMenu(btn, [
      {
        label: 'Ubah',
        icon: 'pencil',
        run: () => openAssignmentModal(items.find((x) => x.id === id)),
      },
      { label: 'Hapus', icon: 'trash-2', danger: true, run: () => onDelete(id) },
    ]);
  });
}
