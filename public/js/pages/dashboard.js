import { get } from '../api.js';
import { state } from '../state.js';
import { navigate } from '../router.js';
import { actionBtn, emptyHTML, errorHTML, loadingHTML } from '../ui/feedback.js';
import { taskRow } from '../ui/task-row.js';
import {
  $,
  ATTENDANCE,
  addDays,
  clock,
  courseUrl,
  dateKey,
  esc,
  formatClock,
  formatLongDate,
  greeting,
  on,
  shortDate,
  shortDateKey,
} from '../utils.js';
import { banner, dismissed, initBanners, renderBanners } from './banners.js';
import { handleTaskAction, openTaskModal, refreshTaskCounts, rememberTasks } from './tasks.js';

const tz = () => state.user?.timezone || 'Asia/Jakarta';
const ADD = actionBtn('Tambah tugas', 'data-add-task');

/** Tag state kelas hari ini (REDESIGN §4.7). */
const CLASS_TAG = {
  ongoing: ['Berlangsung', 't-safe'],
  next: ['Berikutnya', 't-info'],
  done: ['Selesai', 't-done'],
};

/** Keterangan asal pertemuan: kelas yang diikuti diberi awalan "Kelas". */
export const classTag = (c) =>
  c.source === 'class' && !/^kelas\b/i.test(c.className) ? `Kelas ${c.className}` : c.className;

/**
 * Baris jadwal. Pertemuan dari kelas hanya dibaca: menuju halaman mata kuliahnya.
 * `editable` → jadwal pribadi menjadi tombol pembuka form (halaman Jadwal).
 */
export function schedRow(c, editable = false) {
  const tag = CLASS_TAG[c.state];
  const meta = [c.room, classTag(c), c.lecturer].filter(Boolean).join(' · ');
  const shared = c.source === 'class';
  const el = shared ? 'a' : editable ? 'button' : 'div';
  const attrs = shared
    ? ` href="${esc(courseUrl(c.classId, c.courseId))}"`
    : editable
      ? ` type="button" data-edit-class="${esc(c.id)}"`
      : '';
  return `<${el}${attrs} class="sched${c.state === 'ongoing' ? ' is-now' : ''}" data-color="${esc(c.color)}"><span class="sched-time">${esc(formatClock(c.startTime))}<small>${esc(formatClock(c.endTime))}</small></span><span class="sched-bar"></span><span><span class="sched-name">${esc(c.course)}</span>${meta ? `<span class="sched-meta">${esc(meta)}</span>` : ''}</span>${tag ? `<span class="pill ${tag[1]}">${tag[0]}</span>` : '<span></span>'}</${el}>`;
}

/** Warna kelas lewat CSSOM (CSP melarang style inline). */
export function applyColors(root) {
  root.querySelectorAll('[data-color]').forEach((el) => el.style.setProperty('--c', el.dataset.color));
}

function renderHeader() {
  const now = new Date();
  const first = state.user?.name?.split(/\s+/)[0] ?? '';
  $('#greeting').textContent = first ? `${greeting(now, tz())}, ${first}` : greeting(now, tz());
  $('#todayDate').textContent = formatLongDate(now, tz());
}

function renderStats(s, dueToday) {
  const active = s.todo + s.doing;
  const { completed, total } = s.weekly;
  const pct = total ? Math.round((completed / total) * 100) : 0;
  const stat = (n, label, cls = '') =>
    `<div class="stat"><b class="${cls}">${n}</b><span>${label}</span></div>`;
  $('#statsBody').innerHTML =
    `<div class="stats">${stat(active, 'Tugas aktif')}${stat(dueToday, 'Jatuh tempo hari ini', 'v-accent')}${stat(s.overdue, 'Terlambat', s.overdue ? 'v-late' : '')}${stat(completed, 'Selesai minggu ini', 'v-safe')}</div>
<div class="progress"><div class="ring" role="img" aria-label="${pct}% tugas 7 hari terakhir selesai"><svg viewBox="0 0 72 72"><circle class="track" cx="36" cy="36" r="30"/><circle class="val" cx="36" cy="36" r="30" pathLength="100" stroke-dasharray="${pct} 100"/></svg><b>${pct}%</b></div><div class="grow"><p>${total ? `${completed} dari ${total} selesai` : 'Belum ada tugas dalam 7 hari terakhir'}</p><div class="bar"><i></i></div></div></div>`;
  $('#statsBody .bar i').style.width = `${pct}%`;
}

function renderFocus(s, hasTasks) {
  const box = $('#focusList');
  if (!hasTasks) {
    box.innerHTML = `<div class="card">${emptyHTML('Belum ada tugas', 'Catat satu dulu, sisanya biar CampusFlow yang ingat.', ADD)}</div>`;
    return;
  }
  box.innerHTML = s.focus.length
    ? s.focus.map((f) => taskRow(f.task, { tz: tz(), why: f.reasons.join(' · ') })).join('')
    : `<div class="card">${emptyHTML('Semua beres', 'Tidak ada tugas aktif. Nikmati waktumu, atau catat tugas baru.', ADD)}</div>`;
}

/** Deadline 7 hari ke depan, dikelompokkan per hari. */
function renderWeek(tasks) {
  const today = dateKey(new Date(), tz());
  const end = addDays(today, 6);
  const groups = new Map();
  for (const t of tasks) {
    const key = dateKey(t.dueAt, tz());
    if (key < today || key > end) continue;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const label = (k) => (k === today ? 'Hari ini' : k === addDays(today, 1) ? 'Besok' : shortDateKey(k));
  $('#weekList').innerHTML = groups.size
    ? [...groups]
        .map(
          ([k, list]) =>
            `<h3 class="group-label">${esc(label(k))}</h3>${list.map((t) => taskRow(t, { tz: tz() })).join('')}`,
        )
        .join('')
    : '<p class="text-2 small">Tidak ada deadline dalam 7 hari ke depan.</p>';
}

async function renderTasksBlock() {
  try {
    const [s, { tasks }] = await Promise.all([
      refreshTaskCounts({ throwOnError: true }),
      get('/tasks?status=active'),
    ]);
    rememberTasks(tasks);
    const today = dateKey(new Date(), tz());
    const dueToday = tasks.filter((t) => dateKey(t.dueAt, tz()) === today).length;
    const hasTasks = s.total > 0;
    $('#dStats').hidden = !hasTasks;
    $('#dWeek').hidden = !hasTasks;
    renderFocus(s, hasTasks);
    if (!hasTasks) return;
    renderStats(s, dueToday);
    renderWeek(tasks);
  } catch (err) {
    $('#dStats').hidden = true;
    $('#dWeek').hidden = true;
    $('#focusList').innerHTML = errorHTML(err.message, 'Tugas belum bisa dimuat');
  }
}

/** Jadwal kuliah hari ini. */
export async function renderTodayClasses() {
  const box = $('#todayClasses');
  try {
    const { classes } = await get('/schedule/today');
    box.innerHTML = classes.length
      ? classes.map((c) => schedRow(c)).join('')
      : emptyHTML(
          'Tidak ada kuliah hari ini',
          'Atur jadwal mingguanmu agar muncul di sini.',
          '<a class="btn secondary" href="#schedule">Atur jadwal</a>',
        );
    applyColors(box);
  } catch (err) {
    box.innerHTML = errorHTML(err.message, 'Jadwal belum bisa dimuat');
  }
}

const INVITE_KEY = 'cf_class_invite_dismissed';

/** Baris kehadiran dosen hari ini satu mata kuliah. */
function todayRow(t) {
  const [label, tone] = t.report ? ATTENDANCE[t.report.status] : ['Belum ada laporan', 't-done'];
  const note = t.report && (t.report.verified ? 'Diverifikasi PJ' : 'Belum diverifikasi PJ');
  return `<a class="set-row" href="${esc(courseUrl(t.classId, t.courseId))}"><span><b>${esc(t.courseName)}</b>${note ? `<small>${note}</small>` : ''}</span><span class="pill ${tone}">${esc(t.report ? `Dosen ${label.toLowerCase()}` : label)}</span></a>`;
}

function postRow(p) {
  const meta = p.dueAt
    ? `Deadline ${shortDate(p.dueAt, tz())} · ${clock(p.dueAt, tz())}`
    : shortDate(p.createdAt, tz());
  return `<a class="set-row" href="${esc(courseUrl(p.classId, p.courseId, p.id))}"><span><b>${esc(p.title)}</b><small>${esc(`${p.courseName} · ${meta}`)}</small></span><span class="pill ${p.dueAt ? 't-accent' : 't-info'}">${p.dueAt ? 'Penugasan' : 'Info'}</span></a>`;
}

/** Kartu "Kelas saya"; mahasiswa tanpa kelas mendapat ajakan yang bisa ditutup. */
async function renderMyClasses() {
  const box = $('#dClass');
  let o;
  try {
    o = await get('/classes/overview');
  } catch {
    box.replaceChildren(); // kartu pelengkap: Beranda tetap utuh
    return;
  }
  if (!o.classCount) {
    box.replaceChildren();
    if (!dismissed(INVITE_KEY))
      box.append(
        banner({
          id: 'classInvite',
          title: 'Kuliah bareng sekelas?',
          text: 'Buat atau gabung kelas agar jadwal, info, dan penugasan masuk otomatis.',
          primary: 'Buat atau gabung kelas',
          dismissKey: INVITE_KEY,
          onPrimary: () => navigate('kelas'),
        }),
      );
    return;
  }
  const group = (title, rows) =>
    rows.length ? `<h3 class="group-label">${title}</h3><div class="card flush">${rows.join('')}</div>` : '';
  const body =
    group('Dosen hari ini', o.today.map(todayRow)) + group('Info & penugasan terbaru', o.posts.map(postRow));
  box.innerHTML = `<section aria-labelledby="classHeading"><div class="sec-head"><h2 id="classHeading">Kelas saya</h2><a class="btn ghost sm" href="#kelas">Lihat kelas</a></div>${body || '<p class="text-2 small">Belum ada info atau pertemuan hari ini.</p>'}</section>`;
}

export async function renderDashboard() {
  renderHeader();
  for (const id of ['#focusList', '#statsBody', '#todayClasses']) $(id).innerHTML = loadingHTML();
  $('#weekList').innerHTML = '';
  renderBanners();
  await Promise.all([renderTasksBlock(), renderTodayClasses(), renderMyClasses()]);
}

export function initDashboard() {
  initBanners();
  const page = $('#page-dashboard');
  page.addEventListener('click', (e) => {
    if (e.target.closest('[data-add-task]')) return openTaskModal();
    if (e.target.closest('[data-retry]')) return renderDashboard();
    handleTaskAction(e);
  });
  on('tasks:changed', () => {
    if (page.classList.contains('active-page')) renderTasksBlock();
  });
}
