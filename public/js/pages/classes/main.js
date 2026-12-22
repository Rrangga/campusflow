/** Halaman Kelas: daftar kelas saya dan detail kelas (Info, Mata kuliah, Anggota, Pengaturan). */
import { get, patch, post, putFile, remove } from '../../api.js';
import { navigate } from '../../router.js';
import { state } from '../../state.js';
import { confirmDialog } from '../../ui/confirm.js';
import { openImageCropper } from '../../ui/cropper.js';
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
const ROLE_LABEL = { kosma: 'Kosma', wakosma: 'Wakosma', member: 'Anggota' };
const isAdmin = (role) => role === 'kosma' || role === 'wakosma';

function avatarHTML(name, url, cls = '') {
  return `<span class="avatar${cls ? ` ${cls}` : ''}" aria-hidden="true">${url ? `<img class="avatar-img" src="${esc(url)}" alt="">` : esc(initials(name))}</span>`;
}

// ---------- Daftar ----------

function classRow(c) {
  const meta = `<small>${esc([ROLE_LABEL[c.role] ?? 'Anggota', people(c.memberCount), `Pertemuan ${c.currentMeeting ?? 1}/${c.totalMeetings ?? 16}`, campusLine(c)].join(' · '))}</small>`;
  const logo = avatarHTML(c.name, c.logoUrl);
  if (c.status === 'pending')
    return `<div class="set-row">${logo}<span><b>${esc(c.name)}</b><small>${esc(campusLine(c))}</small></span><span class="pill t-today">Menunggu persetujuan</span>${menuBtn('data-pending', c.id, `Aksi ${c.name}`)}</div>`;
  return `<a class="set-row" href="${classUrl(c.id)}">${logo}<span class="grow"><b>${esc(c.name)}</b>${meta}</span>${c.pendingCount ? `<span class="pill t-today">${c.pendingCount} permintaan</span>` : ''}${chevron}</a>`;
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

function semesterCard(c) {
  const pct = Math.min(100, Math.round(((c.currentMeeting ?? 1) / (c.totalMeetings ?? 16)) * 100));
  const end = c.semesterEndDate ? ` · Berakhir ${c.semesterEndDate}` : '';
  const stepBtns = isAdmin(c.role)
    ? `<div class="row wrap">${c.currentMeeting > 1 ? `<button type="button" class="btn ghost sm" data-step-meeting="-1">-1 Pertemuan</button>` : ''}${c.currentMeeting < c.totalMeetings ? `<button type="button" class="btn secondary sm" data-step-meeting="1">Pertemuan berikutnya (+1)</button>` : ''}<button type="button" class="btn ghost sm" data-class-edit>Atur semester</button></div>`
    : '';
  return `<section class="card stack-sm"><div class="row wrap"><h2 class="grow">Progres semester</h2><span class="pill t-accent">${esc(`Pertemuan ke-${c.currentMeeting ?? 1} dari ${c.totalMeetings ?? 16}`)}</span></div><p class="small text-2">${esc(`${pct}% perjalanan semester${end}`)}</p><div class="sem-bar" role="progressbar" aria-label="Progres semester" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span data-sem-pct="${pct}"></span></div>${stepBtns}</section>`;
}

function infoTab(c) {
  const about = c.description
    ? `<section class="card"><h2>Tentang kelas</h2><p class="pre text-2">${esc(c.description)}</p></section>`
    : '';
  const hint = isAdmin(c.role)
    ? ''
    : `<section class="card stack-sm"><h2>Di kelas ini</h2><p class="text-2">Penugasan dari PJ otomatis masuk ke daftar Tugas, dan jadwal kuliah kelas muncul di Kalender.</p><div><a class="btn secondary" href="${classUrl(c.id, 'matkul')}">Lihat mata kuliah</a></div></section>`;
  return `<div class="stack">${semesterCard(c)}${about}${hint}${isAdmin(c.role) ? shareHTML(c) : ''}</div>`;
}

function courseRow(c, course) {
  const when = course.meetings.map(meetingText).join('; ');
  const pj = course.pjs.length ? `PJ: ${course.pjs.map((p) => p.name).join(', ')}` : 'Belum ada PJ';
  const modePill = course.mode === 'online' ? '<span class="pill t-info">Online</span>' : '';
  return `<div class="set-row"><a class="row-link" href="${courseUrl(c.id, course.id)}"><span class="dot" data-color="${esc(course.color)}"></span><span class="grow"><b>${esc(course.name)}</b><small>${esc([course.lecturer, when].filter(Boolean).join(' · ') || 'Belum ada jadwal')}</small><small>${esc(pj)}</small></span>${modePill}${course.archived ? '<span class="pill t-done">Diarsipkan</span>' : ''}${course.isPj ? '<span class="pill t-accent">PJ</span>' : ''}</a>${isAdmin(c.role) ? menuBtn('data-course-menu', course.id, `Aksi ${course.name}`) : chevron}</div>`;
}

function coursesTab(c) {
  const admin = isAdmin(c.role);
  if (!c.courses.length)
    return `<div class="card">${emptyHTML('Belum ada mata kuliah', admin ? 'Tambahkan mata kuliah dan jadwalnya, lalu tunjuk PJ.' : 'Kosma belum menambahkan mata kuliah.', admin ? actionBtn('Tambah mata kuliah', 'data-course-new') : '')}</div>`;
  return `<div class="sec-head"><p class="small text-2">${c.courses.length} mata kuliah</p>${admin ? `<button type="button" class="btn primary sm" data-course-new>${icon('plus', 'i-sm')}Tambah mata kuliah</button>` : ''}</div><div class="card flush">${c.courses.map((x) => courseRow(c, x)).join('')}</div>`;
}

function memberRow(m, viewerRole) {
  const me = m.id === state.user.id;
  const admin = isAdmin(viewerRole);
  const roleBadge =
    m.role === 'kosma'
      ? '<span class="pill t-accent">Kosma</span>'
      : m.role === 'wakosma'
        ? '<span class="pill t-info">Wakosma</span>'
        : '';
  const pjBadges = (m.pjCourses ?? [])
    .map((cn) => `<span class="pill t-safe">${esc(`PJ ${cn}`)}</span>`)
    .join('');
  const waBtn = m.whatsapp
    ? `<a class="btn ghost sm" href="https://wa.me/${esc(m.whatsapp)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`Chat WhatsApp ${m.name}`)}">${icon('chat', 'i-sm')}WA</a>`
    : '';
  const canMenu =
    !me &&
    ((viewerRole === 'kosma' && m.role !== 'kosma') || (viewerRole === 'wakosma' && m.role === 'member'));
  return `<div class="set-row">${avatarHTML(m.name, m.avatarUrl)}<span class="grow stack-xs"><b>${esc(m.name)}${me ? ' (kamu)' : ''}</b>${admin ? `<small>${esc(m.nim ? `NIM ${m.nim}` : 'Belum ada NIM')}</small>` : ''}${roleBadge || pjBadges ? `<span class="row wrap">${roleBadge}${pjBadges}</span>` : ''}</span>${waBtn}${canMenu ? menuBtn('data-member-menu', m.id, `Aksi ${m.name}`) : ''}</div>`;
}

async function membersTab(c) {
  members = await get(`/classes/${enc(c.id)}/members`);
  const pending = members.pending?.length
    ? `<section><div class="sec-head"><h2>Menunggu persetujuan</h2></div><div class="card flush">${members.pending
        .map(
          (m) =>
            `<div class="set-row"><span class="grow"><b>${esc(m.name)}</b><small>${esc(m.nim ? `NIM ${m.nim}` : 'Belum ada NIM')}</small></span><button type="button" class="btn ghost sm" data-reject="${esc(m.id)}" aria-label="${esc(`Tolak ${m.name}`)}">Tolak</button><button type="button" class="btn primary sm" data-approve="${esc(m.id)}" aria-label="${esc(`Setujui ${m.name}`)}">Setujui</button></div>`,
        )
        .join('')}</div></section>`
    : '';
  return `<div class="stack">${pending}<section><div class="sec-head"><h2>${people(members.members.length)}</h2></div><div class="card flush">${members.members.map((m) => memberRow(m, c.role)).join('')}</div></section></div>`;
}

const settingsTab = (c) => {
  const admin = isAdmin(c.role);
  const logoCard = admin
    ? `<section class="card stack-sm"><h2>Logo kelas</h2><p class="text-2">Unggah gambar JPEG, PNG, atau WebP (maks. 2 MB) untuk kartu dan header kelas.</p><div class="row wrap">${avatarHTML(c.name, c.logoUrl, 'lg')}<label class="btn secondary sm doc-pick"><span>Unggah logo</span><input type="file" accept="image/jpeg,image/png,image/webp" data-class-logo-input></label>${c.logoUrl ? '<button type="button" class="btn ghost sm" data-class-logo-del>Hapus logo</button>' : ''}</div></section>`
    : '';
  if (c.role === 'kosma')
    return `<div class="stack">${logoCard}<section class="card stack-sm"><h2>Data kelas & semester</h2><p class="text-2">Nama, kampus, deskripsi, akhir semester, total pertemuan, checkpoint, dan cara bergabung.</p><div><button type="button" class="btn secondary" data-class-edit>${icon('pencil', 'i-sm')}Ubah kelas</button></div></section><section class="card stack-sm"><h2>Peran Kosma & Wakosma</h2><p class="text-2">Buka tab Anggota untuk mengangkat Wakosma atau memindahkan peran Kosma.</p><div><a class="btn secondary" href="${classUrl(c.id, 'anggota')}">Buka Anggota</a></div></section><section class="card stack-sm"><h2>Hapus kelas</h2><p class="text-2">Menghapus kelas beserta tugas turunannya untuk semua anggota.</p><div><button type="button" class="btn danger" data-class-delete>Hapus kelas</button></div></section></div>`;
  if (c.role === 'wakosma')
    return `<div class="stack">${logoCard}<section class="card stack-sm"><h2>Data kelas & semester</h2><p class="text-2">Ubah deskripsi, akhir semester, total pertemuan, dan checkpoint.</p><div><button type="button" class="btn secondary" data-class-edit>${icon('pencil', 'i-sm')}Ubah kelas</button></div></section><section class="card stack-sm"><h2>Keluar dari kelas</h2><p class="text-2">Tugas dan jadwal dari kelas ini hilang dari akunmu. Tugas pribadimu tetap ada.</p><div><button type="button" class="btn danger" data-class-leave>Keluar dari kelas</button></div></section></div>`;
  return `<section class="card stack-sm"><h2>Keluar dari kelas</h2><p class="text-2">Tugas dan jadwal dari kelas ini hilang dari akunmu. Tugas pribadimu tetap ada.</p><div><button type="button" class="btn danger" data-class-leave>Keluar dari kelas</button></div></section>`;
};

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
    const roleTone = cls.role === 'kosma' ? 't-accent' : cls.role === 'wakosma' ? 't-info' : 't-done';
    box.innerHTML = `<div class="stack-sm"><div>${backBtn('data-back-classes', 'Semua kelas')}</div><div class="row">${avatarHTML(cls.name, cls.logoUrl, 'lg')}<div class="grow"><div class="row wrap"><h2 class="display grow">${esc(cls.name)}</h2><span class="pill ${roleTone}">${esc(ROLE_LABEL[cls.role] ?? 'Anggota')}</span></div><p class="text-2">${esc([campusLine(cls), cls.faculty, people(cls.memberCount)].join(' · '))}</p></div></div></div>
<div class="seg section fit" role="group" aria-label="Bagian kelas">${TABS.map(([k, t]) => `<button type="button" data-tab="${k}" aria-pressed="${k === tab}">${t}${k === 'anggota' ? badge : ''}</button>`).join('')}</div><div>${body}</div>`;
    applyColors(box);
    box.querySelectorAll('[data-sem-pct]').forEach((el) => (el.style.width = `${el.dataset.semPct}%`));
    if (tab === 'info' && isAdmin(cls.role)) bindShare(box, cls, reload);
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
  const m = members.members.find((x) => x.id === id);
  const { name } = m;
  const items = [];
  if (current.role === 'kosma') {
    items.push({
      label: m.role === 'wakosma' ? 'Copot wakosma' : 'Jadikan wakosma',
      icon: 'users',
      run: () =>
        act(
          () => patch(memberPath(id), { action: m.role === 'wakosma' ? 'remove_wakosma' : 'make_wakosma' }),
          m.role === 'wakosma' ? 'Wakosma dicopot.' : `${name} sekarang menjadi Wakosma.`,
        ),
    });
    items.push({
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
    });
  }
  items.push({
    label: 'Keluarkan dari kelas',
    icon: 'log-out',
    danger: true,
    run: async () => {
      const ok = await confirmDialog({
        title: `Keluarkan ${name}?`,
        message: 'Tugas dari kelas ini hilang dari akunnya. Kodenya masih berlaku sampai kamu menggantinya.',
        confirmLabel: 'Keluarkan',
      });
      if (ok) await act(() => remove(memberPath(id)), 'Anggota dikeluarkan.');
    },
  });
  openMenu(btn, items);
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
  const step = on('step-meeting');
  if (step) {
    const next = Math.max(
      1,
      Math.min(current.totalMeetings, current.currentMeeting + Number(step.dataset.stepMeeting)),
    );
    return act(
      () => patch(`/classes/${enc(current.id)}`, { currentMeeting: next }),
      `Checkpoint: Pertemuan ke-${next}.`,
    );
  }
  if (on('class-logo-del')) {
    return act(() => remove(`/classes/${enc(current.id)}/logo`), 'Logo kelas dihapus.');
  }
});

$('#page-kelas-detail').addEventListener('change', async (e) => {
  const logoInput = e.target.closest('[data-class-logo-input]');
  if (!logoInput || !logoInput.files?.[0] || !current) return;
  const file = logoInput.files[0];
  logoInput.value = '';
  try {
    const cropped = await openImageCropper(file, { title: 'Atur logo kelas', fileName: 'logo-kelas' });
    if (!cropped) return;
    await act(() => putFile(`/classes/${enc(current.id)}/logo`, cropped), 'Logo kelas diperbarui.');
  } catch (err) {
    toast(err.message, 5000);
  }
});
