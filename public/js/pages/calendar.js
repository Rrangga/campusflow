import { get, patch, post, remove } from '../api.js';
import { confirmDialog } from '../ui/confirm.js';
import { clearErrors, fieldValue, handleFormError, showErrors, withBusy } from '../forms.js';
import { closeModal, openModal } from '../ui/overlay.js';
import { navigate } from '../router.js';
import { state } from '../state.js';
import { emptyHTML, errorHTML, loadingHTML } from '../ui/feedback.js';
import { $, $$, addDays, dateKey, emit, esc, formatClock, formatDateKey, on, toast } from '../utils.js';

const DAY_NAMES = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const DAY_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];
export const TYPE_LABEL = {
  class: 'Kuliah',
  deadline: 'Deadline tugas',
  exam: 'Ujian',
  presentation: 'Presentasi',
  other: 'Agenda',
};

const tz = () => state.user?.timezone || 'Asia/Jakarta';
const today = () => dateKey(new Date(), tz());

let viewMonth = null; // 'YYYY-MM'
let selectedDate = null; // 'YYYY-MM-DD'
let monthEventsCache = [];
let activeTab = 'calendar';
let scheduleCache = [];
let agendaCache = [];
let monthSeq = 0;

const shiftMonth = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const monthLabel = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
};
const longDate = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAY_NAMES[(wd + 6) % 7]}, ${d} ${MONTHS[m - 1]} ${y}`;
};

function chipClass(e) {
  if (e.type === 'deadline') return `deadline${e.status === 'done' ? ' is-done' : ''}`;
  if (e.type === 'exam') return 'exam';
  if (e.type === 'presentation' || e.type === 'other') return 'agenda';
  return 'class';
}

function applyColors(root) {
  root.querySelectorAll('[data-color]').forEach((el) => el.style.setProperty('--c', el.dataset.color));
}

// ---------------- Kalender bulanan ----------------
async function loadMonth() {
  const seq = ++monthSeq;
  const grid = $('#calendarGrid');
  $('#monthLabel').textContent = monthLabel(viewMonth);
  try {
    const { events } = await get(`/calendar?month=${viewMonth}`);
    if (seq !== monthSeq) return;
    monthEventsCache = events;
    drawGrid();
    renderDay();
  } catch (err) {
    if (seq !== monthSeq) return;
    grid.innerHTML = errorHTML(err.message || 'Gagal memuat kalender.');
  }
}

function drawGrid() {
  const [y, m] = viewMonth.split('-').map(Number);
  const first = `${viewMonth}-01`;
  const startOffset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const gridStart = addDays(first, -startOffset);
  const t = today();
  const byDate = new Map();
  for (const e of monthEventsCache) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  let html = DAY_SHORT.map((d) => `<div class="calendar-day-name" aria-hidden="true">${d}</div>`).join('');
  for (let i = 0; i < 42; i++) {
    const key = addDays(gridStart, i);
    const inMonth = key.startsWith(viewMonth);
    const ev = inMonth ? (byDate.get(key) ?? []) : [];
    const day = Number(key.slice(8));
    const classes = [
      'calendar-cell',
      inMonth ? '' : 'muted-day',
      key === t ? 'today' : '',
      key === selectedDate ? 'selected' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const label = `${longDate(key)}${ev.length ? `, ${ev.length} acara` : ''}`;
    const chips = ev
      .slice(0, 2)
      .map(
        (e) =>
          `<span class="event-dot ${chipClass(e)}"${e.type === 'class' ? ` data-color="${esc(e.color)}"` : ''}>${esc(e.title)}</span>`,
      )
      .join('');
    const more = ev.length > 2 ? `<span class="event-more">+${ev.length - 2} lagi</span>` : '';
    html += `<button type="button" class="${classes}" data-date="${key}" aria-label="${esc(label)}" aria-pressed="${key === selectedDate}"><span class="day-number">${day}</span>${chips}${more}</button>`;
  }
  const grid = $('#calendarGrid');
  grid.innerHTML = html;
  applyColors(grid);
}

function eventLine(e) {
  const time =
    e.type === 'class'
      ? `${formatClock(e.time)}–${formatClock(e.endTime)}`
      : e.time
        ? formatClock(e.time)
        : 'Sepanjang hari';
  const detail = [TYPE_LABEL[e.type], e.course, e.room].filter(Boolean).join(' · ');
  const link = e.type === 'deadline' ? ` data-open-task="${esc(e.refId)}"` : '';
  return `<div class="day-event ${chipClass(e)}"${e.type === 'class' ? ` data-color="${esc(e.color)}"` : ''}${link}>
    <span class="day-event-time">${esc(time)}</span>
    <span class="day-event-body"><b>${esc(e.title)}</b><small>${esc(detail)}${e.status === 'done' ? ' · selesai ✓' : ''}</small></span>
    ${e.type === 'deadline' ? '<button type="button" class="text-button" data-open-task-btn>Buka</button>' : ''}
  </div>`;
}

function renderDay() {
  const key = selectedDate;
  const ev = monthEventsCache.filter((e) => e.date === key);
  $('#dayPanelTitle').textContent = key === today() ? `Hari ini · ${formatDateKey(key)}` : longDate(key);
  $('#dayPanelCount').textContent = `${ev.length} acara`;
  const box = $('#dayEvents');
  box.innerHTML = ev.length
    ? ev.map(eventLine).join('')
    : emptyHTML('Tidak ada jadwal, agenda, atau deadline.');
  applyColors(box);
}

async function renderUpcoming() {
  const box = $('#agendaList');
  const t = today();
  const until = addDays(t, 30);
  try {
    const months = [t.slice(0, 7), until.slice(0, 7)].filter((v, i, a) => a.indexOf(v) === i);
    const results = await Promise.all(months.map((mo) => get(`/calendar?month=${mo}`)));
    const items = results
      .flatMap((r) => r.events)
      .filter((e) => e.type !== 'class' && e.date >= t && e.date <= until && e.status !== 'done')
      .slice(0, 8);
    box.innerHTML = items.length
      ? items
          .map((e) => {
            const [, mo, d] = e.date.split('-').map(Number);
            return `<div class="agenda-item ${chipClass(e)}"><div class="agenda-date"><b>${d}</b><small>${MONTHS[mo - 1].slice(0, 3).toUpperCase()}</small></div><div><b>${esc(e.title)}</b><small>${esc(TYPE_LABEL[e.type])}${e.time ? ` · ${esc(formatClock(e.time))}` : ''}${e.course ? ` · ${esc(e.course)}` : ''}</small></div></div>`;
          })
          .join('')
      : emptyHTML('Tidak ada deadline atau agenda dalam 30 hari ke depan.');
  } catch (err) {
    box.innerHTML = errorHTML(err.message);
  }
}

// ---------------- Jadwal kuliah mingguan ----------------
export async function loadSchedule() {
  try {
    const { schedule } = await get('/schedule');
    scheduleCache = schedule;
    state.courses = [...new Set(schedule.map((c) => c.course))].sort((a, b) => a.localeCompare(b, 'id'));
    emit('courses:changed', state.courses);
    return schedule;
  } catch {
    return scheduleCache;
  }
}

function classCard(c) {
  const where = [c.className, c.room].filter(Boolean).join(' · ');
  return `<article class="week-class" data-color="${esc(c.color)}">
    <span class="week-class-time">${esc(formatClock(c.startTime))}–${esc(formatClock(c.endTime))}</span>
    <b>${esc(c.course)}</b>
    ${where ? `<small>${esc(where)}</small>` : ''}
    ${c.lecturer ? `<small>${esc(c.lecturer)}</small>` : ''}
    <div class="week-class-actions">
      <button type="button" data-edit-class="${esc(c.id)}" aria-label="${esc(`Edit jadwal ${c.course}`)}" title="Edit">✎</button>
      <button type="button" data-delete-class="${esc(c.id)}" aria-label="${esc(`Hapus jadwal ${c.course}`)}" title="Hapus">×</button>
    </div>
  </article>`;
}

async function renderWeek() {
  const grid = $('#weekGrid');
  if (!scheduleCache.length) grid.innerHTML = loadingHTML('Memuat jadwal…');
  const schedule = await loadSchedule();
  if (!schedule.length) {
    grid.innerHTML = `<div class="panel week-empty">${emptyHTML('Belum ada jadwal kuliah. Tambahkan mata kuliah mingguanmu agar muncul di Beranda dan kalender.')}<button type="button" class="btn primary" data-add-class>＋ Tambah jadwal kuliah</button></div>`;
    return;
  }
  const todayIdx = new Date(`${today()}T12:00:00Z`).getUTCDay();
  const todayDow = todayIdx === 0 ? 7 : todayIdx;
  grid.innerHTML = DAY_NAMES.map((name, i) => {
    const list = schedule.filter((c) => c.dayOfWeek === i + 1);
    return `<section class="week-day${i + 1 === todayDow ? ' is-today' : ''}${list.length ? '' : ' is-empty'}" aria-label="${name}"><h3>${name}${i + 1 === todayDow ? ' <span class="soft-tag">Hari ini</span>' : ''}</h3>${list.length ? list.map(classCard).join('') : '<p class="week-none">Tidak ada kelas</p>'}</section>`;
  }).join('');
  applyColors(grid);
}

// ---------------- Agenda ----------------
const AGENDA_BADGE = { exam: 'Ujian', presentation: 'Presentasi', other: 'Lainnya' };

function agendaRow(a) {
  const [, mo, d] = a.date.split('-').map(Number);
  return `<div class="agenda-item agenda-row ${a.type === 'exam' ? 'exam' : 'agenda'}">
    <div class="agenda-date"><b>${d}</b><small>${MONTHS[mo - 1].slice(0, 3).toUpperCase()}</small></div>
    <div class="agenda-row-body"><b>${esc(a.title)}</b><small><span class="type-badge type-${esc(a.type)}">${esc(AGENDA_BADGE[a.type])}</span> ${esc(longDate(a.date))}${a.time ? ` · ${esc(formatClock(a.time))}` : ''}</small>${a.notes ? `<p>${esc(a.notes)}</p>` : ''}</div>
    <div class="task-actions">
      <button type="button" data-edit-agenda="${esc(a.id)}" aria-label="${esc(`Edit agenda ${a.title}`)}" title="Edit">✎</button>
      <button type="button" data-delete-agenda="${esc(a.id)}" aria-label="${esc(`Hapus agenda ${a.title}`)}" title="Hapus">×</button>
    </div>
  </div>`;
}

async function renderAgendaTab() {
  const up = $('#agendaUpcoming');
  const past = $('#agendaPast');
  if (!agendaCache.length) up.innerHTML = loadingHTML('Memuat agenda…');
  try {
    const { agendas } = await get('/agendas');
    agendaCache = agendas;
    const t = today();
    const upcoming = agendas.filter((a) => a.date >= t);
    const old = agendas
      .filter((a) => a.date < t)
      .reverse()
      .slice(0, 20);
    up.innerHTML = upcoming.length
      ? upcoming.map(agendaRow).join('')
      : `${emptyHTML('Belum ada agenda mendatang. Catat ujian, presentasi, atau kegiatan lain.')}`;
    past.innerHTML = old.length ? old.map(agendaRow).join('') : emptyHTML('Belum ada agenda yang lewat.');
  } catch (err) {
    up.innerHTML = errorHTML(err.message);
    past.innerHTML = '';
  }
}

// ---------------- Tab & render utama ----------------
function selectTab(tab) {
  activeTab = ['calendar', 'schedule', 'agenda'].includes(tab) ? tab : 'calendar';
  $$('[data-cal-tab]').forEach((b) => {
    const on = b.dataset.calTab === activeTab;
    b.classList.toggle('selected', on);
    b.setAttribute('aria-selected', String(on));
  });
  ['calendar', 'schedule', 'agenda'].forEach((t) => ($(`#calTab-${t}`).hidden = t !== activeTab));
  if (activeTab === 'calendar') {
    loadMonth();
    renderUpcoming();
  } else if (activeTab === 'schedule') renderWeek();
  else renderAgendaTab();
}

export function renderCalendar(params) {
  if (!viewMonth) {
    viewMonth = today().slice(0, 7);
    selectedDate = today();
  }
  const tab = params instanceof URLSearchParams ? params.get('tab') : null;
  selectTab(tab || activeTab);
}

function refreshAll() {
  if (!$('#page-calendar').classList.contains('active-page')) return;
  selectTab(activeTab);
}

// ---------------- Modal jadwal ----------------
export function openClassModal(c = null, presetDay = null) {
  const form = $('#classForm');
  form.reset();
  clearErrors(form);
  $('#classModalTitle').textContent = c ? 'Edit Jadwal Kuliah' : 'Tambah Jadwal Kuliah';
  form.elements.namedItem('id').value = c?.id ?? '';
  if (c) {
    for (const k of ['course', 'room', 'lecturer', 'className', 'color', 'startTime', 'endTime'])
      form.elements.namedItem(k).value = c[k] ?? '';
    form.elements.namedItem('dayOfWeek').value = String(c.dayOfWeek);
  } else if (presetDay) form.elements.namedItem('dayOfWeek').value = String(presetDay);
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
    color: fieldValue(form, 'color'),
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
      toast(id ? 'Jadwal diperbarui.' : 'Jadwal kuliah ditambahkan.');
      emit('schedule:changed');
    } catch (err) {
      handleFormError(form, err);
    }
  });
}

// ---------------- Modal agenda ----------------
export function openAgendaModal(a = null, presetDate = null) {
  const form = $('#agendaForm');
  form.reset();
  clearErrors(form);
  $('#agendaModalTitle').textContent = a ? 'Edit Agenda' : 'Tambah Agenda';
  form.elements.namedItem('id').value = a?.id ?? '';
  form.elements.namedItem('title').value = a?.title ?? '';
  form.elements.namedItem('type').value = a?.type ?? 'other';
  form.elements.namedItem('date').value = a?.date ?? presetDate ?? today();
  form.elements.namedItem('time').value = a?.time ?? '';
  form.elements.namedItem('notes').value = a?.notes ?? '';
  openModal($('#agendaModal'));
}

async function submitAgenda(e) {
  e.preventDefault();
  const form = e.currentTarget;
  clearErrors(form);
  const body = {
    title: fieldValue(form, 'title'),
    type: fieldValue(form, 'type'),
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

async function confirmDelete(kind, id, title) {
  const ok = await confirmDialog({
    title: kind === 'class' ? 'Hapus jadwal kuliah?' : 'Hapus agenda?',
    message: `"${title}" akan dihapus permanen.`,
    confirmLabel: 'Hapus',
  });
  if (!ok) return;
  try {
    await remove(
      kind === 'class' ? `/schedule/${encodeURIComponent(id)}` : `/agendas/${encodeURIComponent(id)}`,
    );
    toast(kind === 'class' ? 'Jadwal dihapus.' : 'Agenda dihapus.');
    emit('schedule:changed');
  } catch (err) {
    toast(err.message);
  }
}

export function initCalendar() {
  $$('[data-cal-tab]').forEach((b) => b.addEventListener('click', () => selectTab(b.dataset.calTab)));
  $('#prevMonth').addEventListener('click', () => {
    viewMonth = shiftMonth(viewMonth, -1);
    selectedDate = `${viewMonth}-01`;
    loadMonth();
  });
  $('#nextMonth').addEventListener('click', () => {
    viewMonth = shiftMonth(viewMonth, 1);
    selectedDate = `${viewMonth}-01`;
    loadMonth();
  });
  $('#todayMonth').addEventListener('click', () => {
    viewMonth = today().slice(0, 7);
    selectedDate = today();
    loadMonth();
  });
  $('#calendarGrid').addEventListener('click', (e) => {
    const cell = e.target.closest('[data-date]');
    if (e.target.closest('[data-retry]')) return loadMonth();
    if (!cell) return;
    const key = cell.dataset.date;
    selectedDate = key;
    if (!key.startsWith(viewMonth)) {
      viewMonth = key.slice(0, 7);
      loadMonth();
    } else {
      drawGrid();
      renderDay();
      $(`#calendarGrid [data-date="${key}"]`)?.focus();
    }
  });
  $('#dayEvents').addEventListener('click', (e) => {
    const row = e.target.closest('[data-open-task]');
    if (row) navigate('tasks', { focus: row.dataset.openTask });
  });
  $('#addClassBtn').addEventListener('click', () => openClassModal());
  $('#addAgendaBtn').addEventListener('click', () =>
    openAgendaModal(null, activeTab === 'calendar' ? selectedDate : null),
  );
  $('#classForm').addEventListener('submit', submitClass);
  $('#agendaForm').addEventListener('submit', submitAgenda);
  $('#weekGrid').addEventListener('click', (e) => {
    if (e.target.closest('[data-add-class]')) return openClassModal();
    const edit = e.target.closest('[data-edit-class]');
    const del = e.target.closest('[data-delete-class]');
    if (edit) openClassModal(scheduleCache.find((c) => c.id === edit.dataset.editClass));
    if (del) {
      const c = scheduleCache.find((x) => x.id === del.dataset.deleteClass);
      confirmDelete('class', del.dataset.deleteClass, c?.course ?? 'Jadwal');
    }
  });
  $('#calTab-agenda').addEventListener('click', (e) => {
    const edit = e.target.closest('[data-edit-agenda]');
    const del = e.target.closest('[data-delete-agenda]');
    if (edit) openAgendaModal(agendaCache.find((a) => a.id === edit.dataset.editAgenda));
    if (del) {
      const a = agendaCache.find((x) => x.id === del.dataset.deleteAgenda);
      confirmDelete('agenda', del.dataset.deleteAgenda, a?.title ?? 'Agenda');
    }
  });
  on('schedule:changed', () => {
    loadSchedule();
    refreshAll();
  });
  on('tasks:changed', refreshAll);
}
