/** Web Push di sisi browser: deteksi dukungan, subscribe/unsubscribe, sinkron ke server. */
import { get, post } from './api.js';
import { state } from './state.js';

const SUB_ID_KEY = 'cf_push_sub_id';

export function isIos() {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

/**
 * Status dukungan push di perangkat ini:
 * 'ios-install' (iOS belum ditambahkan ke Layar Utama), 'unsupported', 'insecure', atau 'ok'.
 */
export function pushSupport() {
  if (!window.isSecureContext) return 'insecure';
  const hasApis = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (isIos() && !isStandalone()) return 'ios-install';
  return hasApis ? 'ok' : 'unsupported';
}

export const permission = () => ('Notification' in window ? Notification.permission : 'default');

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function vapidKey() {
  if (state.meta?.vapidPublicKey) return state.meta.vapidPublicKey;
  const { key } = await get('/push/vapid-public-key');
  return key;
}

async function registration() {
  return navigator.serviceWorker.ready;
}

export async function currentSubscription() {
  if (pushSupport() !== 'ok') return null;
  const reg = await registration();
  return reg.pushManager.getSubscription();
}

/** ID subscription server untuk perangkat ini (untuk menandai "Perangkat ini"). */
export const thisDeviceId = () => localStorage.getItem(SUB_ID_KEY);

async function saveToServer(sub) {
  const { subscription } = await post('/push/subscriptions', sub.toJSON());
  localStorage.setItem(SUB_ID_KEY, subscription.id);
  return subscription;
}

const sameKey = (sub, key) => {
  const current = sub.options?.applicationServerKey;
  if (!current) return true;
  const a = new Uint8Array(current);
  const b = urlBase64ToUint8Array(key);
  return a.length === b.length && a.every((v, i) => v === b[i]);
};

/** Minta izin, subscribe, dan daftarkan ke server. Melempar Error berbahasa Indonesia bila gagal. */
export async function enablePush() {
  const support = pushSupport();
  if (support !== 'ok') throw new Error('Browser ini belum mendukung notifikasi push.');
  const result = await Notification.requestPermission();
  if (result !== 'granted') {
    throw new Error(
      result === 'denied'
        ? 'Izin notifikasi ditolak. Izinkan lewat pengaturan situs di browser.'
        : 'Izin notifikasi belum diberikan.',
    );
  }
  const key = await vapidKey();
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    });
  }
  return saveToServer(sub);
}

/** Matikan push di perangkat ini (server dulu, lalu browser). */
export async function disablePush() {
  const sub = await currentSubscription();
  if (sub) {
    try {
      await post('/push/unsubscribe', { endpoint: sub.endpoint });
    } finally {
      await sub.unsubscribe();
    }
  }
  localStorage.removeItem(SUB_ID_KEY);
}

/** Lepas subscription browser di perangkat ini tanpa memanggil server (server sudah dihapus). */
export async function forgetThisDevice() {
  const sub = await currentSubscription().catch(() => null);
  if (sub) await sub.unsubscribe();
  localStorage.removeItem(SUB_ID_KEY);
}

/**
 * Setelah login: jika perangkat ini sudah punya subscription dan izin diberikan,
 * daftarkan ulang agar terhubung ke akun yang sedang login.
 */
export async function syncSubscription() {
  try {
    if (pushSupport() !== 'ok' || permission() !== 'granted') return;
    const sub = await currentSubscription();
    if (sub) await saveToServer(sub);
  } catch {
    /* tidak kritis */
  }
}
