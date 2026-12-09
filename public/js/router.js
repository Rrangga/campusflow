import { state } from './state.js';
import { $, $$ } from './utils.js';

export const PAGES = {
  dashboard: 'Beranda',
  assistant: 'Asisten',
  tasks: 'Tugas',
  calendar: 'Jadwal & Kalender',
  information: 'Informasi',
  profile: 'Profil',
  settings: 'Pengaturan',
  admin: 'Admin',
};
const hooks = {};
let started = false;

export function onPage(page, fn) {
  hooks[page] = fn;
}

export function currentRoute() {
  const [rawPage, qs] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(qs || '');
  if (rawPage === 'schedule') {
    params.set('tab', 'schedule');
    return { page: 'calendar', params };
  }
  const page = rawPage in PAGES ? rawPage : 'dashboard';
  return { page, params };
}

function render() {
  let { page, params } = currentRoute();
  // Non-admin yang membuka #admin diarahkan ke Beranda (API admin juga menolak: 403).
  if (page === 'admin' && state.user?.role !== 'admin') {
    history.replaceState(null, '', '#dashboard');
    page = 'dashboard';
    params = new URLSearchParams();
  }
  $$('.page').forEach((p) => p.classList.toggle('active-page', p.id === `page-${page}`));
  $$('.nav-link[data-page], .bottom-link[data-page]').forEach((n) => {
    const active = n.dataset.page === page;
    n.classList.toggle('active', active);
    if (active) n.setAttribute('aria-current', 'page');
    else n.removeAttribute('aria-current');
  });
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
      const link = e.target.closest('[data-page]');
      if (!link) return;
      e.preventDefault();
      navigate(link.dataset.page);
    });
  }
  render();
}
