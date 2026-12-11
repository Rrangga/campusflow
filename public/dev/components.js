/* Katalog komponen (khusus dev). Data di bawah hanya contoh tampilan. */
import { confirmDialog } from '/js/ui/confirm.js';
import { emptyHTML, errorHTML, loadingHTML, actionBtn } from '/js/ui/feedback.js';
import { icon } from '/js/ui/icon.js';
import { openMenu } from '/js/ui/menu.js';
import { initModals, openModal } from '/js/ui/overlay.js';
import { taskRow } from '/js/ui/task-row.js';
import { $, toast } from '/js/utils.js';

const STATES = ['Awal', 'Sorot', 'Ditekan', 'Fokus', 'Nonaktif', 'Memuat', 'Galat'];
const SIM = ['', 'sim-hover', 'sim-active', 'sim-focus', '', '', 'is-error'];
const head = () => STATES.map((s) => `<p class="dev-state">${s}</p>`).join('');

const ICONS =
  'house list calendar clock user bell search plus chevron-right chevron-left chevron-down arrow-right ellipsis lock eye eye-off check x loader triangle-alert book moon sun log-in log-out settings shield file-down trash-2 pencil grip-vertical circle circle-check star4'.split(
    ' ',
  );
$('#icons').innerHTML = ICONS.map((n) => `<span title="${n}">${icon(n)}</span>`).join('');

const btnRow = (cls, label) =>
  STATES.map((_, i) => {
    const dis = i === 4 ? ' disabled' : '';
    const busy = i === 5 ? ' aria-busy="true" disabled' : '';
    const text = i === 5 ? 'Memuat…' : label;
    return `<button type="button" class="btn ${cls} ${SIM[i]}"${dis}${busy}>${text}</button>`;
  }).join('');
const iconRow = () =>
  STATES.map((_, i) => {
    if (i === 5) return '<span class="row"><span class="spin"></span>' + icon('plus') + '</span>';
    return `<button type="button" class="icon-btn ${SIM[i]}" aria-label="Tambah"${i === 4 ? ' disabled' : ''}>${icon('plus')}</button>`;
  }).join('');
$('#buttons').innerHTML =
  head() +
  btnRow('primary', 'Tambah tugas') +
  btnRow('secondary', 'Batal') +
  btnRow('ghost', 'Lihat semua') +
  btnRow('danger', 'Hapus') +
  iconRow();

let uid = 0;
const INPUTS = [
  ['Judul tugas', (id, a) => `<input id="${id}" placeholder="Misalnya, laporan praktikum"${a}>`, ''],
  [
    'Kata sandi',
    (id, a) =>
      `<input id="${id}" type="password" value="rahasia123"${a}><button type="button" class="icon-btn" aria-label="Tampilkan kata sandi">${icon('eye')}</button>`,
    'trail',
  ],
  ['Catatan', (id, a) => `<textarea id="${id}" rows="2" placeholder="Tambahkan catatan"${a}></textarea>`, ''],
  ['Mata kuliah', (id, a) => `<select id="${id}"${a}><option>Pilih mata kuliah</option></select>`, ''],
  [
    'Tanggal tenggat',
    (id, a) => `<input id="${id}" type="date" value="2026-12-10"${a}>${icon('calendar')}`,
    'trail',
  ],
  ['Pukul', (id, a) => `<input id="${id}" type="time" value="23:59"${a}>${icon('clock')}`, 'trail'],
  [
    'Pencarian',
    (id, a) => `${icon('search')}<input id="${id}" type="search" placeholder="Cari tugas"${a}>`,
    'lead',
  ],
];
$('#inputs').innerHTML =
  head() +
  INPUTS.map(([label, ctl, cls]) =>
    STATES.map((_, i) => {
      const id = `in${++uid}`;
      const a = [
        i === 4 ? ' disabled' : '',
        i === 6 ? ' aria-invalid="true"' : '',
        SIM[i] ? ` class="${SIM[i]}"` : '',
      ].join('');
      const ctrlCls = ['control', cls, i === 5 ? 'is-loading' : ''].filter(Boolean).join(' ');
      return `<div class="field"><label for="${id}">${label}</label><div class="${ctrlCls}">${ctl(id, a)}</div>${i === 6 ? '<small class="field-error">Periksa isian ini.</small>' : '<small class="hint">Boleh dikosongkan</small>'}</div>`;
    }).join(''),
  ).join('');

const NAV = [
  ['house', 'Beranda'],
  ['list', 'Tugas'],
  ['calendar', 'Kalender'],
  ['clock', 'Jadwal'],
  ['bell', 'Pengingat'],
  ['user', 'Profil'],
];
const bottom = NAV.filter((x) => x[1] !== 'Pengingat');
$('#nav').innerHTML =
  `<nav class="side-nav">${NAV.map(([i, l], n) => `<a href="#" class="nav-item"${n === 1 ? ' aria-current="page"' : ''}>${icon(i)}<span>${l}</span></a>`).join('')}</nav>` +
  `<nav class="bottom-nav dev-bottom">${bottom.map(([i, l], n) => `<a href="#" class="bottom-item"${n === 0 ? ' aria-current="page"' : ''}>${icon(i)}<span>${l}</span></a>`).join('')}</nav>`;

const now = Date.now();
const H = 3_600_000;
const D = 24 * H;
const base = {
  title: 'Laporan praktikum routing',
  course: 'Jaringan Komputer',
  priority: 'high',
  status: 'todo',
};
const SAMPLES = [
  { dueAt: now - 2 * D },
  { dueAt: now + 3 * H, priority: 'high' },
  { dueAt: now + D + 2 * H, priority: 'medium' },
  { dueAt: now + 3 * D, priority: 'medium' },
  { dueAt: now + D, status: 'done', priority: 'low' },
  { dueAt: now + 8 * D, priority: 'low' },
].map((s, i) => ({ ...base, ...s, id: `t${i}`, dueAt: new Date(s.dueAt).toISOString() }));
$('#pills').innerHTML = SAMPLES.map((t) => taskRow(t).match(/<span class="pill[^>]*>[^<]*<\/span>/)[0]).join(
  '',
);
$('#tasks').innerHTML = SAMPLES.map((t) => taskRow(t)).join('');
$('#tasksAdmin').innerHTML = SAMPLES.map((t) =>
  taskRow({ ...t, assignment: { createdByName: 'Bu Rina' } }),
).join('');

const sched = (state, tone, label, cls = '') =>
  `<div class="sched ${cls}"><span class="sched-time">08.00<small>09.40</small></span><span class="sched-bar"></span><span><span class="sched-name">Basis Data</span><span class="sched-meta">Gedung B · R.301 · Bu Rina</span></span><span class="pill ${tone}">${label}</span></div>`;
$('#sched').innerHTML =
  `<div class="card flush dev-pad">${sched('now', 't-safe', 'Berlangsung', 'is-now')}${sched('next', 't-info', 'Berikutnya')}${sched('done', 't-done', 'Selesai')}</div>`;
const notif = (unread) =>
  `<button type="button" class="notif${unread ? ' unread' : ''}"><span><b>Laporan routing dikumpulkan malam ini</b><span>Jaringan Komputer · Batas pukul 23.59.</span><small>2 jam lalu</small></span></button>`;
$('#notifs').innerHTML = `<div class="card dev-pad">${notif(true)}${notif(false)}</div>`;

$('#stats').innerHTML =
  `<div class="card stats"><div class="stat"><b class="num">8</b><span>Tugas aktif</span></div><div class="stat"><b class="num v-accent">2</b><span>Jatuh tempo hari ini</span></div><div class="stat"><b class="num v-late">1</b><span>Terlambat</span></div><div class="stat"><b class="num v-safe">5</b><span>Selesai minggu ini</span></div></div>
<div class="row"><div class="ring"><svg viewBox="0 0 72 72"><circle class="track" cx="36" cy="36" r="30"/><circle class="val" cx="36" cy="36" r="30" pathLength="100" stroke-dasharray="63 100"/></svg><b>63%</b></div><div class="grow"><p class="small">5 dari 8 selesai</p><div class="bar"><i id="demoBar"></i></div></div></div>`;
$('#demoBar').style.width = '63%';

const choiceRow = (kind, label) =>
  STATES.map((_, i) => {
    const dis = i === 4 ? ' disabled' : '';
    const chk = i === 2 ? ' checked' : '';
    const loading = i === 5 ? '<span class="spin"></span>' : '';
    const c = i === 6 ? ' is-error' : i === 1 ? ' sim-hover' : i === 3 ? ' sim-focus' : '';
    if (kind === 'chip' || kind === 'round')
      return `<button type="button" class="chip${kind === 'round' ? ' round' : ''}${c}" aria-pressed="${i === 2}"${dis}>${loading}${label}</button>`;
    const type = kind === 'radio' ? 'radio' : 'checkbox';
    return `<label class="choice${c}"><input type="${type}"${kind === 'switch' ? ' class="switch"' : ''} name="dev-${kind}-${i}"${chk}${dis}>${loading}${label}</label>`;
  }).join('');
$('#choices').innerHTML =
  head() +
  choiceRow('chip', 'Semua tugas') +
  choiceRow('round', 'Basis Data') +
  choiceRow('check', 'Centang') +
  choiceRow('radio', 'Pilihan tunggal') +
  choiceRow('switch', 'Sakelar');

$('#feedback').innerHTML = `
<div class="card">${emptyHTML('Belum ada tugas', 'Catat satu dulu, sisanya biar CampusFlow yang ingat.', actionBtn('Tambah tugas'))}</div>
${errorHTML('Coba muat ulang beberapa saat lagi.', 'Jadwal belum bisa dimuat')}
<div class="alert success"><div><b>Tugas disimpan</b><p>Kamu bisa menemukannya di daftar tugas.</p></div></div>
<div class="card"><h3>Memuat tugas</h3>${loadingHTML()}</div>
<div class="card"><h3>Seberapa padat minggu ini?</h3><div class="scale">${[1, 2, 3, 4, 5].map((n) => `<label><input class="sr-only" type="radio" name="dev-scale" value="${n}"${n === 3 ? ' checked' : ''}>${n}</label>`).join('')}</div><div class="scale-ends"><span>Ringan</span><span>Padat</span></div></div>
<div class="card"><nav class="pager" aria-label="Halaman"><button type="button">Sebelumnya</button><button type="button" aria-current="page">1</button><button type="button">2</button><button type="button">3</button><button type="button">Berikutnya</button></nav></div>
<div class="card"><div class="table-wrap"><table class="table cards"><thead><tr><th>Mata kuliah</th><th class="num">Tugas</th></tr></thead><tbody><tr><td data-label="Mata kuliah">Basis Data</td><td class="num" data-label="Tugas">3</td></tr><tr><td data-label="Mata kuliah">Jaringan Komputer</td><td class="num" data-label="Tugas">2</td></tr></tbody></table></div></div>
<div class="card"><div class="stackbar"><i class="sb-done dev-w50"></i><i class="sb-doing dev-w20"></i><i class="sb-todo dev-w30"></i></div><p class="small muted">Selesai 5 · Proses 2 · Belum 3</p></div>`;

$('#overlays').innerHTML =
  `${actionBtn('Buka modal', 'data-demo="modal"')}${actionBtn('Konfirmasi hapus', 'data-demo="confirm"', 'secondary')}${actionBtn('Tampilkan toast', 'data-demo="toast"', 'secondary')}<button type="button" class="icon-btn" data-demo="menu" aria-haspopup="menu" aria-expanded="false" aria-label="Menu">${icon('ellipsis')}</button>`;

initModals();
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-theme-set],[data-demo]');
  if (!t) return;
  if (t.dataset.themeSet) window.cfTheme.set(t.dataset.themeSet);
  const d = t.dataset.demo;
  if (d === 'modal') openModal($('#demoModal'));
  if (d === 'toast') toast('Tugas disimpan.');
  if (d === 'confirm')
    toast(
      (await confirmDialog({
        title: 'Hapus tugas ini?',
        message: 'Tugas yang dihapus tidak bisa dipulihkan.',
      }))
        ? 'Dihapus.'
        : 'Batal.',
    );
  if (d === 'menu')
    openMenu(t, [
      { label: 'Ubah tugas', icon: 'pencil', run: () => toast('Ubah') },
      { label: 'Tandai selesai', icon: 'check', run: () => toast('Selesai') },
      { label: 'Hapus tugas', icon: 'trash-2', danger: true, run: () => toast('Hapus') },
    ]);
  document
    .querySelectorAll('[data-theme-set]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === window.cfTheme.get())));
});
document
  .querySelectorAll('[data-theme-set]')
  .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === window.cfTheme.get())));
