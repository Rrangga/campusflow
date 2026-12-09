import { navigate } from '../../router.js';
import { $, $$ } from '../../utils.js';
import { renderOverview } from './overview.js';

export const ADMIN_TABS = ['overview', 'assignments', 'surveys', 'users'];
const renderers = { overview: renderOverview };
let active = 'overview';

/** Modul tab mendaftarkan fungsi render-nya di sini. */
export function registerAdminTab(tab, render) {
  renderers[tab] = render;
}

function selectTab(tab, params) {
  active = ADMIN_TABS.includes(tab) ? tab : 'overview';
  $$('[data-admin-tab]').forEach((b) => {
    const on = b.dataset.adminTab === active;
    b.classList.toggle('selected', on);
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  ADMIN_TABS.forEach((t) => ($(`#adminTab-${t}`).hidden = t !== active));
  renderers[active]?.(params);
}

/** Dipanggil router untuk #admin?tab=… */
export function renderAdmin(params) {
  selectTab(params?.get('tab') || 'overview', params);
}

export function initAdmin() {
  $$('[data-admin-tab]').forEach((b) =>
    b.addEventListener('click', () => navigate('admin', { tab: b.dataset.adminTab })),
  );
  // Tombol pindah tab dari Ringkasan (mis. "Buat penugasan").
  $('#page-admin').addEventListener('click', (e) => {
    const go = e.target.closest('[data-admin-go]');
    if (!go) return;
    const params = { tab: go.dataset.adminGo };
    if (go.dataset.adminAction) params.action = go.dataset.adminAction;
    navigate('admin', params);
  });
  // Panah kiri/kanan antar tab (pola tablist).
  $('.admin-tabs').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const i = ADMIN_TABS.indexOf(active);
    const step = e.key === 'ArrowRight' ? 1 : ADMIN_TABS.length - 1;
    const next = ADMIN_TABS[(i + step) % ADMIN_TABS.length];
    navigate('admin', { tab: next });
    $(`#adminTabBtn-${next}`).focus();
  });
}
