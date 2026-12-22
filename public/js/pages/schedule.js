import { get, patch, post, remove } from '../api.js';
import { clearErrors, fieldValue, handleFormError, showErrors, withBusy } from '../forms.js';
import { state } from '../state.js';
import { confirmDialog } from '../ui/confirm.js';
import { actionBtn, emptyHTML, errorHTML, loadingHTML } from '../ui/feedback.js';
import { closeModal, openModal } from '../ui/overlay.js';
import { $, courseUrl, dateKey, emit, esc, formatClock, on, toast } from '../utils.js';
import { applyColors, classTag, schedRow } from './dashboard.js';

const DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
/** Warna kelas yang ditawarkan form (REDESIGN §5.2). */
const SWATCHES = ['#5a1c27', '#3a5a78', '#3f6b4a', '#a86a12', '#71645d', '#8a4f6b'];
const HOUR_PX = 56;

let schedule = [];
let loaded = false;
let day = null; // hari terpilih di mobile, 1..7

const tz = () => state.user?.timezone || 'Asia/Jakarta';
const todayDow = () => {
  const wd = new Date(`${dateKey(new Date(), tz())}T12:00:00Z`).getUTCDay();
  return wd === 0 ? 7 : wd;
};
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const byStart = (a, b) => a.startTime.localeCompare(b.startTime);

/** Memuat jadwal + memperbarui daftar mata kuliah (dipakai chip form tugas). */
export async function loadSchedule() {
  try {
    ({ schedule } = await get('/schedule'));
    loaded = true;
    state.courses = [...new Set(schedule.map((c) => c.course))].sort((a, b) => a.localeCompare(b, 'id'));
    emit('courses:changed', state.courses);
  } catch (err) {
    if (!loaded) throw err;
  }
  return schedule;
}

/** Kelas yang jamnya bentrok dibagi menjadi lajur berdampingan: Map(id → [lajur, jumlah lajur]). */
export function assignLanes(list) {
  const out = new Map();
  let group = [];
  let ends = []; // menit selesai per lajur
  const flush = () => {
    for (const [id, lane] of group) out.set(id, [lane, ends.length]);
    group = [];
    ends = [];
  };
  for (const c of [...list].sort(byStart)) {
    const start = minutes(c.startTime);
    if (ends.length && start >= Math.max(...ends)) flush();
    let lane = ends.findIndex((e) => e <= start);
    if (lane < 0) lane = ends.length;
    ends[lane] = minutes(c.endTime);
    group.push([c.id, lane]);
  }
  flush();
  return out;
}

/** Desktop: kolom per hari dengan sumbu jam 07.00–18.00 (melebar bila ada kelas di luar itu). */
function weekHTML(days) {
  const from = Math.min(7, ...schedule.map((c) => Math.floor(minutes(c.startTime) / 60)));
  const to = Math.max(18, ...schedule.map((c) => Math.ceil(minutes(c.endTime) / 60)));
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const t = todayDow();
  const head = days
    .map((d) => `<div class="wk-head${d === t ? ' is-today' : ''}">${DAYS[d - 1]}</div>`)
    .join('');
  const axis = hours.map((h) => `<span>${String(h).padStart(2, '0')}.00</span>`).join('');
  const cols = days
    .map((d) => {
      const list = schedule.filter((c) => c.dayOfWeek === d);
      const lanes = assignLanes(list);
      const blocks = list
        .sort(byStart)
        .map((c) => {
          const top = ((minutes(c.startTime) - from * 60) / 60) * HOUR_PX;
          const h = ((minutes(c.endTime) - minutes(c.startTime)) / 60) * HOUR_PX;
          const where = [c.room, classTag(c)].filter(Boolean).join(' · ');
          const [lane, of] = lanes.get(c.id);
          const time = `${formatClock(c.startTime)}–${formatClock(c.endTime)}`;
          const size = h < 52 ? ' is-short' : h < 84 ? ' is-mid' : '';
          const shared = c.source === 'class';
          const el = shared ? 'a' : 'button';
          const attrs = shared
            ? `href="${esc(courseUrl(c.classId, c.courseId))}"`
            : `type="button" data-edit-class="${esc(c.id)}"`;
          return `<${el} ${attrs} class="wk-block${size}" title="${esc([c.course, time, where].filter(Boolean).join(' · '))}" data-lane="${lane}" data-of="${of}" data-color="${esc(c.color)}" data-top="${top}" data-h="${h}"><b>${esc(c.course)}</b><span>${esc(time)}</span>${where ? `<span>${esc(where)}</span>` : ''}</${el}>`;
        })
        .join('');
      return `<div class="wk-col${d === t ? ' is-today' : ''}" role="group" aria-label="${DAYS[d - 1]}">${blocks}</div>`;
    })
    .join('');
  return `<div class="wk" data-cols="${days.length}" data-hours="${hours.length - 1}"><div></div>${head}<div class="wk-axis" aria-hidden="true">${axis}</div>${cols}</div>`;
}

/** Mobile: chip hari + daftar baris jadwal. */
function dayHTML() {
  const list = schedule.filter((c) => c.dayOfWeek === day).sort(byStart);
  return `<div class="card flush wk-list sched-list">${
    list.length
      ? list.map((c) => schedRow(c, true)).join('')
      : emptyHTML(`Tidak ada kuliah hari ${DAYS[day - 1]}`, 'Pilih hari lain atau tambah jadwal.')
  }</div>`;
}

function drawChips() {
  const t = todayDow();
  $('#dayChips').innerHTML = DAYS.map((name, i) => {
    const n = schedule.filter((c) => c.dayOfWeek === i + 1).length;
    return `<button type="button" class="chip round" data-day="${i + 1}" aria-pressed="${i + 1 === day}"${i + 1 === t ? ' aria-current="date"' : ''}>${name.slice(0, 3)}${n ? ` <span class="count">${n}</span>` : ''}</button>`;
  }).join('');
}

function draw() {
  const box = $('#weekGrid');
  const total = schedule.length;
  $('#scheduleInfo').textContent = total ? `${total} pertemuan setiap minggu` : '';
  $('#dayChips').hidden = !total;
  $('#addClassBtn').hidden = !total;
  if (!total) {
    box.innerHTML = emptyHTML(
      'Belum ada jadwal kuliah',
      'Tambahkan sendiri, atau gabung kelas agar jadwalnya terisi otomatis.',
      actionBtn('Tambah jadwal', 'data-add-class'),
    );
    return;
  }
  const days = [1, 2, 3, 4, 5, 6].concat(schedule.some((c) => c.dayOfWeek === 7) ? [7] : []);
  drawChips();
  box.innerHTML = weekHTML(days) + dayHTML();
  const wk = box.querySelector('.wk');
  wk.style.setProperty('--cols', wk.dataset.cols);
  wk.style.setProperty('--rows', wk.dataset.hours);
  box.querySelectorAll('.wk-block').forEach((b) => {
    b.style.top = `${b.dataset.top}px`;
    b.style.height = `${b.dataset.h}px`;
    const w = 100 / Number(b.dataset.of);
    b.style.left = `calc(${w * Number(b.dataset.lane)}% + 3px)`;
    b.style.width = `calc(${w}% - 6px)`;
  });
  applyColors(box);
}

export async function renderSchedule() {
  day ??= todayDow();
  if (!loaded) $('#weekGrid').innerHTML = loadingHTML('Memuat jadwal…');
  try {
    await loadSchedule();
    draw();
  } catch (err) {
    $('#weekGrid').innerHTML = errorHTML(err.message || 'Gagal memuat jadwal.');
  }
}

// ---------------- Modal kelas ----------------
export function openClassModal(c = null) {
  const form = $('#classForm');
  form.reset();
  clearErrors(form);
  $('#classModalTitle').textContent = c ? 'Ubah jadwal' : 'Tambah jadwal';
  const set = (k, v) => (form.elements.namedItem(k).value = v);
  set('id', c?.id ?? '');
  set('dayOfWeek', String(c?.dayOfWeek ?? day ?? todayDow()));
  if (c)
    for (const k of ['course', 'room', 'lecturer', 'className', 'startTime', 'endTime']) set(k, c[k] ?? '');
  const color = SWATCHES.includes(c?.color?.toLowerCase()) ? c.color.toLowerCase() : SWATCHES[0];
  form.querySelector(`[name=color][value="${color}"]`).checked = true;
  form.querySelector('[data-class-delete]').hidden = !c;
  openModal($('#classModal'));
}

async function submitClass(e) {
  e.preventDefault();
  const form = e.currentTarget;
  clearErrors(form);
  const body = {
    course: fieldValue(form, 'course'),
    dayOfWeek: Number(fieldValue(form, 'dayOfWeek')),
    startTime: fieldValue(form, 'startTime'),
    endTime: fieldValue(form, 'endTime'),
    room: fieldValue(form, 'room') || null,
    lecturer: fieldValue(form, 'lecturer') || null,
    className: fieldValue(form, 'className') || null,
    color: form.querySelector('[name=color]:checked')?.value ?? SWATCHES[0],
  };
  const fields = {};
  if (!body.course) fields.course = 'Mata kuliah wajib diisi';
  if (!body.startTime) fields.startTime = 'Jam mulai wajib diisi';
  if (!body.endTime) fields.endTime = 'Jam selesai wajib diisi';
  else if (body.startTime && body.endTime <= body.startTime)
    fields.endTime = 'Jam selesai harus setelah jam mulai';
  if (Object.keys(fields).length) return showErrors(form, fields);
  const id = fieldValue(form, 'id');
  await withBusy(form.querySelector('button[type=submit]'), async () => {
    try {
      if (id) await patch(`/schedule/${encodeURIComponent(id)}`, body);
      else await post('/schedule', body);
      closeModal($('#classModal'));
      toast(id ? 'Jadwal diperbarui.' : 'Jadwal ditambahkan.');
      emit('schedule:changed');
    } catch (err) {
      handleFormError(form, err);
    }
  });
}

async function deleteClass() {
  const form = $('#classForm');
  const id = fieldValue(form, 'id');
  const ok = await confirmDialog({
    title: 'Hapus jadwal ini?',
    message: `"${fieldValue(form, 'course')}" akan dihapus dari jadwal mingguan.`,
    confirmLabel: 'Hapus',
  });
  if (!ok) return;
  try {
    await remove(`/schedule/${encodeURIComponent(id)}`);
    closeModal($('#classModal'));
    toast('Jadwal dihapus.');
    emit('schedule:changed');
  } catch (err) {
    toast(err.message);
  }
}

export function initSchedule() {
  applyColors($('#classForm'));
  $('#addClassBtn').addEventListener('click', () => openClassModal());
  $('#classForm').addEventListener('submit', submitClass);
  $('#classForm [data-class-delete]').addEventListener('click', deleteClass);
  $('#dayChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-day]');
    if (!b) return;
    day = Number(b.dataset.day);
    draw();
  });
  $('#weekGrid').addEventListener('click', (e) => {
    if (e.target.closest('[data-retry]')) return renderSchedule();
    if (e.target.closest('[data-add-class]')) return openClassModal();
    const edit = e.target.closest('[data-edit-class]');
    if (edit) openClassModal(schedule.find((c) => c.id === edit.dataset.editClass));
  });
  on('schedule:changed', () =>
    $('#page-schedule').classList.contains('active-page') ? renderSchedule() : loadSchedule(),
  );
}
