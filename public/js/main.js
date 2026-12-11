import { get, onUnauthorized, post } from './api.js';
import { initModals } from './ui/overlay.js';
import { initAssignments } from './pages/admin/assignments.js';
import { initAdmin, renderAdmin } from './pages/admin/index.js';
import { initSurveyResults } from './pages/admin/survey-results.js';
import { initSurveys } from './pages/admin/surveys.js';
import { initUsers } from './pages/admin/users.js';
import { initAssistant } from './pages/assistant.js';
import { initAuth, showAuthScreen } from './pages/auth.js';
import { initCalendar, loadSchedule, renderCalendar } from './pages/calendar.js';
import { initDashboard, renderDashboard, renderTodayClasses } from './pages/dashboard.js';
import { initInformation, renderInformation } from './pages/information.js';
import { initNotifications } from './pages/notifications.js';
import { fillProfileForm, initProfile } from './pages/profile.js';
import { initSettings, renderSettings } from './pages/settings.js';
import { initTasks, refreshTaskCounts, renderTasks } from './pages/tasks.js';
import { syncSubscription } from './push.js';
import { initSurveyModal } from './survey-form.js';
import { initSurveyPrompt } from './survey-prompt.js';
import { onPage, startRouter } from './router.js';
import { state } from './state.js';
import { renderUser } from './user-ui.js';
import { $, emit, on, toast } from './utils.js';

function renderAll() {
  refreshTaskCounts();
  loadSchedule();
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

function signedOut(message) {
  state.user = null;
  emit('session:ended');
  showAuthScreen('login');
  if (message) toast(message);
}

// --- Tema (preferensi lokal) ---
function applyTheme(dark) {
  document.body.classList.toggle('dark', dark);
  $('#themeToggle').textContent = dark ? '☀' : '☾';
  $('#themeToggle').setAttribute('aria-label', dark ? 'Gunakan tema terang' : 'Gunakan tema gelap');
}
$('#themeToggle').addEventListener('click', () => {
  const dark = !document.body.classList.contains('dark');
  localStorage.setItem('cf_dark', String(dark));
  applyTheme(dark);
});
applyTheme(localStorage.getItem('cf_dark') === 'true');

// --- Halaman ---
onPage('dashboard', renderDashboard);
onPage('tasks', renderTasks);
onPage('calendar', renderCalendar);
onPage('information', renderInformation);
onPage('profile', fillProfileForm);
onPage('settings', renderSettings);
onPage('admin', renderAdmin);

initModals();
initDashboard();
initNotifications();
initTasks();
on('tasks:changed', () => refreshTaskCounts());
on('schedule:changed', () => renderTodayClasses());
initCalendar();
initInformation();
initProfile();
initAssistant();
initSettings({ accountDeleted: () => signedOut() });
initAdmin();
initAssignments();
initUsers();
initSurveys();
initSurveyResults();
initSurveyModal();
initSurveyPrompt();
initAuth((user, isNew) => {
  state.user = user;
  showApp();
  if (isNew) toast(`Selamat datang di CampusFlow, ${user.name.split(/\s+/)[0]}!`);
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

// --- Service worker (PWA + push) ---
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* tanpa SW aplikasi tetap jalan (mis. browser privat) */
    });
  });
  // Klik notifikasi saat tab sudah terbuka → SW mengirim URL tujuan.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type !== 'notification-click' || typeof e.data.url !== 'string') return;
    const hash = new URL(e.data.url, location.origin).hash;
    if (hash) location.hash = hash;
    emit('notification:clicked', e.data.notificationId);
  });
}

// --- Boot ---
async function boot() {
  const [meta, me] = await Promise.allSettled([get('/meta'), get('/auth/me', { allow401: true })]);
  if (meta.status === 'fulfilled') state.meta = meta.value;
  if (me.status === 'fulfilled') {
    state.user = me.value.user;
    showApp();
  } else {
    showAuthScreen(location.hash === '#register' ? 'register' : 'login');
    if (me.reason?.status !== 401) toast(me.reason?.message || 'Gagal memuat aplikasi.');
  }
}
boot();
