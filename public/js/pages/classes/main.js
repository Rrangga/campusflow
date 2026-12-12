/** Halaman Kelas: daftar kelas saya dan detail kelas (Info, Mata kuliah, Anggota, Pengaturan). */
import { get, patch, post, remove } from '../../api.js';
import { navigate } from '../../router.js';
import { state } from '../../state.js';
import { confirmDialog } from '../../ui/confirm.js';
import { backBtn, menuBtn } from '../../ui/data.js';
import { actionBtn, emptyHTML, errorHTML, loadingHTML } from '../../ui/feedback.js';
import { icon } from '../../ui/icon.js';
import { openMenu } from '../../ui/menu.js';
import { $, courseUrl, emit, esc, initials, toast } from '../../utils.js';
import { applyColors } from '../dashboard.js';
import { campusLine, classUrl, meetingText } from './common.js';
import { openClassForm, openCodeForm, openCourseForm, openDeleteClass, openPjForm } from './forms.js';
import { bindShare, shareHTML } from './share.js';

const enc = encodeURIComponent;
const chevron = icon('chevron-right', 'i-sm');
const people = (n) => `${n} anggota`;

// ---------- Daftar ----------

function classRow(c) {
  const meta = `<small>${esc([c.role === 'kosma' ? 'Kosma' : 'Anggota', people(c.memberCount), campusLine(c)].join(' · '))}</small>`;
  if (c.status === 'pending')
    return `<div class="set-row"><span><b>${esc(c.name)}</b><small>${esc(campusLine(c))}</small></span><span class="pill t-today">Menunggu persetujuan</span>${menuBtn('data-pending', c.id, `Aksi ${c.name}`)}</div>`;
  return `<a class="set-row" href="${classUrl(c.id)}"><span class="grow"><b>${esc(c.name)}</b>${meta}</span>${c.pendingCount ? `<span class="pill t-today">${c.pendingCount} permintaan</span>` : ''}${chevron}</a>`;
}

const created = (cls) => navigate('kelas-detail', { id: cls.id });
const openCreate = () => openClassForm(null, created);
const openJoin = () => openCodeForm((code) => (location.hash = `#join/${code}`));

export async function renderClasses(params) {
  const box = $('#classList');
  if (!box.childElementCount) box.innerHTML = loadingHTML('Memuat kelas…');
  if (params.get('buat')) {
    history.replaceState(null, '', '#kelas');
    openCreate();
  }
  try {
    const { classes } = await get('/classes');
    $('#classActions').hidden = !classes.length;
    box.innerHTML = classes.length
      ? `<div class="card flush">${classes.map(classRow).join('')}</div>`
      : `<div class="card">${emptyHTML(
          'Belum ada kelas',
          'Kosma membuat kelas lalu membagikan tautannya. Tugas, jadwal, dan info dari PJ langsung muncul di akunmu.',
          `<div class="row wrap">${actionBtn('Buat kelas', 'data-class-new')}${actionBtn('Gabung dengan kode', 'data-class-join', 'secondary')}<a class="btn ghost" href="#dashboard">Pakai sendiri</a></div>`,
        )}</div>`;
  } catch (err) {
    box.innerHTML = errorHTML(err.message);
  }
}

// ---------- Detail ----------

const TABS = [
  ['info', 'Info'],
  ['matkul', 'Mata kuliah'],
  ['anggota', 'Anggota'],
  ['pengaturan', 'Pengaturan'],
];
let current = null;
let members = null;

const detailBox = () => $('#classDetail');
const reload = () => renderClassDetail(new URLSearchParams(location.hash.split('?')[1]));

function infoTab(c) {
  const about = c.description
    ? `<section class="card"><h2>Tentang kelas</h2><p class="pre text-2">${esc(c.description)}</p></section>`
    : '';
  const hint =
    c.role === 'kosma'
      ? ''
      : `<section class="card stack-sm"><h2>Di kelas ini</h2><p class="text-2">Penugasan dari PJ otomatis masuk ke daftar Tugas, dan jadwal kuliah kelas muncul di Kalender.</p><div><a class="btn secondary" href="${classUrl(c.id, 'matkul')}">Lihat mata kuliah</a></div></section>`;
  return `<div class="stack">${about}${hint}${c.role === 'kosma' ? shareHTML(c) : ''}</div>`;
}

function courseRow(c, course) {
  const when = course.meetings.map(meetingText).join('; ');
  const pj = course.pjs.length ? `PJ: ${course.pjs.map((p) => p.name).join(', ')}` : 'Belum ada PJ';
  return `<div class="set-row"><a class="row-link" href="${courseUrl(c.id, course.id)}"><span class="dot" data-color="${esc(course.color)}"></span><span class="grow"><b>${esc(course.name)}</b><small>${esc([course.lecturer, when].filter(Boolean).join(' · ') || 'Belum ada jadwal')}</small><small>${esc(pj)}</small></span>${course.archived ? '<span class="pill t-done">Diarsipkan</span>' : ''}${course.isPj ? '<span class="pill t-accent">PJ</span>' : ''}</a>${c.role === 'kosma' ? menuBtn('data-course-menu', course.id, `Aksi ${course.name}`) : chevron}</div>`;
}

function coursesTab(c) {
  const kosma = c.role === 'kosma';
  if (!c.courses.length)
    return `<div class="card">${emptyHTML('Belum ada mata kuliah', kosma ? 'Tambahkan mata kuliah dan jadwalnya, lalu tunjuk PJ.' : 'Kosma belum menambahkan mata kuliah.', kosma ? actionBtn('Tambah mata kuliah', 'data-course-new') : '')}</div>`;
  return `<div class="sec-head"><p class="small text-2">${c.courses.length} mata kuliah</p>${kosma ? `<button type="button" class="btn primary sm" data-course-new>${icon('plus', 'i-sm')}Tambah mata kuliah</button>` : ''}</div><div class="card flush">${c.courses.map((x) => courseRow(c, x)).join('')}</div>`;
}

function memberRow(m, kosma) {
  const me = m.id === state.user.id;
  return `<div class="set-row"><span class="avatar" aria-hidden="true">${esc(initials(m.name))}</span><span class="grow"><b>${esc(m.name)}${me ? ' (kamu)' : ''}</b>${kosma ? `<small>${esc(m.nim ? `NIM ${m.nim}` : 'Belum ada NIM')}</small>` : ''}</span>${m.role === 'kosma' ? '<span class="pill t-accent">Kosma</span>' : kosma ? menuBtn('data-member-menu', m.id, `Aksi ${m.name}`) : ''}</div>`;
}

async function membersTab(c) {
  members = await get(`/classes/${enc(c.id)}/members`);
  const kosma = c.role === 'kosma';
  const pending = members.pending?.length
    ? `<section><div class="sec-head"><h2>Menunggu persetujuan</h2></div><div class="card flush">${members.pending
        .map(
          (m) =>
            `<div class="set-row"><span class="grow"><b>${esc(m.name)}</b><small>${esc(m.nim ? `NIM ${m.nim}` : 'Belum ada NIM')}</small></span><button type="button" class="btn ghost sm" data-reject="${esc(m.id)}" aria-label="${esc(`Tolak ${m.name}`)}">Tolak</button><button type="button" class="btn primary sm" data-approve="${esc(m.id)}" aria-label="${esc(`Setujui ${m.name}`)}">Setujui</button></div>`,
        )
        .join('')}</div></section>`
    : '';
  return `<div class="stack">${pending}<section><div class="sec-head"><h2>${people(members.members.length)}</h2></div><div class="card flush">${members.members.map((m) => memberRow(m, kosma)).join('')}</div></section></div>`;
}

const settingsTab = (c) =>
  c.role === 'kosma'
    ? `<div class="stack"><section class="card stack-sm"><h2>Data kelas</h2><p class="text-2">Nama, kampus, deskripsi, dan cara bergabung.</p><div><button type="button" class="btn secondary" data-class-edit>${icon('pencil', 'i-sm')}Ubah kelas</button></div></section><section class="card stack-sm"><h2>Pindahkan peran kosma</h2><p class="text-2">Buka tab Anggota, pilih nama, lalu Jadikan kosma. Setelah itu kamu menjadi anggota biasa dan bisa keluar dari kelas.</p><div><a class="btn secondary" href="${classUrl(c.id, 'anggota')}">Buka Anggota</a></div></section><section class="card stack-sm"><h2>Hapus kelas</h2><p class="text-2">Menghapus kelas beserta tugas turunannya untuk semua anggota.</p><div><button type="button" class="btn danger" data-class-delete>Hapus kelas</button></div></section></div>`
    : `<section class="card stack-sm"><h2>Keluar dari kelas</h2><p class="text-2">Tugas dan jadwal dari kelas ini hilang dari akunmu. Tugas pribadimu tetap ada.</p><div><button type="button" class="btn danger" data-class-leave>Keluar dari kelas</button></div></section>`;

const RENDER = { info: infoTab, matkul: coursesTab, anggota: membersTab, pengaturan: settingsTab };

export async function renderClassDetail(params) {
  const id = params.get('id') ?? '';
  const tab = params.get('tab') in RENDER ? params.get('tab') : 'info';
  const box = detailBox();
  if (current?.id !== id) box.innerHTML = loadingHTML('Memuat kelas…');
  try {
    const cls = (await get(`/classes/${enc(id)}`)).class;
    current = cls;
    const body = await RENDER[tab](cls);
    if (current !== cls) return;
    const badge = cls.pendingCount ? ` <span class="count">${cls.pendingCount}</span>` : '';
    box.innerHTML = `<div class="stack-sm">${`<div>${backBtn('data-back-classes', 'Semua kelas')}</div>`}<div class="row"><h2 class="display grow">${esc(cls.name)}</h2><span class="pill ${cls.role === 'kosma' ? 't-accent' : 't-info'}">${cls.role === 'kosma' ? 'Kosma' : 'Anggota'}</span></div><p class="text-2">${esc([campusLine(cls), cls.faculty, people(cls.memberCount)].join(' · '))}</p></div>
<div class="seg section fit" role="group" aria-label="Bagian kelas">${TABS.map(([k, t]) => `<button type="button" data-tab="${k}" aria-pressed="${k === tab}">${t}${k === 'anggota' ? badge : ''}</button>`).join('')}</div><div>${body}</div>`;
    applyColors(box);
    if (tab === 'info' && cls.role === 'kosma') bindShare(box, cls, reload);
  } catch (err) {
    current = null;
    box.innerHTML =
      err.status === 404
        ? `<div class="card">${emptyHTML('Kelas tidak ditemukan', 'Mungkin kelas ini sudah dihapus atau kamu bukan anggotanya lagi.', '<a class="btn secondary" href="#kelas">Semua kelas</a>')}</div>`
        : errorHTML(err.message);
  }
}

/** Jalankan aksi lalu muat ulang; tampilkan pesan galat dari server. */
async function act(fn, message) {
  try {
    await fn();
    if (message) toast(message);
  } catch (err) {
    toast(err.message, 5000);
  }
  await reload();
}

const memberPath = (id) => `/classes/${enc(current.id)}/members/${enc(id)}`;

function memberMenu(btn, id) {
  const { name } = members.members.find((m) => m.id === id);
  openMenu(btn, [
    {
      label: 'Jadikan kosma',
      icon: 'shield',
      run: async () => {
        const ok = await confirmDialog({
          title: `Jadikan ${name} kosma?`,
          message: 'Semua pengaturan kelas berpindah ke anggota ini dan kamu menjadi anggota biasa.',
          confirmLabel: 'Jadikan kosma',
          tone: 'primary',
        });
        if (ok) await act(() => patch(memberPath(id), { action: 'make_kosma' }), 'Peran kosma dipindahkan.');
      },
    },
    {
      label: 'Keluarkan dari kelas',
      icon: 'log-out',
      danger: true,
      run: async () => {
        const ok = await confirmDialog({
          title: `Keluarkan ${name}?`,
          message:
            'Tugas dari kelas ini hilang dari akunnya. Kodenya masih berlaku sampai kamu menggantinya.',
          confirmLabel: 'Keluarkan',
        });
        if (ok) await act(() => remove(memberPath(id)), 'Anggota dikeluarkan.');
      },
    },
  ]);
}

function courseMenu(btn, id) {
  const cls = current;
  const course = cls.courses.find((c) => c.id === id);
  const path = `/classes/${enc(cls.id)}/courses/${enc(id)}`;
  openMenu(btn, [
    { label: 'Ubah', icon: 'pencil', run: () => openCourseForm(cls.id, course, reload) },
    {
      label: 'Atur PJ',
      icon: 'users',
      run: async () => {
        try {
          const list = await get(`/classes/${enc(cls.id)}/members`);
          openPjForm(cls.id, course, list.members, reload);
        } catch (err) {
          toast(err.message);
        }
      },
    },
    {
      label: course.archived ? 'Aktifkan lagi' : 'Arsipkan',
      icon: 'book',
      run: () =>
        act(async () => {
          await patch(path, { archived: !course.archived });
          emit('schedule:changed');
        }),
    },
    {
      label: 'Hapus',
      icon: 'trash-2',
      danger: true,
      run: async () => {
        const ok = await confirmDialog({
          title: `Hapus ${course.name}?`,
          message: 'Posting, laporan kehadiran, dan tugas turunannya ikut terhapus untuk semua anggota.',
        });
        if (!ok) return;
        await act(async () => {
          await remove(path);
          emit('tasks:changed');
          emit('schedule:changed');
        }, 'Mata kuliah dihapus.');
      },
    },
  ]);
}

async function leave(id, { title, message, confirmLabel, done }) {
  if (!(await confirmDialog({ title, message, confirmLabel }))) return;
  try {
    await post(`/classes/${enc(id)}/leave`);
    toast(done);
    emit('tasks:changed');
    emit('schedule:changed');
    navigate('kelas');
  } catch (err) {
    toast(err.message, 5000);
  }
}

$('#page-kelas').addEventListener('click', (e) => {
  if (e.target.closest('[data-class-new]')) openCreate();
  else if (e.target.closest('[data-class-join]')) openJoin();
  else if (e.target.closest('[data-retry]')) renderClasses(new URLSearchParams());
  const pending = e.target.closest('[data-pending]');
  if (pending)
    openMenu(pending, [
      {
        label: 'Batalkan permintaan',
        icon: 'x',
        danger: true,
        run: () =>
          leave(pending.dataset.pending, {
            title: 'Batalkan permintaan gabung?',
            message: 'Kamu bisa meminta lagi dengan kode yang sama.',
            confirmLabel: 'Batalkan permintaan',
            done: 'Permintaan dibatalkan.',
          }),
      },
    ]);
});

$('#page-kelas-detail').addEventListener('click', (e) => {
  const on = (attr) => e.target.closest(`[data-${attr}]`);
  const tab = on('tab');
  if (tab) return navigate('kelas-detail', { id: current.id, tab: tab.dataset.tab });
  if (on('back-classes')) return navigate('kelas');
  if (on('retry')) return reload();
  if (on('course-new')) return openCourseForm(current.id, null, reload);
  if (on('class-edit')) return openClassForm(current, reload);
  if (on('class-delete')) return openDeleteClass(current, () => navigate('kelas'));
  if (on('class-leave'))
    return leave(current.id, {
      title: `Keluar dari ${current.name}?`,
      message: 'Tugas dan jadwal dari kelas ini hilang dari akunmu.',
      confirmLabel: 'Keluar dari kelas',
      done: 'Kamu keluar dari kelas.',
    });
  const course = on('course-menu');
  if (course) return courseMenu(course, course.dataset.courseMenu);
  const member = on('member-menu');
  if (member) return memberMenu(member, member.dataset.memberMenu);
  const approve = on('approve');
  if (approve)
    return act(() => patch(memberPath(approve.dataset.approve), { action: 'approve' }), 'Anggota disetujui.');
  const reject = on('reject');
  if (reject) return act(() => remove(memberPath(reject.dataset.reject)), 'Permintaan ditolak.');
});
