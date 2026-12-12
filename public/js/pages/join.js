/** Halaman gabung kelas `#join/KODE`: pratinjau publik, lalu bergabung (termasuk setelah login). */
import { get, post } from '../api.js';
import { clearErrors, handleFormError, withBusy } from '../forms.js';
import { state } from '../state.js';
import { loadingHTML } from '../ui/feedback.js';
import { icon } from '../ui/icon.js';
import { $, emit, esc, toast } from '../utils.js';
import { showAuthView } from './auth.js';
import { campusLine, classUrl, nimField, saveNim } from './classes/common.js';
import { intent, joinCode } from './join-intent.js';

let go = () => {};
let code = '';

const body = () => $('#joinBody');

const message = (title, text, actions) =>
  `<div><h1 id="joinTitle" tabindex="-1">${esc(title)}</h1><p class="text-2">${esc(text)}</p></div>${actions}`;
const homeBtn = (label = 'Ke Beranda', cls = 'secondary') =>
  `<button type="button" class="btn ${cls} full" data-join-home>${esc(state.user ? label : 'Ke halaman masuk')}</button>`;

function preview(c) {
  const facts = [
    c.faculty,
    `${c.memberCount} anggota`,
    c.joinMode === 'approval' && 'Perlu persetujuan kosma',
  ];
  const head = `<div><p class="small text-2">Undangan kelas</p><h1 id="joinTitle" tabindex="-1">${esc(c.name)}</h1><p class="text-2">${esc(campusLine(c))}</p></div><div class="card stack-sm"><p class="small text-2">${esc(facts.filter(Boolean).join(' · '))}</p>${c.description ? `<p class="pre">${esc(c.description)}</p>` : ''}</div>`;
  if (!c.joinable)
    return `${head}<p class="alert note small">Pendaftaran kelas ini sedang ditutup atau kelasnya sudah penuh. Hubungi kosma kelasmu.</p>${homeBtn()}`;
  if (state.user)
    return `${head}${nimField()}<div class="form-error" role="alert"></div><button class="btn primary full" type="submit"><span data-label>Gabung kelas</span></button>${homeBtn('Nanti saja')}`;
  const google = state.meta?.googleLogin
    ? `<a class="btn primary full" data-join-auth="google" href="/api/auth/google/start?next=${encodeURIComponent(`/#join/${code}`)}">${icon('google')}Masuk dengan Google</a>`
    : '';
  return `${head}<p class="small text-2">Masuk atau daftar dulu. Setelah itu kamu langsung bergabung.</p>${google}<button type="button" class="btn secondary full" data-join-auth="login">Masuk</button><button type="button" class="btn secondary full" data-join-auth="register">Daftar akun baru</button>`;
}

async function join() {
  const form = $('#joinForm');
  clearErrors(form);
  await withBusy(form.querySelector('[type=submit]'), async () => {
    try {
      if (!(await saveNim(form))) return;
      const res = await post('/classes/join', { code });
      if (res.status === 'pending') {
        body().innerHTML = message(
          'Menunggu persetujuan kosma',
          'Permintaanmu sudah terkirim. Kelasnya muncul di menu Kelas setelah disetujui.',
          homeBtn('Ke Beranda', 'primary'),
        );
        $('#joinTitle').focus();
        return;
      }
      emit('tasks:changed');
      go(classUrl(res.classId, 'matkul'));
      toast('Kamu sudah bergabung. Tugas dan jadwal kelas ikut tampil di akunmu.', 5000);
    } catch (err) {
      handleFormError(form, err);
    }
  });
}

/** @param {(hash: string) => void} done pindah ke aplikasi (atau halaman masuk bila belum login) */
export async function showJoin(done) {
  go = done;
  code = joinCode();
  const asked = intent.take() === code;
  body().innerHTML = loadingHTML('Memuat kelas…');
  showAuthView('join');
  try {
    const { class: cls } = await get(`/classes/preview/${encodeURIComponent(code)}`);
    body().innerHTML = preview(cls);
    // Sudah menekan Masuk/Daftar dari halaman ini: selesaikan tanpa klik kedua (kecuali NIM belum ada).
    if (asked && cls.joinable && state.user?.nim) await join();
    else ($('#joinBody input') ?? $('#joinTitle')).focus({ preventScroll: true });
  } catch (err) {
    body().innerHTML = message(
      err.status === 404 ? 'Kode kelas tidak ditemukan' : 'Belum bisa dimuat',
      err.message,
      homeBtn(),
    );
    $('#joinTitle').focus({ preventScroll: true });
  }
}

$('#joinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  join();
});
$('#joinForm').addEventListener('click', (e) => {
  const auth = e.target.closest('[data-join-auth]');
  if (auth) {
    intent.set(code);
    if (auth.dataset.joinAuth !== 'google') go(`#${auth.dataset.joinAuth}`);
  } else if (e.target.closest('[data-join-home]')) go('#dashboard');
});
