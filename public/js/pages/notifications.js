import { get, post } from '../api.js';
import { state } from '../state.js';
import { emptyHTML, errorHTML, loadingHTML } from '../ui/feedback.js';
import { navigate } from '../router.js';
import { $, emit, esc, on, toast } from '../utils.js';

const POLL_MS = 60_000;
let timer = null;
let items = [];

/** "baru saja", "5 menit lalu", "3 jam lalu", "2 hari lalu". */
function ago(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'baru saja';
  if (s < 3600) return `${Math.floor(s / 60)} menit lalu`;
  if (s < 86400) return `${Math.floor(s / 3600)} jam lalu`;
  return `${Math.floor(s / 86400)} hari lalu`;
}

function setUnread(n) {
  const badge = $('#notifBadge');
  badge.hidden = n === 0;
  badge.textContent = n > 99 ? '99+' : String(n);
  $('#notifBtn').setAttribute('aria-label', n ? `Notifikasi, ${n} belum dibaca` : 'Notifikasi');
  $('#notifReadAll').disabled = n === 0;
  $('#notifPageReadAll').disabled = n === 0;
  emit('notifications:unread', n);
}

/** Ambil jumlah belum dibaca (poll ringan). */
export async function refreshUnread() {
  if (!state.user) return;
  try {
    const { unreadCount } = await get('/notifications?limit=1');
    setUnread(unreadCount);
  } catch {
    /* diam: lonceng bukan fitur kritis */
  }
}

const LISTS = ['#notifList', '#notifPageList'];

function render() {
  const html = items.length
    ? items
        .map(
          (n) =>
            `<button type="button" class="notif${n.readAt ? '' : ' unread'}" data-notif="${esc(n.id)}"><span><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}<small>${esc(ago(n.createdAt))}${n.readAt ? '' : ' <span class="sr-only">(belum dibaca)</span>'}</small></span></button>`,
        )
        .join('')
    : emptyHTML('Belum ada pengingat', 'Pengingat deadline dan kabar dari kelasmu akan muncul di sini.');
  LISTS.forEach((sel) => ($(sel).innerHTML = html));
}

async function loadList() {
  if (!items.length) LISTS.forEach((sel) => ($(sel).innerHTML = loadingHTML('Memuat notifikasi…')));
  try {
    const res = await get('/notifications?limit=20');
    items = res.items;
    setUnread(res.unreadCount);
    render();
  } catch (err) {
    LISTS.forEach((sel) => ($(sel).innerHTML = errorHTML(err.message || 'Gagal memuat notifikasi.')));
  }
}

const isOpen = () => !$('#notifPanel').hidden;
const isMobile = () => !matchMedia('(min-width: 834px)').matches;

/** Halaman Pengingat (mobile: tujuan lonceng; desktop: dari sidebar). */
export function renderNotifPage() {
  closePanel();
  loadList();
}

function openPanel() {
  $('#notifPanel').hidden = false;
  $('#notifBtn').setAttribute('aria-expanded', 'true');
  loadList();
}

export function closePanel({ focusButton = false } = {}) {
  if (!isOpen()) return;
  $('#notifPanel').hidden = true;
  $('#notifBtn').setAttribute('aria-expanded', 'false');
  if (focusButton) $('#notifBtn').focus();
}

/** Tandai satu notifikasi dibaca (dipakai juga saat notifikasi OS diklik). */
export async function markRead(id) {
  if (!id) return;
  const n = items.find((x) => x.id === id);
  if (n?.readAt) return;
  try {
    await post(`/notifications/${encodeURIComponent(id)}/read`);
    if (n) n.readAt = new Date().toISOString();
    render();
  } catch {
    /* abaikan */
  }
  refreshUnread();
}

/** Hanya URL internal berbentuk "/#halaman..." yang diikuti. */
function openTarget(url) {
  if (typeof url !== 'string' || !url.startsWith('/#')) return;
  location.hash = url.slice(1);
}

function startPolling() {
  stopPolling();
  refreshUnread();
  timer = setInterval(() => {
    if (document.visibilityState === 'visible') refreshUnread();
  }, POLL_MS);
}

function stopPolling() {
  if (timer) clearInterval(timer);
  timer = null;
}

export function initNotifications() {
  $('#notifBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    if (isMobile()) navigate('notifications');
    else if (isOpen()) closePanel();
    else openPanel();
  });
  const readAll = async () => {
    try {
      await post('/notifications/read-all');
      const now = new Date().toISOString();
      items.forEach((n) => (n.readAt ||= now));
      setUnread(0);
      render();
    } catch (err) {
      toast(err.message || 'Gagal menandai notifikasi.');
    }
  };
  $('#notifReadAll').addEventListener('click', readAll);
  $('#notifPageReadAll').addEventListener('click', readAll);
  const onPick = (e) => {
    if (e.target.closest('[data-retry]')) return loadList();
    const btn = e.target.closest('[data-notif]');
    if (!btn) return;
    const n = items.find((x) => x.id === btn.dataset.notif);
    if (!n) return;
    markRead(n.id);
    closePanel();
    openTarget(n.url);
  };
  LISTS.forEach((sel) => $(sel).addEventListener('click', onPick));
  $('#notifPanel').addEventListener('click', (e) => {
    if (e.target.closest('[data-notif-close]')) closePanel();
  });
  document.addEventListener('click', (e) => {
    if (isOpen() && !e.target.closest('.notif-wrap')) closePanel();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) closePanel({ focusButton: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshUnread();
  });
  on('notification:clicked', (id) => markRead(id));
  on('session:started', startPolling);
  on('session:ended', () => {
    stopPolling();
    items = [];
    closePanel();
    setUnread(0);
  });
}
