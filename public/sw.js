/* CampusFlow service worker.
 * - Precache app shell (naikkan VERSION setiap rilis yang mengubah file statis).
 * - Navigasi & aset: network-first, fallback cache; navigasi offline → /offline.html.
 * - /api/* tidak pernah di-cache.
 * - Web Push: tampilkan notifikasi; klik → fokus tab yang ada atau buka jendela baru.
 */
const VERSION = '2026.12.22-audit-2';
const CACHE = `campusflow-shell-${VERSION}`;

const SHELL = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/css/base.css',
  '/css/components.css',
  '/css/layout.css',
  '/css/offline.css',
  '/css/pages.css',
  '/css/tokens.css',
  '/js/api.js',
  '/js/forms.js',
  '/js/main.js',
  '/js/pages/admin/main.js',
  '/js/pages/admin/survey-results.js',
  '/js/pages/admin/surveys.js',
  '/js/pages/assistant.js',
  '/js/pages/chat.js',
  '/js/pages/auth.js',
  '/js/pages/banners.js',
  '/js/pages/calendar.js',
  '/js/pages/classes/academics.js',
  '/js/pages/classes/common.js',
  '/js/pages/classes/course.js',
  '/js/pages/classes/forms.js',
  '/js/pages/classes/main.js',
  '/js/pages/classes/post-forms.js',
  '/js/pages/classes/share.js',
  '/js/pages/dashboard.js',
  '/js/pages/information.js',
  '/js/pages/join-intent.js',
  '/js/pages/join.js',
  '/js/pages/notifications.js',
  '/js/pages/onboarding.js',
  '/js/pages/profile.js',
  '/js/pages/schedule.js',
  '/js/pages/settings.js',
  '/js/pages/tasks.js',
  '/js/push.js',
  '/js/router.js',
  '/js/state.js',
  '/js/survey-form.js',
  '/js/survey-prompt.js',
  '/js/theme-init.js',
  '/js/ui/confirm.js',
  '/js/ui/cropper.js',
  '/js/ui/data.js',
  '/js/ui/feedback.js',
  '/js/ui/icon.js',
  '/js/ui/markdown.js',
  '/js/ui/menu.js',
  '/js/ui/orbit.js',
  '/js/ui/overlay.js',
  '/js/ui/sched-row.js',
  '/js/ui/sheet.js',
  '/js/ui/task-docs.js',
  '/js/ui/task-row.js',
  '/js/user-ui.js',
  '/js/utils.js',
  '/icons/icon.svg',
  '/icons/sprite.svg?v=2',
  '/icons/icon-192.png',
  '/icons/badge-72.png',
  '/icons/favicon-32.png',
  '/fonts/inter-latin-wght-normal.woff2',
  '/fonts/plus-jakarta-sans-latin-600-normal.woff2',
  '/fonts/plus-jakarta-sans-latin-700-normal.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('campusflow-') && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js' || url.pathname.startsWith('/cal/'))
    return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match('/offline.html')) || Response.error()),
    );
    return;
  }

  // Server menambahkan prefix versi /v-<hash>/ pada aset; cache offline memakai path aslinya.
  const asset = url.pathname.replace(/^\/v-[0-9a-f]{12}(?=\/)/, '');
  // Aset statis: network-first agar selalu versi terbaru; simpan salinan untuk offline.
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok && SHELL.includes(asset)) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(asset, copy));
        }
        return res;
      })
      .catch(async () => (await caches.match(asset)) || Response.error()),
  );
});

self.addEventListener('push', (event) => {
  let data;
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'CampusFlow';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-72.png',
      lang: 'id',
      data: {
        url: typeof data.url === 'string' ? data.url : '/#dashboard',
        notificationId: data.notificationId,
      },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url: rawUrl, notificationId } = event.notification.data || {};
  // Hanya buka URL di origin sendiri.
  let target = new URL('/#dashboard', self.location.origin);
  try {
    const u = new URL(rawUrl || '/', self.location.origin);
    if (u.origin === self.location.origin) target = u;
  } catch {
    /* pakai default */
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = windows.find((c) => new URL(c.url).origin === self.location.origin);
      if (existing) {
        await existing.focus();
        existing.postMessage({
          type: 'notification-click',
          url: target.pathname + target.hash,
          notificationId,
        });
        return;
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});
