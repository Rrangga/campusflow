import { state } from './state.js';
import { $, $$ } from './utils.js';

export const PAGES = {
  dashboard: 'Beranda',
  tasks: 'Tugas',
  calendar: 'Kalender',
  schedule: 'Jadwal',
  notifications: 'Pengingat',
  profile: 'Profil',
  settings: 'Pengaturan',
  assistant: 'Asisten',
  information: 'Informasi',
  admin: 'Admin',
};
const FAB_PAGES = new Set(['dashboard', 'tasks']);
const hooks = {};
let started = false;

export function onPage(page, fn) {
  hooks[page] = fn;
}

export function currentRoute() {
  const [rawPage, qs] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(qs || '');
  if (rawPage === 'schedule' && !$('#page-schedule')) {
    params.set('tab', 'schedule');
    return { page: 'calendar', params };
  }
  return { page: rawPage in PAGES ? rawPage : 'dashboard', params };
}

const mark = (el, on) => (on ? el.setAttribute('aria-current', 'page') : el.removeAttribute('aria-current'));

function render() {
  let { page, params } = currentRoute();
  // Non-admin yang membuka #admin diarahkan ke Beranda (API admin juga menolak: 403).
  if (page === 'admin' && state.user?.role !== 'admin') {
    history.replaceState(null, '', '#dashboard');
    page = 'dashboard';
    params = new URLSearchParams();
  }
  $$('.page').forEach((p) => p.classList.toggle('active-page', p.id === `page-${page}`));
  $$('.side-nav [data-page], .bottom-nav [data-page]').forEach((n) => mark(n, n.dataset.page === page));
  const tab = params.get('tab') || 'overview';
  $$('[data-admin-link]').forEach((n) => mark(n, page === 'admin' && n.dataset.adminLink === tab));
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
export const showPage = navigate;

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
