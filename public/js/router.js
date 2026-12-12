import { joinCode } from './pages/join-intent.js';
import { state } from './state.js';
import { $, $$ } from './utils.js';

export const PAGES = {
  dashboard: 'Beranda',
  tasks: 'Tugas',
  kelas: 'Kelas',
  'kelas-detail': 'Kelas',
  matkul: 'Mata kuliah',
  calendar: 'Kalender',
  schedule: 'Jadwal',
  notifications: 'Pengingat',
  profile: 'Profil',
  assistant: 'Asisten',
  information: 'Informasi',
  admin: 'Panel peneliti',
};
/** Item navigasi yang aktif untuk halaman tanpa item sendiri. */
const NAV_PARENT = { 'kelas-detail': 'kelas', matkul: 'kelas' };
/** Bottom bar HP hanya 5 item: Jadwal berada di bawah Kalender. */
const BOTTOM_PARENT = { ...NAV_PARENT, schedule: 'calendar' };
const FAB_PAGES = new Set(['dashboard', 'tasks']);
const hooks = {};
let started = false;

export function onPage(page, fn) {
  hooks[page] = fn;
}

export function currentRoute() {
  const [rawPage, qs] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(qs || '');
  if (rawPage === 'settings') return { page: 'profile', params }; // halaman lama digabung ke Profil
  return { page: rawPage in PAGES ? rawPage : 'dashboard', params };
}

const mark = (el, on) => (on ? el.setAttribute('aria-current', 'page') : el.removeAttribute('aria-current'));

function render() {
  if (!state.user || joinCode()) return; // halaman gabung ditangani main.js
  let { page, params } = currentRoute();
  // Selain peneliti, yang membuka #admin diarahkan ke Beranda (API admin juga menolak: 403).
  if (page === 'admin' && state.user?.role !== 'admin') {
    history.replaceState(null, '', '#dashboard');
    page = 'dashboard';
    params = new URLSearchParams();
  }
  $$('.page').forEach((p) => p.classList.toggle('active-page', p.id === `page-${page}`));
  $$('.side-nav [data-page]').forEach((n) => mark(n, n.dataset.page === (NAV_PARENT[page] ?? page)));
  $$('.bottom-nav [data-page]').forEach((n) => mark(n, n.dataset.page === (BOTTOM_PARENT[page] ?? page)));
  $('#fab').hidden = !FAB_PAGES.has(page);
  $('#pageTitle').textContent = PAGES[page];
  document.title = `${PAGES[page]} — CampusFlow`;
  window.scrollTo(0, 0);
  hooks[page]?.(params);
}

/** Pindah halaman (hash router). */
export function navigate(page, params) {
  const qs = params ? `?${new URLSearchParams(params)}` : '';
  const hash = `#${page}${qs}`;
  if (location.hash === hash) render();
  else location.hash = hash;
}

export function startRouter() {
  if (!started) {
    started = true;
    window.addEventListener('hashchange', render);
    document.addEventListener('click', (e) => {
      const link = e.target.closest('a[href^="#"], [data-page]');
      if (!link || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
      // <a href="#..."> ditangani browser (hashchange); klik pada hash yang sama → render ulang.
      if (link.matches('a[href^="#"]')) {
        if (link.getAttribute('href') === location.hash) render();
        return;
      }
      e.preventDefault();
      navigate(link.dataset.page);
    });
  }
  render();
}
