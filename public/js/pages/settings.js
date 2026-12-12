import { get, patch, post, remove } from '../api.js';
import { confirmDialog } from '../ui/confirm.js';
import { clearErrors, fieldValue, handleFormError, showErrors, withBusy } from '../forms.js';
import { closeModal, openModal } from '../ui/overlay.js';
import {
  currentSubscription,
  disablePush,
  enablePush,
  forgetThisDevice,
  permission,
  pushSupport,
  thisDeviceId,
} from '../push.js';
import { state } from '../state.js';
import { emptyHTML, errorHTML } from '../ui/feedback.js';
import { $, $$, emit, esc, formatDateTime, toast } from '../utils.js';

let onAccountDeleted = () => {};

export function initSettings({ accountDeleted }) {
  onAccountDeleted = accountDeleted;
  initNotifSettings();
  initCalendarFeed();
  $('#themeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-set]');
    if (!b) return;
    window.cfTheme.set(b.dataset.themeSet);
    renderTheme();
  });

  $('#googleUnlink').addEventListener('click', unlinkGoogle);
  const pwForm = $('#passwordForm');
  pwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(pwForm);
    const currentPassword = pwForm.elements.namedItem('currentPassword').value;
    const newPassword = pwForm.elements.namedItem('newPassword').value;
    const fields = {};
    const first = !state.user.hasPassword;
    if (!first && !currentPassword) fields.currentPassword = 'Password saat ini wajib diisi';
    if (newPassword.length < 8) fields.newPassword = 'Password minimal 8 karakter';
    if (Object.keys(fields).length) return showErrors(pwForm, fields);
    await withBusy(pwForm.querySelector('button[type=submit]'), async () => {
      try {
        await post('/me/password', first ? { newPassword } : { currentPassword, newPassword });
        pwForm.reset();
        state.user = { ...state.user, hasPassword: true };
        renderAccount();
        toast(
          first
            ? 'Password dibuat. Sekarang kamu bisa masuk dengan email dan password.'
            : 'Password berhasil diganti. Perangkat lain telah keluar.',
        );
      } catch (err) {
        handleFormError(pwForm, err);
      }
    });
  });

  const modal = $('#deleteModal');
  const delForm = $('#deleteForm');
  $('#deleteAccountBtn').addEventListener('click', () => {
    delForm.reset();
    clearErrors(delForm);
    $('#deletePasswordField').hidden = !state.user.hasPassword;
    $('#deleteEmailField').hidden = state.user.hasPassword;
    openModal(modal);
  });
  delForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(delForm);
    const password = delForm.elements.namedItem('password').value;
    const confirmEmail = fieldValue(delForm, 'confirmEmail').toLowerCase();
    const byPassword = state.user.hasPassword;
    if (byPassword && !password) return showErrors(delForm, { password: 'Password wajib diisi' });
    if (!byPassword && confirmEmail !== state.user.email)
      return showErrors(delForm, { confirmEmail: 'Email tidak sama dengan email akunmu' });
    await withBusy(delForm.querySelector('button[type=submit]'), async () => {
      try {
        await remove('/me', byPassword ? { password } : { confirmEmail });
        closeModal(modal);
        onAccountDeleted();
        toast('Akun dan seluruh datamu telah dihapus.');
      } catch (err) {
        handleFormError(delForm, err);
      }
    });
  });
}

// ---------- Akun: password & Google ----------

let googleEmail = null;

function renderAccount() {
  const { hasPassword } = state.user;
  $('#passwordTitle').textContent = hasPassword ? 'Ganti password' : 'Buat password';
  $('#passwordHint').textContent = hasPassword
    ? 'Setelah diganti, perangkat lain akan keluar otomatis.'
    : 'Akunmu belum punya password. Buat satu supaya bisa masuk tanpa Google.';
  $('#currentPasswordField').hidden = !hasPassword;
  $('#googleStatus').textContent = googleEmail
    ? `Tertaut ke ${googleEmail}`
    : `Belum tertaut. Masuk dengan Google memakai ${state.user.email} untuk menautkan.`;
  $('#googleUnlink').hidden = !googleEmail || !hasPassword;
}

async function refreshAccount() {
  googleEmail = null;
  renderAccount();
  const row = $('#googleRow');
  try {
    const { items } = await get('/me/identities');
    googleEmail = items.find((i) => i.provider === 'google')?.email ?? null;
    row.hidden = !googleEmail && !state.meta?.googleLogin;
    renderAccount();
  } catch {
    row.hidden = true;
  }
}

async function unlinkGoogle() {
  const ok = await confirmDialog({
    title: 'Lepas akun Google?',
    message: 'Setelah dilepas, masuk memakai email dan passwordmu.',
    confirmLabel: 'Lepas',
  });
  if (!ok) return;
  try {
    await remove('/me/identities/google');
    toast('Akun Google dilepas.');
  } catch (err) {
    toast(err.message || 'Gagal melepas akun Google.');
  }
  await refreshAccount();
}

// ---------- Notifikasi ----------

/** Nama perangkat ramah dari User-Agent (perkiraan, hanya untuk tampilan). */
function deviceName(ua) {
  if (!ua) return 'Perangkat tidak dikenal';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /SamsungBrowser/.test(ua)
      ? 'Samsung Internet'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Browser';
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return os ? `${browser} di ${os}` : browser;
}

const PUSH_PILL = {
  on: ['Aktif', 't-safe'],
  off: ['Nonaktif', 't-done'],
  warn: ['Perlu tindakan', 't-today'],
};

function setPushStatus(kind, text, sub = '') {
  const pill = $('#pushPill');
  pill.hidden = false;
  pill.className = `pill ${PUSH_PILL[kind][1]}`;
  pill.textContent = PUSH_PILL[kind][0];
  $('#pushStatus').textContent = text;
  $('#pushStatusSub').textContent = sub;
}

async function renderPushState() {
  ['#pushEnable', '#pushDisable', '#pushTest', '#pushIosGuide', '#pushDeniedGuide'].forEach(
    (sel) => ($(sel).hidden = true),
  );
  $('.set-actions').hidden = true;
  const support = pushSupport();
  if (support === 'ios-install') {
    setPushStatus(
      'warn',
      'Tambahkan CampusFlow ke Layar Utama dulu',
      'Diperlukan agar notifikasi bisa aktif di iOS.',
    );
    $('#pushIosGuide').hidden = false;
    return;
  }
  if (support === 'insecure') {
    setPushStatus('off', 'Notifikasi butuh koneksi HTTPS', 'Buka CampusFlow lewat alamat https://.');
    return;
  }
  if (support === 'unsupported') {
    setPushStatus(
      'off',
      'Browser ini belum mendukung notifikasi push',
      'Coba Chrome, Edge, Firefox, atau Safari versi terbaru.',
    );
    return;
  }
  if (permission() === 'denied') {
    setPushStatus('warn', 'Izin notifikasi diblokir di browser ini');
    $('#pushDeniedGuide').hidden = false;
    return;
  }
  const sub = await currentSubscription().catch(() => null);
  if (sub) {
    setPushStatus('on', 'Aktif di perangkat ini', 'Pengingat deadline akan muncul sebagai notifikasi.');
    $('#pushDisable').hidden = false;
    $('#pushTest').hidden = false;
    $('.set-actions').hidden = false;
  } else {
    setPushStatus('off', 'Belum aktif di perangkat ini', 'Aktifkan agar tidak ketinggalan deadline.');
    $('#pushEnable').hidden = false;
    $('.set-actions').hidden = false;
  }
  emit('push:changed', !!sub);
}

function renderPrefs() {
  const s = state.user?.settings;
  if (!s) return;
  $$('[data-pref]').forEach((el) => {
    el.checked = !!s[el.dataset.pref];
  });
}

async function renderDevices() {
  const box = $('#pushDevices');
  try {
    const { subscriptions } = await get('/push/subscriptions');
    if (!subscriptions.length) {
      box.innerHTML = emptyHTML(
        'Belum ada perangkat',
        'Aktifkan pengingat di perangkat ini untuk mulai menerima notifikasi.',
      );
      return;
    }
    const mine = thisDeviceId();
    box.innerHTML = subscriptions
      .map(
        (d) =>
          `<div class="set-row"><span><b>${esc(deviceName(d.userAgent))}${d.id === mine ? ' <span class="pill t-accent">Perangkat ini</span>' : ''}</b><small>Didaftarkan ${esc(formatDateTime(d.createdAt))}${d.lastSuccessAt ? ` · terakhir terkirim ${esc(formatDateTime(d.lastSuccessAt))}` : ''}</small></span><button type="button" class="btn ghost sm" data-remove-device="${esc(d.id)}" aria-label="${esc(`Hapus ${deviceName(d.userAgent)}`)}">Hapus</button></div>`,
      )
      .join('');
  } catch (err) {
    box.innerHTML = errorHTML(err.message || 'Gagal memuat perangkat.');
  }
}

async function refreshNotifSection() {
  renderPrefs();
  await Promise.all([renderPushState(), renderDevices()]);
}

function initNotifSettings() {
  $('#pushEnable').addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => {
      try {
        await enablePush();
        toast('Notifikasi aktif di perangkat ini.');
      } catch (err) {
        toast(err.message || 'Gagal mengaktifkan notifikasi.');
      }
      await refreshNotifSection();
    });
  });
  $('#pushDisable').addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => {
      try {
        await disablePush();
        toast('Notifikasi dimatikan di perangkat ini.');
      } catch (err) {
        toast(err.message || 'Gagal mematikan notifikasi.');
      }
      await refreshNotifSection();
    });
  });
  $('#pushTest').addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => {
      try {
        const { sent, failed } = await post('/push/test');
        if (sent) toast(`Notifikasi uji dikirim ke ${sent} perangkat${failed ? ` (${failed} gagal)` : ''}.`);
        else toast('Belum ada perangkat aktif yang bisa menerima notifikasi.');
      } catch (err) {
        toast(err.message || 'Gagal mengirim notifikasi uji.');
      }
      await renderDevices();
    });
  });
  $$('[data-pref]').forEach((el) =>
    el.addEventListener('change', async () => {
      const key = el.dataset.pref;
      try {
        const { user } = await patch('/me/settings', { [key]: el.checked });
        state.user = user;
        toast('Pengaturan pengingat disimpan.');
      } catch (err) {
        el.checked = !el.checked;
        toast(err.message || 'Gagal menyimpan pengaturan.');
      }
    }),
  );
  $('#pushDevices').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-remove-device]');
    if (!btn) return;
    const id = btn.dataset.removeDevice;
    const ok = await confirmDialog({
      title: 'Hapus perangkat?',
      message: 'Perangkat ini tidak akan menerima pengingat deadline lagi.',
    });
    if (!ok) return;
    try {
      await remove(`/push/subscriptions/${encodeURIComponent(id)}`);
      if (id === thisDeviceId()) await forgetThisDevice();
      toast('Perangkat dihapus.');
    } catch (err) {
      toast(err.message || 'Gagal menghapus perangkat.');
    }
    await refreshNotifSection();
  });
}

// ---------- Kalender (.ics) ----------

function renderFeed(url = null) {
  const enabled = !!state.user?.calendarFeedEnabled;
  $('#feedStatus').textContent = enabled
    ? url
      ? 'Feed aktif. Tempel URL ini di aplikasi kalender ("Tambah kalender dari URL").'
      : 'Feed aktif. Buat ulang URL jika kamu lupa menyimpannya — URL lama otomatis tidak berlaku.'
    : 'Feed belum aktif.';
  $('#feedUrlBox').hidden = !url;
  $('#feedHint').hidden = !url;
  if (url) $('#feedUrl').value = url;
  $('#feedCreate').textContent = enabled ? 'Buat ulang URL' : 'Buat URL feed';
  $('#feedDisable').hidden = !enabled;
}

function initCalendarFeed() {
  $('#feedCreate').addEventListener('click', async (e) => {
    if (state.user?.calendarFeedEnabled) {
      const ok = await confirmDialog({
        title: 'Buat ulang URL feed?',
        message: 'URL lama akan berhenti bekerja. Kalender yang memakai URL lama perlu diperbarui.',
        confirmLabel: 'Buat ulang',
      });
      if (!ok) return;
    }
    await withBusy(e.currentTarget, async () => {
      try {
        const { url } = await post('/calendar/feed-token');
        state.user = { ...state.user, calendarFeedEnabled: true };
        renderFeed(url);
        $('#feedUrl').select();
      } catch (err) {
        toast(err.message || 'Gagal membuat URL feed.');
      }
    });
  });
  $('#feedDisable').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Nonaktifkan feed kalender?',
      message: 'Aplikasi kalender yang berlangganan tidak akan menerima pembaruan lagi.',
      confirmLabel: 'Nonaktifkan',
    });
    if (!ok) return;
    try {
      await remove('/calendar/feed-token');
      state.user = { ...state.user, calendarFeedEnabled: false };
      renderFeed();
      toast('Feed kalender dinonaktifkan.');
    } catch (err) {
      toast(err.message || 'Gagal menonaktifkan feed.');
    }
  });
  $('#feedCopy').addEventListener('click', async () => {
    const input = $('#feedUrl');
    try {
      await navigator.clipboard.writeText(input.value);
      toast('URL feed disalin.');
    } catch {
      input.select();
      toast('Salin manual: URL sudah dipilih.');
    }
  });
}

function renderTheme() {
  const cur = window.cfTheme.get();
  $$('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === cur)));
}

/** Dipanggil setiap halaman Profil dibuka (bagian pengaturan). */
export function renderSettings() {
  clearErrors($('#passwordForm'));
  refreshAccount();
  renderTheme();
  refreshNotifSection();
  renderFeed();
}
