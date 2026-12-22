/* global document, getComputedStyle, innerWidth */
/**
 * Audit tata letak: teks bertumpuk, halaman meluber ke samping, dan teks yang terjepit jadi satu kata per baris.
 * Jalankan saat app dev menyala:  node scripts/ui-audit.mjs
 *   BASE=http://localhost:3000 LOGIN=demo@campusflow.local PASS=... ROUTES=dashboard,tasks WIDTHS=360,834 SHOTS=./tmp-shots
 * Keluar dengan kode 1 bila ada temuan. Playwright bukan dependency proyek: jalankan dari image playwright (lihat AGENTS.md §6).
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const env = process.env;
const BASE = env.BASE ?? 'http://localhost:3000';
const ROUTES = (env.ROUTES ?? 'dashboard,tasks,calendar,schedule,notifications,profile').split(',');
const WIDTHS = (env.WIDTHS ?? '360,460,834,1100,1440').split(',').map(Number);

function probe() {
  const label = (e) => `${e.tagName.toLowerCase()}.${e.className} "${e.textContent.trim().slice(0, 32)}"`;
  const clip = (r, c) => ({
    left: Math.max(r.left, c.left),
    right: Math.min(r.right, c.right),
    top: Math.max(r.top, c.top),
    bottom: Math.min(r.bottom, c.bottom),
  });
  const items = [];
  for (const e of document.querySelectorAll('body *')) {
    if (
      !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
      e.closest('.sr-only,.toast')
    )
      continue;
    let rects = [];
    for (const n of e.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      rects.push(...range.getClientRects());
    }
    if (!rects.length) continue;
    const lines = rects.length;
    for (let p = e; p && p !== document.body; p = p.parentElement)
      if (getComputedStyle(p).overflowX !== 'visible') {
        const box = p.getBoundingClientRect();
        rects = rects.map((r) => clip(r, box)).filter((r) => r.right > r.left && r.bottom > r.top);
      }
    items.push({ e, rects, lines, layer: e.closest('.bottom-nav,.topbar,.modal,.menu,.sidebar,.fab') });
  }
  const out = [];
  const over = document.documentElement.scrollWidth - innerWidth;
  if (over > 0) out.push(`meluber ${over}px ke samping`);
  for (const { e, lines } of items)
    if (
      getComputedStyle(e).webkitLineClamp === 'none' &&
      lines >= 4 &&
      e.textContent.trim().length / lines < 9
    )
      out.push(`terjepit: ${label(e)}`);
  items.forEach((a, i) => {
    for (const b of items.slice(i + 1))
      if (
        a.layer === b.layer &&
        a.rects.some((x) =>
          b.rects.some((y) => {
            const c = clip(x, y);
            return c.right - c.left > 3 && c.bottom - c.top > 5;
          }),
        )
      )
        out.push(`bertumpuk: ${label(a.e)}  ×  ${label(b.e)}`);
  });
  return out;
}

const browser = await chromium.launch(env.CHROME ? { executablePath: env.CHROME } : {});
let total = 0;
if (env.SHOTS) mkdirSync(env.SHOTS, { recursive: true });
try {
  const ctx = await browser.newContext({
    serviceWorkers: 'block',
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
  });
  const login = await ctx.request.post(`${BASE}/api/auth/login`, {
    data: { identifier: env.LOGIN ?? 'demo@campusflow.local', password: env.PASS ?? env.DEMO_PASSWORD },
    headers: { Origin: BASE },
  });
  if (!login.ok()) throw new Error(`Login gagal (${login.status()}). Isi LOGIN dan PASS.`);
  for (const width of WIDTHS) {
    const page = await ctx.newPage();
    await page.setViewportSize({ width, height: 900 });
    for (const route of ROUTES) {
      await page.goto(`${BASE}/?audit=${width}-${encodeURIComponent(route)}#${route}`);
      await page.waitForLoadState('networkidle');
      const found = await page.evaluate(probe);
      total += found.length;
      console.log(`${found.length ? '✗' : '✓'} ${route} @${width}`);
      for (const f of found) console.log(`    ${f}`);
      if (env.SHOTS)
        await page.screenshot({
          path: `${env.SHOTS}/${route.replace(/\W+/g, '_')}-${width}.png`,
          fullPage: true,
        });
    }
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(total ? `${total} temuan` : 'Bersih');
process.exitCode = total ? 1 : 0;
