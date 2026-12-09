/** Banner ajakan di Beranda: aktifkan pengingat & pasang aplikasi (sekali, bisa ditutup). */
import { navigate } from '../router.js';
import { currentSubscription, enablePush, isStandalone, permission, pushSupport } from '../push.js';
import { $, toast } from '../utils.js';

const PUSH_KEY = 'cf_banner_push_dismissed';
const INSTALL_KEY = 'cf_banner_install_dismissed';

let installEvent = null;

const dismissed = (key) => localStorage.getItem(key) === '1';

function banner({ id, icon, title, text, primary, onPrimary, dismissKey }) {
  const el = document.createElement('section');
  el.className = 'cta-banner';
  el.id = id;
  el.setAttribute('aria-label', title);
  el.innerHTML = `<span class="cta-icon" aria-hidden="true">${icon}</span><div class="cta-copy"><b></b><p></p></div><div class="cta-actions"><button type="button" class="btn primary" data-cta-primary></button><button type="button" class="text-button" data-cta-dismiss>Nanti saja</button></div>`;
  el.querySelector('b').textContent = title;
  el.querySelector('p').textContent = text;
  el.querySelector('[data-cta-primary]').textContent = primary;
  el.querySelector('[data-cta-primary]').addEventListener('click', () => onPrimary(el));
  el.querySelector('[data-cta-dismiss]').addEventListener('click', () => {
    localStorage.setItem(dismissKey, '1');
    el.remove();
  });
  return el;
}

async function shouldShowPush() {
  if (dismissed(PUSH_KEY)) return null;
  const support = pushSupport();
  if (support === 'ios-install') return 'ios';
  if (support !== 'ok' || permission() === 'denied') return null;
  const sub = await currentSubscription().catch(() => null);
  return sub ? null : 'ok';
}

/** Render ulang banner di Beranda (dipanggil saat Beranda dibuka). */
export async function renderBanners() {
  const box = $('#dashboardBanners');
  const push = await shouldShowPush();
  box.replaceChildren();
  if (push) {
    box.append(
      banner({
        id: 'pushBanner',
        icon: '♧',
        title: 'Aktifkan pengingat deadline',
        text:
          push === 'ios'
            ? 'Di iPhone/iPad, tambahkan CampusFlow ke Layar Utama dulu agar pengingat bisa dikirim.'
            : 'Dapatkan notifikasi H-1 dan 3 jam sebelum deadline tugas di perangkat ini.',
        primary: push === 'ios' ? 'Lihat caranya' : 'Aktifkan',
        dismissKey: PUSH_KEY,
        onPrimary: async (el) => {
          if (push === 'ios') return navigate('settings');
          const btn = el.querySelector('[data-cta-primary]');
          btn.disabled = true;
          try {
            await enablePush();
            el.remove();
            toast('Pengingat deadline aktif di perangkat ini.');
          } catch (err) {
            toast(err.message || 'Gagal mengaktifkan notifikasi.');
            btn.disabled = false;
          }
        },
      }),
    );
  }
  if (installEvent && !isStandalone() && !dismissed(INSTALL_KEY)) {
    box.append(
      banner({
        id: 'installBanner',
        icon: '✦',
        title: 'Pasang CampusFlow',
        text: 'Buka lebih cepat dari layar utama atau desktop, seperti aplikasi biasa.',
        primary: 'Pasang',
        dismissKey: INSTALL_KEY,
        onPrimary: async (el) => {
          const ev = installEvent;
          installEvent = null;
          el.remove();
          if (!ev) return;
          ev.prompt();
          const { outcome } = await ev.userChoice;
          if (outcome === 'dismissed') localStorage.setItem(INSTALL_KEY, '1');
        },
      }),
    );
  }
}

export function initBanners() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e;
    if ($('#page-dashboard').classList.contains('active-page')) renderBanners();
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    $('#installBanner')?.remove();
  });
}
