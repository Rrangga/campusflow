import { $, $$ } from './utils.js';

const labels = {
  dashboard: 'Beranda',
  assistant: 'AI Assistant',
  tasks: 'Tugas',
  calendar: 'Jadwal & Kalender',
  information: 'Informasi',
  profile: 'Profil',
};
const hooks = {};

export function onPage(page, fn) {
  hooks[page] = fn;
}

export function showPage(page) {
  $$('.page').forEach((p) => p.classList.remove('active-page'));
  $('#page-' + page)?.classList.add('active-page');
  $$('.nav-link').forEach((n) => n.classList.toggle('active', n.dataset.page === page));
  $('#pageTitle').textContent = labels[page] || 'Beranda';
  window.scrollTo(0, 0);
  hooks[page]?.();
}
