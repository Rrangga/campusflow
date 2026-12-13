/** Halaman Mata kuliah: kehadiran dosen hari ini, feed info & penugasan, dan riwayat kehadiran. */
import { get, post, remove } from '../../api.js';
import { navigate } from '../../router.js';
import { state } from '../../state.js';
import { confirmDialog } from '../../ui/confirm.js';
import { backBtn, menuBtn, progressHTML, sizeBars } from '../../ui/data.js';
import { actionBtn, emptyHTML, errorHTML, loadingHTML } from '../../ui/feedback.js';
import { icon } from '../../ui/icon.js';
import { openMenu } from '../../ui/menu.js';
import { openModal } from '../../ui/overlay.js';
import { mountTaskDocs } from '../../ui/task-docs.js';
import { pill } from '../../ui/task-row.js';
import {
  ATTENDANCE,
  $,
  clock,
  emit,
  esc,
  formatClock,
  formatDateTime,
  shortDate,
  shortDateKey,
  toast,
} from '../../utils.js';
import { meetingText } from './common.js';
import { mountCourseAcademics, openCourseSettingsForm } from './academics.js';
import { openAttendanceForm, openPostForm } from './post-forms.js';

const enc = encodeURIComponent;
const tz = () => state.user?.timezone;
let view = null; // { class, course, attendance, posts, nextBefore, history }

const base = () => `/classes/${enc(view.class.id)}/courses/${enc(view.course.id)}`;
const reload = () => renderCourse(new URLSearchParams(location.hash.split('?')[1]));

// ---------- Kehadiran ----------

/** Label verifikasi + tombol sesuai peran: anggota mengonfirmasi, PJ/kosma memverifikasi atau mengubah. */
function reportHTML(r, withDate) {
  const manage = view.course.canManage;
  const [label, tone] = ATTENDANCE[r.status];
  const who = [
    r.reportedByName && `Dilaporkan ${r.reportedByName}`,
    r.confirmations && `${r.confirmations} mahasiswa mengonfirmasi`,
    r.mine.confirmed && 'termasuk kamu',
  ].filter(Boolean);
  const actions = manage
    ? `${r.verified ? '' : `<button type="button" class="btn primary sm" data-verify="${esc(r.id)}">Verifikasi</button>`}<button type="button" class="btn ghost sm" data-report-edit="${esc(r.id)}">Ubah</button>`
    : r.verified || r.mine.reported || r.mine.confirmed
      ? ''
      : `<button type="button" class="btn secondary sm" data-confirm="${esc(r.id)}">${icon('check', 'i-sm')}Konfirmasi</button>`;
  return `<div class="stack-sm report">${withDate ? `<b>${esc(shortDateKey(r.meetingDate))}</b>` : ''}<div class="row wrap"><span class="pill ${tone}">Dosen ${esc(label.toLowerCase())}</span><span class="pill ${r.verified ? 't-safe' : 't-today'}">${r.verified ? 'Diverifikasi PJ' : 'Belum diverifikasi PJ'}</span></div>${r.note ? `<p>${esc(r.note)}</p>` : ''}<p class="small text-2">${esc(who.join(' · '))}</p>${actions ? `<div class="row wrap">${actions}</div>` : ''}</div>`;
}

function attendanceHTML() {
  const { today, report } = view.attendance;
  const day = new Date(`${today}T12:00:00Z`).getUTCDay() || 7;
  const meetings = view.course.meetings.filter((m) => m.dayOfWeek === day);
  const when = meetings.length
    ? meetings
        .map((m) =>
          [`${formatClock(m.startTime)}–${formatClock(m.endTime)}`, m.room].filter(Boolean).join(' · '),
        )
        .join('; ')
    : 'Tidak ada jadwal hari ini';
  const older = view.history.filter((r) => r.id !== report?.id);
  const body = report
    ? reportHTML(report)
    : meetings.length
      ? `<p class="text-2">Belum ada laporan kehadiran dosen.</p><div><button type="button" class="btn secondary" data-report>Lapor kehadiran</button></div>`
      : `<div><button type="button" class="btn ghost sm flush-l" data-report>Lapor untuk tanggal lain</button></div>`;
  return `<section class="card stack-sm" aria-labelledby="hMeet"><h2 id="hMeet">Pertemuan hari ini</h2><p class="small text-2">${esc(when)}</p>${body}${
    older.length
      ? `<details class="history"><summary>Riwayat kehadiran (${older.length})</summary>${older.map((r) => reportHTML(r, true)).join('')}</details>`
      : ''
  }</section>`;
}

// ---------- Feed ----------

const safeUrl = (u) => /^https:\/\//i.test(u);

function postHTML(p) {
  const a = p.assignment;
  const links = p.links.filter((l) => safeUrl(l.url));
  const due = a
    ? `<div class="row wrap">${pill({ dueAt: a.dueAt, status: a.task?.status ?? 'todo' }, tz())}<span class="small text-2">${esc(`Deadline ${shortDate(a.dueAt, tz())} · ${clock(a.dueAt, tz())}`)}</span>${a.task ? `<a class="btn ghost sm flush-l" href="#tasks?focus=${esc(a.task.id)}">Buka tugasku</a>` : ''}<button type="button" class="btn secondary sm" data-post-docs="${esc(p.id)}">${icon('book', 'i-sm')}Lampiran & panduan</button></div>`
    : '';
  const progress = a?.progress
    ? `<div class="stack-sm progress-box"><p class="small text-2">Progres ${a.progress.total} anggota</p>${progressHTML(a.progress)}</div>`
    : '';
  return `<article class="card stack-sm post" id="post-${esc(p.id)}" tabindex="-1"><div class="row"><span class="row wrap grow"><span class="pill ${a ? 't-accent' : 't-info'}">${a ? 'Penugasan' : 'Info'}</span>${p.pinned ? `<span class="small text-2 row pin">${icon('pin', 'i-sm')}Disematkan</span>` : ''}</span>${p.canEdit ? menuBtn('data-post-menu', p.id, `Aksi ${p.title}`) : ''}</div>
<h3>${esc(p.title)}</h3>${due}<p class="pre">${esc(p.body)}</p>${links.length ? `<div class="row wrap">${links.map((l) => `<a class="btn secondary sm" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${icon('link', 'i-sm')}${esc(l.label)}</a>`).join('')}</div>` : ''}${progress}<p class="small text-2">${esc([p.authorName ?? 'Akun dihapus', formatDateTime(p.createdAt, tz())].join(' · '))}</p></article>`;
}

function feedHTML() {
  const { posts, nextBefore, course } = view;
  const add = course.canManage
    ? `<div class="row wrap"><button type="button" class="btn secondary sm" data-post-new="info">Buat info</button><button type="button" class="btn primary sm" data-post-new="assignment">Buat penugasan</button></div>`
    : '';
  return `<section aria-labelledby="hFeed"><div class="sec-head wrap"><h2 id="hFeed">Info & penugasan</h2>${add}</div><div class="stack">${
    posts.length
      ? posts.map(postHTML).join('')
      : `<div class="card">${emptyHTML('Belum ada posting', course.canManage ? 'Bagikan info atau buat penugasan. Penugasan otomatis masuk ke daftar Tugas semua anggota.' : 'Info dan penugasan dari PJ akan muncul di sini.')}</div>`
  }${nextBefore ? actionBtn('Muat yang lebih lama', 'data-more', 'secondary') : ''}</div></section>`;
}

// ---------- Halaman ----------

function draw() {
  const { class: cls, course } = view;
  const facts = [
    course.code,
    course.lecturer,
    `Pertemuan ke-${cls.currentMeeting ?? 1} dari ${cls.totalMeetings ?? 16}`,
  ];
  const pjsHTML = course.pjs.length
    ? `<div class="row wrap small text-2"><span>PJ:</span>${course.pjs
        .map(
          (p) =>
            `<span class="row"><b>${esc(p.name)}</b>${p.whatsapp ? `<a class="btn ghost sm" href="https://wa.me/${esc(p.whatsapp)}" target="_blank" rel="noopener noreferrer">${icon('chat', 'i-sm')}WA</a>` : ''}</span>`,
        )
        .join('')}</div>`
    : '<p class="small text-2">Belum ada PJ</p>';
  const modePill = `<span class="pill ${course.mode === 'online' ? 't-info' : 't-done'}">${course.mode === 'online' ? 'Kelas Online' : 'Kelas Offline'}</span>`;
  const meetBtn =
    course.meetUrl && safeUrl(course.meetUrl)
      ? `<a class="btn ${course.mode === 'online' ? 'primary' : 'secondary'} sm" href="${esc(course.meetUrl)}" target="_blank" rel="noopener noreferrer">${icon('link', 'i-sm')}Gabung Google Meet</a>`
      : '';
  const cfgBtn = course.canManage
    ? `<button type="button" class="btn secondary sm" data-open-course-cfg>${icon('settings', 'i-sm')}Mode, GMeet & Bobot</button>`
    : '';
  const box = $('#courseBody');
  box.innerHTML = `<div class="stack-sm"><div>${backBtn('data-back-class', cls.name)}</div><div class="row wrap"><h2 class="display grow">${esc(course.name)}</h2>${modePill}</div><p class="text-2">${esc(facts.filter(Boolean).join(' · '))}</p>${pjsHTML}${course.meetings.length ? `<p class="small text-2">${esc(course.meetings.map(meetingText).join('; '))}</p>` : ''}${meetBtn || cfgBtn ? `<div class="row wrap">${meetBtn}${cfgBtn}</div>` : ''}</div>
<div class="cols course-cols section">${attendanceHTML()}${feedHTML()}</div>
<div id="courseAcademics" class="section"></div>`;
  sizeBars(box);
  mountCourseAcademics($('#courseAcademics'), {
    basePath: base(),
    cls,
    course,
    tz: tz(),
    onCourseChanged: reload,
  });
}

export async function renderCourse(params) {
  const classId = params.get('kelas') ?? '';
  const id = params.get('id') ?? '';
  const box = $('#courseBody');
  if (view?.course.id !== id) box.innerHTML = loadingHTML('Memuat mata kuliah…');
  try {
    const path = `/classes/${enc(classId)}/courses/${enc(id)}`;
    const [main, { reports }] = await Promise.all([get(path), get(`${path}/attendance?limit=10`)]);
    view = { ...main, history: reports };
    draw();
    const target = params.get('post') && document.getElementById(`post-${params.get('post')}`);
    if (target) {
      target.scrollIntoView({ block: 'center' });
      target.focus({ preventScroll: true });
    }
  } catch (err) {
    view = null;
    box.innerHTML =
      err.status === 404
        ? `<div class="card">${emptyHTML('Mata kuliah tidak ditemukan', 'Mungkin sudah dihapus atau kamu bukan anggota kelasnya lagi.', '<a class="btn secondary" href="#kelas">Semua kelas</a>')}</div>`
        : errorHTML(err.message);
  }
}

async function act(fn, message) {
  try {
    await fn();
    toast(message);
  } catch (err) {
    toast(err.message, 5000);
  }
  await reload();
}

async function loadMore(btn) {
  btn.disabled = true;
  try {
    const next = await get(`${base()}?before=${enc(view.nextBefore)}`);
    view = { ...view, posts: [...view.posts, ...next.posts], nextBefore: next.nextBefore };
    draw();
  } catch (err) {
    toast(err.message);
    btn.disabled = false;
  }
}

function postMenu(btn, id) {
  const p = view.posts.find((x) => x.id === id);
  openMenu(btn, [
    { label: 'Ubah', icon: 'pencil', run: () => openPostForm(base(), p.kind, p, reload) },
    {
      label: 'Hapus',
      icon: 'trash-2',
      danger: true,
      run: async () => {
        const ok = await confirmDialog({
          title: 'Hapus posting ini?',
          message: p.assignment
            ? 'Tugas turunannya ikut terhapus dari daftar semua anggota.'
            : `"${p.title}" akan dihapus untuk semua anggota.`,
        });
        if (!ok) return;
        await act(async () => {
          await remove(`${base()}/posts/${enc(id)}`);
          if (p.assignment) emit('tasks:changed');
        }, 'Posting dihapus.');
      },
    },
  ]);
}

const allReports = () => [view.attendance.report, ...view.history].filter(Boolean);

$('#page-matkul').addEventListener('click', (e) => {
  const on = (attr) => e.target.closest(`[data-${attr}]`);
  if (on('retry')) return reload();
  if (!view) return;
  if (on('back-class')) return navigate('kelas-detail', { id: view.class.id, tab: 'matkul' });
  if (on('open-course-cfg')) return openCourseSettingsForm(base(), view.course, reload);
  const more = on('more');
  if (more) return loadMore(more);
  const add = on('post-new');
  if (add) return openPostForm(base(), add.dataset.postNew, null, reload);
  const postDocs = on('post-docs');
  if (postDocs) {
    const p = view.posts.find((x) => x.id === postDocs.dataset.postDocs);
    if (!p?.assignment) return;
    $('#sheetTitle').textContent = p.title;
    const box = document.createElement('div');
    $('#sheetBody').replaceChildren(box);
    mountTaskDocs(box, {
      basePath: `${base()}/posts/${enc(p.id)}`,
      canManage: view.course.canManage,
      isClass: true,
    });
    return openModal($('#sheet'));
  }
  const menu = on('post-menu');
  if (menu) return postMenu(menu, menu.dataset.postMenu);
  const edit = on('report-edit');
  if (edit || on('report')) {
    const report = edit && allReports().find((r) => r.id === edit.dataset.reportEdit);
    return openAttendanceForm(base(), {
      today: view.attendance.today,
      report,
      canManage: view.course.canManage,
      done: reload,
    });
  }
  const confirm = on('confirm');
  if (confirm)
    return act(
      () => post(`${base()}/attendance/${enc(confirm.dataset.confirm)}/confirm`),
      'Terima kasih, konfirmasimu tercatat.',
    );
  const verify = on('verify');
  if (verify)
    return act(
      () => post(`${base()}/attendance/${enc(verify.dataset.verify)}/verify`),
      'Kehadiran diverifikasi. Semua anggota diberi tahu.',
    );
});
