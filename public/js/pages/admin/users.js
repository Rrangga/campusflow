import { get, patch } from '../../api.js';
import { confirmDialog } from '../../ui/confirm.js';
import { state } from '../../state.js';
import { emptyHTML, errorHTML, loadingHTML } from '../../ui/feedback.js';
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
  box.innerHTML = `<div class="section-heading"><div><h2>Pengguna</h2><p class="muted">Kelola peran dan status akun. Admin tidak bisa melihat tugas pribadi mahasiswa.</p></div></div>
    <form class="panel user-filters" id="userFilters" role="search" novalidate>
      <div class="user-filter-search"><label for="userQ">Cari</label><input id="userQ" name="q" type="search" maxlength="100" autocomplete="off" placeholder="Nama, NIM, atau email"></div>
      <div><label for="userClass">Kelas</label><select id="userClass" name="classGroup"><option value="">Semua kelas</option></select></div>
      <div><label for="userProgram">Program studi</label><select id="userProgram" name="studyProgram"><option value="">Semua prodi</option></select></div>
      <div><label for="userRole">Peran</label><select id="userRole" name="role">${option('', 'Semua peran')}${option('student', 'Mahasiswa')}${option('admin', 'Admin')}</select></div>
    </form>
    <p class="muted user-count" id="userCount" aria-live="polite"></p>
    <div id="userTable"></div>
    <nav class="pager" id="userPager" aria-label="Halaman daftar pengguna" hidden><button type="button" class="btn ghost small" data-page-step="-1">‹ Sebelumnya</button><span id="userPageInfo"></span><button type="button" class="btn ghost small" data-page-step="1">Berikutnya ›</button></nav>`;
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
  const isAdmin = u.role === 'admin';
  const roleBtn = isAdmin
    ? `<button type="button" class="btn ghost small" data-user-role="student" data-user="${esc(u.id)}"${self ? ' disabled' : ''}>Cabut admin</button>`
    : `<button type="button" class="btn ghost small" data-user-role="admin" data-user="${esc(u.id)}"${u.isActive ? '' : ' disabled'}>Jadikan admin</button>`;
  const activeBtn = u.isActive
    ? `<button type="button" class="btn ghost small danger-text" data-user-active="false" data-user="${esc(u.id)}"${self ? ' disabled' : ''}>Nonaktifkan</button>`
    : `<button type="button" class="btn ghost small" data-user-active="true" data-user="${esc(u.id)}">Aktifkan</button>`;
  return `<tr class="${u.isActive ? '' : 'user-inactive'}">
    <td data-label="Nama"><b>${esc(u.name)}</b>${self ? ' <span class="muted">(kamu)</span>' : ''}<small class="user-email">${esc(u.email)}</small></td>
    <td data-label="NIM">${esc(u.nim)}</td>
    <td data-label="Kelas">${esc(u.classGroup || '—')}</td>
    <td data-label="Prodi">${esc(u.studyProgram || '—')}</td>
    <td data-label="Peran"><span class="role-tag role-${esc(u.role)}">${isAdmin ? 'Admin' : 'Mahasiswa'}</span></td>
    <td data-label="Status"><span class="status-chip ${u.isActive ? 'status-done' : 'status-off'}">${u.isActive ? 'Aktif' : 'Nonaktif'}</span></td>
    <td data-label="Aksi"><div class="user-actions">${roleBtn}${activeBtn}</div></td>
  </tr>`;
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
      ? `<div class="table-wrap user-table-wrap"><table class="data-table user-table"><thead><tr><th scope="col">Nama</th><th scope="col">NIM</th><th scope="col">Kelas</th><th scope="col">Prodi</th><th scope="col">Peran</th><th scope="col">Status</th><th scope="col"><span class="visually-hidden">Aksi</span></th></tr></thead><tbody>${users.map(rowHTML).join('')}</tbody></table></div>`
      : emptyHTML('Tidak ada pengguna yang cocok dengan filter.');
    $('#userPager').hidden = pages <= 1;
    $('#userPageInfo').textContent = `Halaman ${filters.page} dari ${pages}`;
    $('#userPager [data-page-step="-1"]').disabled = filters.page <= 1;
    $('#userPager [data-page-step="1"]').disabled = filters.page >= pages;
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

async function act(button) {
  const u = users.find((x) => x.id === button.dataset.user);
  if (!u) return;
  const key = button.dataset.userRole
    ? `role:${button.dataset.userRole}`
    : `active:${button.dataset.userActive}`;
  const copy = ACTIONS[key](u);
  if (!(await confirmDialog(copy))) return;
  const body = button.dataset.userRole
    ? { role: button.dataset.userRole }
    : { isActive: button.dataset.userActive === 'true' };
  button.disabled = true;
  try {
    await patch(`/admin/users/${encodeURIComponent(u.id)}`, body);
    toast(copy.done);
    await load();
  } catch (err) {
    toast(err.message);
    button.disabled = false;
  }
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
    if (btn) act(btn);
  });
  // Logout → filter & opsi dibangun ulang agar akun berikutnya tidak mewarisinya.
  on('session:ended', () => {
    Object.assign(filters, { q: '', classGroup: '', studyProgram: '', role: '', page: 1 });
    users = [];
    built = false;
  });
}
