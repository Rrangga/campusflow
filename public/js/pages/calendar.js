import { get, patch, post, remove } from '../api.js';
import { clearErrors, fieldValue, handleFormError, showErrors, withBusy } from '../forms.js';
import { state } from '../state.js';
import { confirmDialog } from '../ui/confirm.js';
import { emptyHTML, errorHTML, loadingHTML } from '../ui/feedback.js';
import { icon } from '../ui/icon.js';
import { openMenu } from '../ui/menu.js';
import { closeModal, openModal } from '../ui/overlay.js';
import { $, addDays, courseUrl, dateKey, emit, esc, formatClock, on, shortDateKey, toast } from '../utils.js';
import { openCalendarOverrideForm } from './classes/academics.js';
import { openTaskDetail } from './tasks.js';

const DAY_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const MONTHS = 'Januari Februari Maret April Mei Juni Juli Agustus September Oktober November Desember'.split(
  ' ',
);
const TYPE_LABEL = {
  class: 'Kuliah',
  deadline: 'Deadline',
  exam: 'Ujian',
  presentation: 'Presentasi',
  other: 'Agenda',
};

const tz = () => state.user?.timezone || 'Asia/Jakarta';
const today = () => dateKey(new Date(), tz());

let viewMonth = null; // 'YYYY-MM'
let selectedDate = null; // 'YYYY-MM-DD'
let events = [];
let agendas = [];
let seq = 0;

const shiftMonth = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
/** Jenis garis kiri (REDESIGN §5.2): deadline --accent, kelas --info, agenda --today. */
const kind = (e) => (e.type === 'deadline' ? 'deadline' : e.type === 'class' ? 'class' : 'agenda');
/** Deadline & agenda didahulukan; kuliah paling akhir (ikut dihitung di "+N"). */
const rank = (e) => (e.type === 'class' ? 2 : e.status === 'done' ? 1 : 0);

function drawGrid() {
  const [y, m] = viewMonth.split('-').map(Number);
  const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const start = addDays(`${viewMonth}-01`, -offset);
  const weeks = Math.ceil((offset + new Date(Date.UTC(y, m, 0)).getUTCDate()) / 7);
  const t = today();
  const byDate = new Map();
  for (const e of events) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  let html = DAY_SHORT.map((d) => `<span class="cal-dow" aria-hidden="true">${d}</span>`).join('');
  for (let i = 0; i < weeks * 7; i++) {
    const key = addDays(start, i);
    const inMonth = key.startsWith(viewMonth);
    const ev = inMonth ? [...(byDate.get(key) ?? [])].sort((a, b) => rank(a) - rank(b)) : [];
    const cls = ['cal-cell', inMonth ? '' : 'out', key === t ? 'is-today' : ''].filter(Boolean).join(' ');
    const label = `${shortDateKey(key)}${ev.length ? `, ${ev.length} acara` : ''}`;
    const items = ev
      .slice(0, 3)
      .map(
        (e) =>
          `<span aria-hidden="true" class="cal-ev k-${kind(e)}${e.status === 'done' ? ' is-done' : ''}">${esc(e.title)}</span>`,
      )
      .join('');
    const more = ev.length > 2 ? `<span aria-hidden="true" class="cal-more">+${ev.length - 2}</span>` : '';
    html += `<button type="button" class="${cls}" data-date="${key}" aria-pressed="${key === selectedDate}"><span class="sr-only">${esc(label)}</span><span class="cal-num" aria-hidden="true">${Number(key.slice(8))}</span>${items}${more}</button>`;
  }
  $('#calendarGrid').innerHTML = html;
}

function eventRow(e) {
  const time =
    e.type === 'class' && e.time
      ? `${esc(formatClock(e.time))}${e.endTime ? `<small>${esc(formatClock(e.endTime))}</small>` : ''}`
      : e.time
        ? esc(formatClock(e.time))
        : '<small>Sepanjang hari</small>';
  const pTag =
    e.meetingNumber && e.totalMeetings
      ? e.meetingNumber === e.totalMeetings
        ? `P${e.meetingNumber}/${e.totalMeetings} (Terakhir)`
        : `P${e.meetingNumber}/${e.totalMeetings}`
      : null;
  const meta = [TYPE_LABEL[e.type], pTag, e.course, e.room].filter(Boolean).join(' · ');
  const body = `<span class="sched-time">${time}</span><span class="sched-bar"></span><span><span class="sched-name">${esc(e.title)}</span><span class="sched-meta">${esc(meta)}</span></span>`;
  const k = kind(e);
  if (k === 'deadline')
    return `<button type="button" class="sched ev k-deadline" data-open-task="${esc(e.refId)}">${body}${e.status === 'done' ? '<span class="pill t-done">Selesai</span>' : icon('chevron-right', 'i-sm')}</button>`;
  if (k === 'agenda' && !e.classId)
    return `<div class="sched ev k-agenda">${body}<button type="button" class="icon-btn" data-agenda-menu="${esc(e.refId)}" aria-label="${esc(`Opsi agenda ${e.title}`)}">${icon('ellipsis')}</button></div>`;
  const ovBtn =
    e.canManage && e.classId && e.courseId
      ? `<button type="button" class="btn ghost sm" data-cal-ov-class="${esc(e.classId)}" data-cal-ov-course="${esc(e.courseId)}" data-cal-ov-date="${esc(e.date)}" data-cal-ov-id="${esc(e.overrideId ?? '')}" data-cal-ov-kind="${esc(e.status === 'holiday' ? 'holiday' : e.status === 'reschedule' ? 'reschedule' : e.type === 'exam' ? 'uas' : 'holiday')}" data-cal-ov-m="${esc(e.meetingNumber ?? '')}" data-cal-ov-note="${esc(e.note ?? '')}">Atur</button>`
      : '';
  if (e.classId) {
    const pillHTML =
      e.status === 'holiday'
        ? '<span class="pill t-done">Libur</span>'
        : e.type === 'exam'
          ? '<span class="pill t-accent">Evaluasi</span>'
          : '<span class="pill t-info">Kelas</span>';
    return `<div class="sched ev k-${k}" data-color="${esc(e.color ?? '')}"><a class="row grow" href="${esc(courseUrl(e.classId, e.courseId))}">${body}</a>${pillHTML}${ovBtn}</div>`;
  }
  return `<div class="sched ev k-class" data-color="${esc(e.color)}">${body}<span></span></div>`;
}

function renderDay() {
  const ev = events.filter((e) => e.date === selectedDate);
  $('#dayPanelTitle').textContent =
    selectedDate === today() ? `Hari ini · ${shortDateKey(selectedDate)}` : shortDateKey(selectedDate);
  const box = $('#dayEvents');
  box.innerHTML = ev.length
    ? ev.map(eventRow).join('')
    : emptyHTML('Hari ini kosong', 'Tidak ada kuliah, agenda, atau deadline di tanggal ini.');
  box.querySelectorAll('[data-color]').forEach((el) => el.style.setProperty('--c', el.dataset.color));
}

async function loadMonth() {
  const my = ++seq;
  $('#monthLabel').textContent = monthLabel(viewMonth);
  if (!events.length) $('#calendarGrid').innerHTML = loadingHTML('Memuat kalender…');
  try {
    const res = await get(`/calendar?month=${viewMonth}`);
    if (my !== seq) return;
    events = res.events;
    drawGrid();
    renderDay();
  } catch (err) {
    if (my !== seq) return;
    $('#calendarGrid').innerHTML = errorHTML(err.message || 'Gagal memuat kalender.');
  }
}

async function loadAgendas() {
  const box = $('#agendaList');
  try {
    ({ agendas } = await get('/agendas'));
    const up = agendas.filter((a) => a.date >= today()).slice(0, 6);
    box.innerHTML = up.length
      ? up
          .map((a) =>
            eventRow({ ...a, refId: a.id, title: a.title, time: a.time, course: shortDateKey(a.date) }),
          )
          .join('')
      : emptyHTML('Belum ada agenda', 'Catat ujian, presentasi, atau kegiatan lain.');
  } catch (err) {
    box.innerHTML = errorHTML(err.message);
  }
}

function selectDate(key) {
  selectedDate = key;
  if (!key.startsWith(viewMonth)) {
    viewMonth = key.slice(0, 7);
    return loadMonth();
  }
  drawGrid();
  renderDay();
  $(`#calendarGrid [data-date="${key}"]`)?.focus();
}

export function renderCalendar() {
  if (!viewMonth) {
    viewMonth = today().slice(0, 7);
    selectedDate = today();
  }
  loadMonth();
  loadAgendas();
}

const refresh = () => $('#page-calendar').classList.contains('active-page') && renderCalendar();

// ---------------- Modal agenda ----------------
export function openAgendaModal(a = null, presetDate = null) {
  const form = $('#agendaForm');
  form.reset();
  clearErrors(form);
  $('#agendaModalTitle').textContent = a ? 'Ubah agenda' : 'Tambah agenda';
  const set = (k, v) => (form.elements.namedItem(k).value = v);
  set('id', a?.id ?? '');
  set('title', a?.title ?? '');
  form.querySelector(`[name=type][value="${a?.type ?? 'other'}"]`).checked = true;
  set('date', a?.date ?? presetDate ?? today());
  set('time', a?.time ?? '');
  set('notes', a?.notes ?? '');
  openModal($('#agendaModal'));
}

async function submitAgenda(e) {
  e.preventDefault();
  const form = e.currentTarget;
  clearErrors(form);
  const body = {
    title: fieldValue(form, 'title'),
    type: form.querySelector('[name=type]:checked')?.value ?? 'other',
    date: fieldValue(form, 'date'),
    time: fieldValue(form, 'time') || null,
    notes: fieldValue(form, 'notes') || null,
  };
  const fields = {};
  if (!body.title) fields.title = 'Judul agenda wajib diisi';
  if (!body.date) fields.date = 'Tanggal wajib diisi';
  if (Object.keys(fields).length) return showErrors(form, fields);
  const id = fieldValue(form, 'id');
  await withBusy(form.querySelector('button[type=submit]'), async () => {
    try {
      if (id) await patch(`/agendas/${encodeURIComponent(id)}`, body);
      else await post('/agendas', body);
      closeModal($('#agendaModal'));
      toast(id ? 'Agenda diperbarui.' : 'Agenda ditambahkan.');
      emit('schedule:changed');
    } catch (err) {
      handleFormError(form, err);
    }
  });
}

async function deleteAgenda(a) {
  const ok = await confirmDialog({
    title: 'Hapus agenda?',
    message: `"${a.title}" akan dihapus permanen.`,
    confirmLabel: 'Hapus',
  });
  if (!ok) return;
  try {
    await remove(`/agendas/${encodeURIComponent(a.id)}`);
    toast('Agenda dihapus.');
    emit('schedule:changed');
  } catch (err) {
    toast(err.message);
  }
}

async function agendaMenu(btn) {
  const id = btn.dataset.agendaMenu;
  let a = agendas.find((x) => x.id === id);
  if (!a) a = (await get('/agendas')).agendas.find((x) => x.id === id);
  if (!a) return;
  openMenu(btn, [
    { label: 'Ubah', icon: 'pencil', run: () => openAgendaModal(a) },
    { label: 'Hapus', icon: 'trash-2', danger: true, run: () => deleteAgenda(a) },
  ]);
}

function onListClick(e) {
  if (e.target.closest('[data-retry]')) return renderCalendar();
  const task = e.target.closest('[data-open-task]');
  if (task) return openTaskDetail(task.dataset.openTask);
  const ov = e.target.closest('[data-cal-ov-class]');
  if (ov) {
    const base = `/classes/${encodeURIComponent(ov.dataset.calOvClass)}/courses/${encodeURIComponent(ov.dataset.calOvCourse)}`;
    return openCalendarOverrideForm(
      base,
      {
        date: ov.dataset.calOvDate,
        overrideId: ov.dataset.calOvId || null,
        kind: ov.dataset.calOvKind || 'holiday',
        meetingNumber: ov.dataset.calOvM ? Number(ov.dataset.calOvM) : null,
        note: ov.dataset.calOvNote || '',
      },
      loadMonth,
    );
  }
  const menu = e.target.closest('[data-agenda-menu]');
  if (menu) agendaMenu(menu);
}

export function initCalendar() {
  const go = (n) => {
    viewMonth = shiftMonth(viewMonth, n);
    selectedDate = `${viewMonth}-01`;
    loadMonth();
  };
  $('#prevMonth').addEventListener('click', () => go(-1));
  $('#nextMonth').addEventListener('click', () => go(1));
  $('#todayMonth').addEventListener('click', () => selectDate(today()));
  $('#calendarGrid').addEventListener('click', (e) => {
    if (e.target.closest('[data-retry]')) return loadMonth();
    const cell = e.target.closest('[data-date]');
    if (cell) selectDate(cell.dataset.date);
  });
  $('#calendarGrid').addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step || !e.target.closest('[data-date]')) return;
    e.preventDefault();
    selectDate(addDays(selectedDate, step));
  });
  $('#dayEvents').addEventListener('click', onListClick);
  $('#agendaList').addEventListener('click', onListClick);
  $('#addAgendaBtn').addEventListener('click', () => openAgendaModal(null, selectedDate));
  $('#agendaForm').addEventListener('submit', submitAgenda);
  on('schedule:changed', refresh);
  on('tasks:changed', refresh);
}
