import { $, esc, fmt, iso } from '../utils.js';
import { state } from '../legacy-store.js';

let calendarDate = new Date(2026, 11, 1);

export function renderCalendar() {
  const y = calendarDate.getFullYear();
  const m = calendarDate.getMonth();
  $('#monthLabel').textContent = calendarDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const first = new Date(y, m, 1);
  const start = (first.getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate();
  const prevDays = new Date(y, m, 0).getDate();
  let cells = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
    .map((d) => `<div class="calendar-day-name">${d}</div>`)
    .join('');
  const events = [
    ...state.tasks.map((t) => ({ date: t.date, title: t.title, type: 'deadline' })),
    { date: '2026-12-02', title: 'Kecerdasan Buatan', type: 'class' },
    { date: '2026-12-02', title: 'Sistem Terdistribusi', type: 'class' },
    { date: '2026-12-15', title: 'Ujian Akhir Semester', type: 'exam' },
  ];
  for (let i = 0; i < 42; i++) {
    let day;
    let month = m;
    let muted = false;
    if (i < start) {
      day = prevDays - start + i + 1;
      month = m - 1;
      muted = true;
    } else if (i >= start + days) {
      day = i - start - days + 1;
      month = m + 1;
      muted = true;
    } else day = i - start + 1;
    const date = iso(new Date(y, month, day));
    const ev = events.filter((e) => e.date === date);
    const isToday = date === iso(new Date());
    cells += `<div class="calendar-cell ${muted ? 'muted-day' : ''} ${isToday ? 'today' : ''}"><span class="day-number">${day}</span>${ev
      .slice(0, 2)
      .map(
        (e) =>
          `<span class="event-dot ${e.type === 'deadline' ? 'deadline' : e.type === 'exam' ? 'exam' : ''}" title="${esc(e.title)}">${esc(e.title)}</span>`,
      )
      .join('')}</div>`;
  }
  $('#calendarGrid').innerHTML = cells;
  const upcoming = events
    .filter((e) => e.date >= iso(new Date()))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 6);
  $('#agendaList').innerHTML =
    upcoming
      .map(
        (e) =>
          `<div class="agenda-item"><div class="agenda-date"><b>${new Date(e.date + 'T00:00:00').getDate()}</b><small>${new Date(e.date + 'T00:00:00').toLocaleDateString('id-ID', { month: 'short' }).toUpperCase()}</small></div><div><b>${esc(e.title)}</b><small>${fmt(e.date)} · ${e.type === 'deadline' ? 'Deadline tugas' : e.type === 'exam' ? 'Ujian' : 'Jadwal kuliah'}</small></div></div>`,
      )
      .join('') || '<div class="empty-state">Belum ada agenda.</div>';
}

export function initCalendar() {
  $('#prevMonth').addEventListener('click', () => {
    calendarDate.setMonth(calendarDate.getMonth() - 1);
    renderCalendar();
  });
  $('#nextMonth').addEventListener('click', () => {
    calendarDate.setMonth(calendarDate.getMonth() + 1);
    renderCalendar();
  });
  $('#todayMonth').addEventListener('click', () => {
    calendarDate = new Date();
    renderCalendar();
  });
}
