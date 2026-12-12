export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

export const DEFAULT_TZ = 'Asia/Jakarta';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function esc(s) {
  return String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

export function initials(name) {
  return String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((x) => x[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

let toastTimer;
export function toast(msg, ms = 3000) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

export function debounce(fn, ms = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

// ---------- Waktu & timezone ----------
const partsCache = new Map();
function partsFormatter(tz) {
  if (!partsCache.has(tz)) {
    partsCache.set(
      tz,
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        weekday: 'short',
      }),
    );
  }
  return partsCache.get(tz);
}
const WD = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Komponen tanggal/jam lokal di tz. weekday: 1=Senin … 7=Minggu. */
export function zonedParts(date, tz = DEFAULT_TZ) {
  const p = Object.fromEntries(
    partsFormatter(tz)
      .formatToParts(new Date(date))
      .map((x) => [x.type, x.value]),
  );
  return {
    year: +p.year,
    month: +p.month,
    day: +p.day,
    hour: +p.hour,
    minute: +p.minute,
    second: +p.second,
    weekday: WD[p.weekday] ?? 1,
  };
}

const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' lokal di tz. */
export function dateKey(date, tz = DEFAULT_TZ) {
  const p = zonedParts(date, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** 'HH:MM' lokal di tz. */
export function timeKey(date, tz = DEFAULT_TZ) {
  const p = zonedParts(date, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

function tzOffset(ms, tz) {
  const p = zonedParts(new Date(ms), tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** Tanggal 'YYYY-MM-DD' + jam 'HH:MM' lokal di tz → ISO UTC. */
export function zonedToIso(dateStr, timeStr = '00:00', tz = DEFAULT_TZ) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm, 0);
  let ts = guess - tzOffset(guess, tz);
  ts = guess - tzOffset(ts, tz);
  return new Date(ts).toISOString();
}

/** Tambah n hari pada 'YYYY-MM-DD'. */
export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
}

/** Selisih hari kalender (b − a) untuk 'YYYY-MM-DD'. */
export function dayDiff(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / DAY);
}

const fmtCache = new Map();
function fmt(opts, tz) {
  const key = JSON.stringify(opts) + tz;
  if (!fmtCache.has(key)) fmtCache.set(key, new Intl.DateTimeFormat('id-ID', { timeZone: tz, ...opts }));
  return fmtCache.get(key);
}

/** "10 Des 2026" */
export const formatDate = (date, tz = DEFAULT_TZ) =>
  fmt({ day: 'numeric', month: 'short', year: 'numeric' }, tz).format(new Date(date));
/** "10 Des 2026, 23.59" */
export const formatDateTime = (date, tz = DEFAULT_TZ) =>
  `${formatDate(date, tz)}, ${timeKey(date, tz).replace(':', '.')}`;
/** "Rabu, 9 Desember 2026" */
export const formatLongDate = (date, tz = DEFAULT_TZ) =>
  fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, tz).format(new Date(date));
/** "HH:MM(:SS)" → "08.00" */
export const formatClock = (t) => (t ? t.slice(0, 5).replace(':', '.') : '');

/** Salam sesuai jam lokal. */
export function greeting(date = new Date(), tz = DEFAULT_TZ) {
  const h = zonedParts(date, tz).hour;
  if (h >= 4 && h < 11) return 'Selamat pagi';
  if (h >= 11 && h < 15) return 'Selamat siang';
  if (h >= 15 && h < 18) return 'Selamat sore';
  return 'Selamat malam';
}

const WD_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/** "Kam, 10 Des" (zona tz). */
export function shortDate(date, tz = DEFAULT_TZ) {
  const p = zonedParts(date, tz);
  return `${WD_SHORT[p.weekday - 1]}, ${p.day} ${MON_SHORT[p.month - 1]}`;
}
/** 'YYYY-MM-DD' → "Kam, 10 Des". */
export const shortDateKey = (key) => shortDate(`${key}T12:00:00Z`, 'UTC');
/** "23.59" (zona tz). */
export const clock = (date, tz = DEFAULT_TZ) => timeKey(date, tz).replace(':', '.');

/**
 * Pill deadline (REDESIGN §4.5): [label, kelas nada].
 * Terlambat N hari/jam · Hari ini 23.59 / N jam lagi (< 6 jam) · Besok · N hari lagi · Minggu depan · tanggal · Selesai.
 */
export function deadlineInfo(task, now = new Date(), tz = DEFAULT_TZ) {
  if (task.status === 'done') return ['Selesai', 't-done'];
  const due = new Date(task.dueAt);
  const diff = due.getTime() - now.getTime();
  const days = dayDiff(dateKey(now, tz), dateKey(due, tz));
  if (diff < 0) {
    const late = -diff;
    if (late < DAY && days === 0) return [`Terlambat ${Math.max(1, Math.floor(late / HOUR))} jam`, 't-late'];
    return [`Terlambat ${Math.max(1, -days)} hari`, 't-late'];
  }
  if (diff < HOUR) return [`${Math.max(1, Math.ceil(diff / 60000))} menit lagi`, 't-today'];
  if (diff < 6 * HOUR) return [`${Math.floor(diff / HOUR)} jam lagi`, 't-today'];
  if (days === 0) return [`Hari ini ${clock(due, tz)}`, 't-today'];
  if (days === 1) return ['Besok', 't-soon'];
  if (days <= 3) return [`${days} hari lagi`, 't-soon'];
  if (days < 7) return [`${days} hari lagi`, 't-safe'];
  if (days < 14) return ['Minggu depan', 't-safe'];
  return [shortDate(due, tz), 't-safe'];
}

export const STATUS_LABEL = { todo: 'Belum dikerjakan', doing: 'Sedang dikerjakan', done: 'Selesai' };
export const PRIORITY_LABEL = { low: 'Rendah', medium: 'Sedang', high: 'Tinggi' };

/** Pub-sub sederhana antar modul halaman. */
const bus = new EventTarget();
export const on = (name, fn) => bus.addEventListener(name, (e) => fn(e.detail));
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));

/** Status kehadiran dosen: [label, nada pill]. */
export const ATTENDANCE = {
  hadir: ['Hadir', 't-safe'],
  terlambat: ['Terlambat', 't-soon'],
  tidak_hadir: ['Tidak hadir', 't-late'],
  online: ['Mengajar daring', 't-info'],
  diganti_tugas: ['Mengganti kuliah dengan tugas', 't-accent'],
};

/** Alamat halaman mata kuliah, opsional langsung ke satu posting. */
export const courseUrl = (classId, id, postId) =>
  `#matkul?kelas=${encodeURIComponent(classId)}&id=${encodeURIComponent(id)}${postId ? `&post=${encodeURIComponent(postId)}` : ''}`;
