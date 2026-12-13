import { get, onUnauthorized, post } from './api.js';
import { initPasswordToggles } from './forms.js';
import { initModals } from './ui/overlay.js';
import { initAssistant } from './pages/assistant.js';
import { initAuth, resetToken, showAuthScreen } from './pages/auth.js';
import { intent, joinCode } from './pages/join-intent.js';
import { initCalendar, renderCalendar } from './pages/calendar.js';
import { initSchedule, loadSchedule, renderSchedule } from './pages/schedule.js';
import { initDashboard, renderDashboard, renderTodayClasses } from './pages/dashboard.js';
import { initOnboarding, startOnboarding } from './pages/onboarding.js';
import { initInformation, renderInformation } from './pages/information.js';
import { initNotifications, renderNotifPage } from './pages/notifications.js';
import { fillProfileForm, initProfile } from './pages/profile.js';
import { initSettings, renderSettings } from './pages/settings.js';
import { initTasks, openTaskModal, refreshTaskCounts, renderTasks } from './pages/tasks.js';
import { syncSubscription } from './push.js';
import { initSurveyPrompt } from './survey-prompt.js';
import { navigate, onPage, startRouter } from './router.js';
import { aiModes, state } from './state.js';
import { renderUser } from './user-ui.js';
import { $, emit, on, toast } from './utils.js';

function renderAll() {
  refreshTaskCounts();
  loadSchedule().catch(() => {});
}

function showApp() {
  $('#loginScreen').classList.add('hidden');
  $('#app').classList.remove('hidden');
  emit('session:started');
  syncSubscription();
  renderUser(state.user);
  fillProfileForm();
  renderAll();
  startRouter();
}

const NOTICES = {
  'password-disabled':
    'Password lama akun ini dinonaktifkan karena emailnya belum pernah diverifikasi. Buat password baru di Profil.',
};

/** Pesan sekali tayang dari server di dalam hash (`?notice=…`), lalu dibersihkan dari alamat. */
function takeNotice() {
  const [page, qs] = location.hash.split('?');
  const params = new URLSearchParams(qs ?? '');
  const notice = params.get('notice');
  if (!notice) return;
  params.delete('notice');
  history.replaceState(null, '', (params.size ? `${page}?${params}` : page) || location.pathname);
  if (NOTICES[notice]) toast(NOTICES[notice], 9000);
}

/** Halaman gabung kelas (layar penuh, untuk yang sudah maupun belum login). */
async function openJoin() {
  try {
    const { showJoin } = await import('./pages/join.js');
    await showJoin((hash) => {
      history.replaceState(null, '', hash);
      if (state.user) enter();
      else showAuthScreen(hash === '#register' ? 'register' : 'login');
    });
  } catch {
    toast('Halaman gabung belum bisa dimuat. Periksa koneksi lalu coba lagi.');
  }
}

/** Setelah login: user baru melewati onboarding dulu. */
function enter() {
  takeNotice();
  // Login dari halaman gabung: kembali ke sana untuk menyelesaikannya.
  if (!joinCode() && intent.get()) history.replaceState(null, '', `#join/${intent.get()}`);
  if (joinCode()) return openJoin();
  if (state.user.onboarded) return showApp();
  startOnboarding((hash) => {
    history.replaceState(null, '', hash);
    if (joinCode()) return openJoin();
    showApp();
    toast(`Selamat datang di CampusFlow, ${state.user.name.split(/\s+/)[0]}!`);
  });
}

function signedOut(message) {
  state.user = null;
  emit('session:ended');
  showAuthScreen('login');
  if (message) toast(message);
}

// --- Halaman ---
onPage('dashboard', renderDashboard);
onPage('tasks', renderTasks);
onPage('calendar', renderCalendar);
onPage('schedule', renderSchedule);
onPage('information', renderInformation);
onPage('profile', () => {
  fillProfileForm();
  renderSettings();
});
onPage('notifications', renderNotifPage);
/** Halaman yang modulnya dimuat saat pertama dibuka. */
const lazyPage = (page, load, fn) =>
  onPage(page, async (params) => {
    let mod;
    try {
      mod = await load();
    } catch (err) {
      console.error(err); // galat modul jangan tertelan: toast saja menyembunyikan impor yang rusak
      return toast('Halaman ini belum bisa dimuat. Periksa koneksi lalu coba lagi.');
    }
    mod[fn](params);
  });
lazyPage('kelas', () => import('./pages/classes/main.js'), 'renderClasses');
lazyPage('kelas-detail', () => import('./pages/classes/main.js'), 'renderClassDetail');
lazyPage('matkul', () => import('./pages/classes/course.js'), 'renderCourse');
/** Asisten AI bila tersedia di server; selain itu asisten berbasis aturan. */
onPage('assistant', async (params) => {
  let ai = aiModes().length > 0;
  if (ai)
    try {
      await (await import('./pages/chat.js')).renderChat(params);
    } catch (err) {
      console.error(err);
      ai = false;
      toast('Chat AI belum bisa dimuat, jadi asisten dasar yang ditampilkan.');
    }
  $('#aiChat').hidden = !ai;
  $('#ruleAssistant').hidden = ai;
});
lazyPage('admin', () => import('./pages/admin/main.js'), 'renderAdmin');

initModals();
initPasswordToggles();
initDashboard();
initNotifications();
initTasks();
on('tasks:changed', () => refreshTaskCounts());
on('schedule:changed', () => renderTodayClasses());
initCalendar();
initSchedule();
initInformation();
initProfile();
initAssistant();
initSettings({ accountDeleted: () => signedOut() });
initSurveyPrompt();
initOnboarding();
initAuth((user) => {
  state.user = user;
  enter();
});

onUnauthorized(() => {
  if (state.user) signedOut('Sesi kamu berakhir. Silakan masuk lagi.');
});

async function logout() {
  try {
    await post('/auth/logout');
  } catch {
    /* tetap keluar di sisi klien */
  }
  signedOut('Kamu telah keluar.');
}
$('#logoutBtn').addEventListener('click', logout);
$('#settingsLogoutBtn').addEventListener('click', logout);
$('#fab').addEventListener('click', () => openTaskModal());
$('#topSearch').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#topSearchInput').value.trim();
  navigate('tasks', q ? { q } : undefined);
});

// --- Service worker (PWA + push) ---
if ('serviceWorker' in navigator) {
  // Ditunda sebentar: precache SW jangan berebut jaringan/CPU dengan tampilan pertama.
  window.addEventListener('load', () =>
    setTimeout(() => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        /* tanpa SW aplikasi tetap jalan (mis. browser privat) */
      });
    }, 3000),
  );
  // Klik notifikasi saat tab sudah terbuka → SW mengirim URL tujuan.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type !== 'notification-click' || typeof e.data.url !== 'string') return;
    const hash = new URL(e.data.url, location.origin).hash;
    if (hash) location.hash = hash;
    emit('notification:clicked', e.data.notificationId);
  });
}

// --- Boot ---
// Tautan reset dibuka di tab yang sudah memuat aplikasi (hanya hash yang berubah).
window.addEventListener('hashchange', () => {
  if (resetToken()) location.reload();
  else if (joinCode()) openJoin();
  // Kembali (tombol Back) dari halaman gabung ke aplikasi.
  else if (state.user?.onboarded && $('#app').classList.contains('hidden')) showApp();
});
async function boot() {
  const [meta, me] = await Promise.allSettled([get('/meta'), get('/auth/me', { allow401: true })]);
  if (meta.status === 'fulfilled') state.meta = meta.value;
  if (resetToken()) showAuthScreen('reset');
  else if (me.status === 'fulfilled') {
    state.user = me.value.user;
    enter();
  } else if (joinCode()) openJoin();
  else {
    showAuthScreen(location.hash === '#register' ? 'register' : 'login');
    if (me.reason?.status !== 401) toast(me.reason?.message || 'Gagal memuat aplikasi.');
  }
}
boot();
