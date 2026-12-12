import { get, patch, post } from '../../api.js';
import { confirmDialog } from '../../ui/confirm.js';
import { state } from '../../state.js';
import { menuBtn, pagerHTML, syncPager, tableHTML } from '../../ui/data.js';
import { emptyHTML, errorHTML, loadingHTML } from '../../ui/feedback.js';
import { icon } from '../../ui/icon.js';
import { openMenu } from '../../ui/menu.js';
import { $, debounce, esc, on, toast } from '../../utils.js';
import { registerAdminTab } from './index.js';

const filters = { q: '', classGroup: '', studyProgram: '', role: '', page: 1 };
let users = [];
let built = false;
let loadSeq = 0;

function option(value, label, selected) {
  return `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;
}

async function buildShell() {
  const box = $('#adminUsers');
  box.innerHTML = `<div class="page-head"><p>Kelola peran dan status akun. Tugas pribadi mahasiswa tidak terlihat oleh admin.</p></div>
    <form class="filters" id="userFilters" role="search" novalidate>
      <div class="control lead">${icon('search')}<label for="userQ" class="sr-only">Cari pengguna</label><input id="userQ" name="q" type="search" maxlength="100" autocomplete="off" placeholder="Nama, NIM, atau email"></div>
      <label for="userClass" class="sr-only">Kelas</label><select id="userClass" name="classGroup"><option value="">Semua kelas</option></select>
      <label for="userProgram" class="sr-only">Program studi</label><select id="userProgram" name="studyProgram"><option value="">Semua prodi</option></select>
      <label for="userRole" class="sr-only">Peran</label><select id="userRole" name="role">${option('', 'Semua peran')}${option('student', 'Mahasiswa')}${option('admin', 'Admin')}</select>
    </form>
    <p class="small text-2" id="userCount" aria-live="polite"></p>
    <div id="userTable"></div>${pagerHTML('userPager', 'Halaman daftar pengguna')}`;
  built = true;
  try {
    const opts = await get('/admin/options');
    $('#userClass').insertAdjacentHTML('beforeend', opts.classGroups.map((v) => option(v, v)).join(''));
    $('#userProgram').insertAdjacentHTML('beforeend', opts.studyPrograms.map((v) => option(v, v)).join(''));
  } catch {
    /* filter kelas/prodi tetap bisa dipakai lewat pencarian */
  }
}

function rowHTML(u) {
  const self = u.id === state.user?.id;
  return `<tr class="${u.isActive ? '' : 'is-off'}"><td>${esc(u.name)}${self ? ' (kamu)' : ''}<small>${esc(u.email)}</small></td><td data-label="NIM">${esc(u.nim)}</td><td data-label="Kelas">${esc(u.classGroup || '–')}</td><td data-label="Prodi">${esc(u.studyProgram || '–')}</td><td><span class="pill ${u.role === 'admin' ? 't-accent' : 't-done'}">${u.role === 'admin' ? 'Admin' : 'Mahasiswa'}</span> <span class="pill ${u.isActive ? 't-safe' : 't-late'}">${u.isActive ? 'Aktif' : 'Nonaktif'}</span></td><td class="t-act">${self ? '' : menuBtn('data-user', u.id, `Opsi ${u.name}`)}</td></tr>`;
}

async function load() {
  const seq = ++loadSeq;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(filters))
    if (v !== '' && !(k === 'page' && v === 1)) qs.set(k, String(v));
  const table = $('#userTable');
  table.innerHTML = loadingHTML('Memuat pengguna…');
  try {
    const res = await get(`/admin/users${qs.size ? `?${qs}` : ''}`);
    if (seq !== loadSeq) return;
    users = res.items;
    const pages = Math.max(1, Math.ceil(res.total / res.pageSize));
    if (filters.page > pages && res.total) {
      filters.page = pages;
      return load();
    }
    $('#userCount').textContent = `${res.total} pengguna ditemukan`;
    table.innerHTML = users.length
      ? tableHTML(['Nama', 'NIM', 'Kelas', 'Prodi', 'Peran dan status', ''], users.map(rowHTML))
      : emptyHTML('Tidak ada yang cocok', 'Ubah kata kunci atau filter.');
    syncPager('userPager', filters.page, pages);
  } catch (err) {
    if (seq !== loadSeq) return;
    $('#userCount').textContent = '';
    table.innerHTML = errorHTML(err.message || 'Gagal memuat pengguna.');
  }
}

const ACTIONS = {
  'role:admin': (u) => ({
    title: 'Jadikan admin?',
    message: `${u.name} akan bisa membuka dashboard admin: mengirim penugasan, mengelola formulir, dan mengatur pengguna.`,
    confirmLabel: 'Jadikan admin',
    done: `${u.name} sekarang admin.`,
  }),
  'role:student': (u) => ({
    title: 'Cabut akses admin?',
    message: `${u.name} kembali menjadi mahasiswa dan tidak bisa membuka dashboard admin lagi.`,
    confirmLabel: 'Cabut admin',
    done: `Akses admin ${u.name} dicabut.`,
  }),
  'active:false': (u) => ({
    title: 'Nonaktifkan akun?',
    message: `${u.name} akan langsung keluar dari semua perangkat dan tidak bisa masuk sampai diaktifkan lagi. Datanya tidak dihapus.`,
    confirmLabel: 'Nonaktifkan',
    done: `Akun ${u.name} dinonaktifkan.`,
  }),
  'active:true': (u) => ({
    title: 'Aktifkan akun?',
    message: `${u.name} bisa masuk kembali ke CampusFlow.`,
    confirmLabel: 'Aktifkan',
    done: `Akun ${u.name} diaktifkan.`,
  }),
};

async function act(u, key) {
  const copy = ACTIONS[key](u);
  if (!(await confirmDialog(copy))) return;
  const [field, value] = key.split(':');
  try {
    await patch(
      `/admin/users/${encodeURIComponent(u.id)}`,
      field === 'role' ? { role: value } : { isActive: value === 'true' },
    );
    toast(copy.done);
    await load();
  } catch (err) {
    toast(err.message);
  }
}

/** Tautan hanya ditampilkan sekali; admin yang menyampaikannya ke mahasiswa. */
async function makeResetLink(u) {
  const ok = await confirmDialog({
    title: 'Buat tautan reset password?',
    message: `Pastikan yang meminta benar ${u.name} (NIM ${u.nim}). Siapa pun yang memegang tautannya bisa mengganti password akun ini. Tautan lama, kalau ada, tidak berlaku lagi.`,
    confirmLabel: 'Buat tautan',
    tone: 'primary',
  });
  if (!ok) return;
  try {
    const { url } = await post(`/admin/users/${encodeURIComponent(u.id)}/reset-link`);
    const copy = await confirmDialog({
      title: 'Tautan siap dikirim',
      message: `Kirim langsung ke ${u.name}. Berlaku 24 jam dan hanya sekali pakai.\n\n${url}`,
      confirmLabel: 'Salin tautan',
      tone: 'primary',
    });
    if (!copy) return;
    await navigator.clipboard.writeText(url).then(
      () => toast('Tautan disalin.'),
      () => toast('Browser menolak menyalin. Buat tautan lagi lalu salin manual.'),
    );
  } catch (err) {
    toast(err.message);
  }
}

function userMenu(btn) {
  const u = users.find((x) => x.id === btn.dataset.user);
  if (!u) return;
  const items = [];
  if (u.role === 'admin')
    items.push({ label: 'Cabut admin', icon: 'shield', danger: true, run: () => act(u, 'role:student') });
  else if (u.isActive)
    items.push({ label: 'Jadikan admin', icon: 'shield', run: () => act(u, 'role:admin') });
  if (u.isActive) items.push({ label: 'Buat tautan reset', icon: 'lock', run: () => makeResetLink(u) });
  items.push(
    u.isActive
      ? { label: 'Nonaktifkan', icon: 'lock', danger: true, run: () => act(u, 'active:false') }
      : { label: 'Aktifkan', icon: 'circle-check', run: () => act(u, 'active:true') },
  );
  openMenu(btn, items);
}

const onSearch = debounce(() => {
  filters.q = $('#userQ').value.trim();
  filters.page = 1;
  load();
}, 300);

/** Tab Pengguna. Filter disimpan selama sesi halaman. */
export async function renderUsers() {
  if (!built) await buildShell();
  $('#userQ').value = filters.q;
  $('#userClass').value = filters.classGroup;
  $('#userProgram').value = filters.studyProgram;
  $('#userRole').value = filters.role;
  load();
}

export function initUsers() {
  registerAdminTab('users', renderUsers);
  const box = $('#adminUsers');
  box.addEventListener('input', (e) => {
    if (e.target.id === 'userQ') onSearch();
  });
  box.addEventListener('change', (e) => {
    const map = { userClass: 'classGroup', userProgram: 'studyProgram', userRole: 'role' };
    const key = map[e.target.id];
    if (!key) return;
    filters[key] = e.target.value;
    filters.page = 1;
    load();
  });
  box.addEventListener('submit', (e) => e.preventDefault());
  box.addEventListener('click', (e) => {
    const step = e.target.closest('[data-page-step]');
    if (step) {
      filters.page = Math.max(1, filters.page + Number(step.dataset.pageStep));
      load();
      $('#adminUsers').scrollIntoView({ block: 'start' });
      return;
    }
    if (e.target.closest('[data-retry]')) return load();
    const btn = e.target.closest('[data-user]');
    if (btn) userMenu(btn);
  });
  // Logout → filter & opsi dibangun ulang agar akun berikutnya tidak mewarisinya.
  on('session:ended', () => {
    Object.assign(filters, { q: '', classGroup: '', studyProgram: '', role: '', page: 1 });
    users = [];
    built = false;
  });
}
