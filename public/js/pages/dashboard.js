import { ApiError, get } from '../api.js';
import { news } from '../legacy-store.js';
import { navigate } from '../router.js';
import { state } from '../state.js';
import { emptyHTML, errorHTML, taskHTML } from '../tasks-ui.js';
import { $, deadlineInfo, esc, formatClock, formatLongDate, greeting } from '../utils.js';
import { openTaskModal, refreshTaskCounts } from './tasks.js';

const tz = () => state.user?.timezone || 'Asia/Jakarta';

const CLASS_STATE = {
  done: ['Selesai', 'class-done'],
  ongoing: ['Berlangsung', 'ongoing'],
  next: ['Berikutnya', 'next'],
  later: ['Nanti', 'later'],
};

function renderHeader() {
  const now = new Date();
  $('#greeting').textContent = greeting(now, tz());
  $('#todayDate').textContent = formatLongDate(now, tz());
  const sem = state.user?.semester;
  $('#semesterChip').textContent = sem ? `Semester ${sem}` : 'Mahasiswa';
}

function renderStats(s) {
  const active = s.todo + s.doing;
  $('#statTasks').textContent = String(active);
  $('#statTasksSub').textContent = s.overdue
    ? `${s.overdue} terlambat`
    : active
      ? 'Tugas belum selesai'
      : 'Belum ada tugas aktif';
  if (s.nextDeadline) {
    $('#statDeadline').textContent = deadlineInfo(s.nextDeadline, new Date(), tz())[0];
    $('#statDeadlineSub').textContent = s.nextDeadline.course;
  } else {
    $('#statDeadline').textContent = '—';
    $('#statDeadlineSub').textContent = 'Tidak ada deadline mendatang';
  }
}

function renderFocus(s) {
  const box = $('#focusList');
  if (!s.focus.length) {
    box.innerHTML = emptyHTML('Belum ada tugas aktif. Tambahkan tugas untuk melihat prioritasmu hari ini.');
    return;
  }
  box.innerHTML = s.focus
    .map(
      (f, i) => `<button type="button" class="focus-item" data-focus-task="${esc(f.task.id)}">
        <span class="focus-rank" aria-hidden="true">${i + 1}</span>
        <span class="focus-copy"><b>${esc(f.task.title)}</b><small>${esc(f.reasons.join(' · '))}</small></span>
        <span class="focus-score" title="Skor urgensi" aria-label="Skor urgensi ${f.score}">${f.score}</span>
      </button>`,
    )
    .join('');
}

function renderProgress(s) {
  const { completed, total } = s.weekly;
  const pct = total ? Math.round((completed / total) * 100) : 0;
  $('#progressDone').textContent = String(completed);
  $('#progressTotal').textContent = `/${total}`;
  $('#progressBar').style.width = `${pct}%`;
  $('#progressTrack').setAttribute('aria-valuenow', String(pct));
  $('#progressPct').textContent = total ? `${pct}% progres` : 'Belum ada tugas dalam 7 hari terakhir';
  $('#progressMsg').textContent = !total
    ? ''
    : pct >= 80
      ? 'Luar biasa!'
      : pct >= 50
        ? 'Terus semangat!'
        : completed
          ? 'Ayo selesaikan satu lagi!'
          : 'Mulai dari tugas terdekat.';
}

async function renderTaskList() {
  try {
    const { tasks } = await get('/tasks?status=active');
    $('#dashboardTasks').innerHTML =
      tasks
        .slice(0, 3)
        .map((t) => taskHTML(t, { tz: tz() }))
        .join('') ||
      emptyHTML('Belum ada tugas aktif. Klik "Tambah tugas baru" di Akses Cepat untuk mulai mencatat.');
  } catch (err) {
    $('#dashboardTasks').innerHTML = errorHTML(err.message);
  }
}

/** Jadwal kuliah hari ini (API jadwal tersedia sejak Sprint 3). */
export async function renderTodayClasses() {
  const list = $('#todayClasses');
  try {
    const { date, classes } = await get('/schedule/today');
    state.todayClasses = classes;
    const next = classes.find((c) => c.state === 'next' || c.state === 'ongoing');
    $('#statClasses').textContent = String(classes.length);
    $('#statClassesSub').textContent = classes.length
      ? next
        ? `${next.state === 'ongoing' ? 'Berlangsung' : 'Selanjutnya'} pukul ${formatClock(next.startTime)}`
        : 'Semua kelas hari ini selesai'
      : 'Tidak ada kelas';
    $('#todayClassesInfo').textContent =
      `${formatLongDate(`${date}T12:00:00Z`, 'UTC')} · ${classes.length} kelas terjadwal`;
    list.innerHTML = classes.length
      ? classes
          .map((c) => {
            const [label, cls] = CLASS_STATE[c.state] ?? CLASS_STATE.later;
            const sub = [c.className, c.room].filter(Boolean).join(' · ');
            return `<article class="class-card"><div class="class-time">${esc(formatClock(c.startTime))}<small>${esc(formatClock(c.endTime))}</small></div><div class="class-color" data-color="${esc(c.color)}"></div><div class="class-info"><b>${esc(c.course)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}${c.lecturer ? `<small>${esc(c.lecturer)}</small>` : ''}</div><span class="class-status ${cls}">${label}</span></article>`;
          })
          .join('')
      : emptyHTML('Tidak ada kelas hari ini. Atur jadwal kuliah mingguanmu di halaman Jadwal & Kalender.');
    list.querySelectorAll('[data-color]').forEach((el) => el.style.setProperty('--c', el.dataset.color));
  } catch (err) {
    $('#statClasses').textContent = '—';
    $('#statClassesSub').textContent = 'Jadwal belum tersedia';
    $('#todayClassesInfo').textContent = '';
    list.innerHTML =
      err instanceof ApiError && err.status === 404
        ? emptyHTML('Jadwal kuliah belum diatur.')
        : errorHTML(err.message || 'Gagal memuat jadwal.');
  }
}

/** Jumlah notifikasi belum dibaca (API tersedia sejak Sprint 4). */
async function renderUnread() {
  try {
    const { unreadCount } = await get('/notifications?limit=1');
    $('#statUnread').textContent = String(unreadCount);
    $('#statUnreadSub').textContent = unreadCount ? 'Buka lonceng untuk melihat' : 'Semua sudah dibaca';
  } catch {
    $('#statUnread').textContent = '—';
    $('#statUnreadSub').textContent = 'Pengingat deadline';
  }
}

function renderNews() {
  $('#dashboardNews').innerHTML = news
    .slice(0, 3)
    .map(
      (n) =>
        `<div class="news-mini"><span class="news-category">${esc(n.category.toUpperCase())}</span><b>${esc(n.title)}</b><small>${esc(n.date)} · ${esc(n.source)}</small></div>`,
    )
    .join('');
}

export async function renderDashboard() {
  renderHeader();
  renderNews();
  const [s] = await Promise.all([
    refreshTaskCounts(),
    renderTaskList(),
    renderTodayClasses(),
    renderUnread(),
  ]);
  if (s) {
    renderStats(s);
    renderFocus(s);
    renderProgress(s);
  } else {
    $('#focusList').innerHTML = errorHTML('Gagal memuat ringkasan tugas.');
  }
}

export function initDashboard() {
  $('#quickAddTask').addEventListener('click', () => {
    navigate('tasks');
    openTaskModal();
  });
  $('#focusList').addEventListener('click', (e) => {
    const item = e.target.closest('[data-focus-task]');
    if (item) navigate('tasks', { focus: item.dataset.focusTask });
    if (e.target.closest('[data-retry]')) renderDashboard();
  });
  $('#dashboardTasks').addEventListener('click', (e) => {
    if (e.target.closest('[data-retry]')) renderDashboard();
  });
}
