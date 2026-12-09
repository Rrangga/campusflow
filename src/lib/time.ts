/** Utilitas waktu berbasis timezone IANA (default Asia/Jakarta). Semua Date = instant UTC. */

export const DEFAULT_TZ = 'Asia/Jakarta';
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

export interface ZonedParts {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** ISO: 1 = Senin … 7 = Minggu */
  weekday: number;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function zonedParts(date: Date, tz = DEFAULT_TZ): ZonedParts {
  const parts = Object.fromEntries(
    formatter(tz)
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: WEEKDAYS[parts.weekday as string] ?? 1,
  };
}

/** Offset timezone (ms) pada instant tertentu: local = utc + offset. */
export function tzOffsetMs(date: Date, tz = DEFAULT_TZ): number {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Waktu lokal (di tz) → instant UTC. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  tz = DEFAULT_TZ,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  let ts = guess - tzOffsetMs(new Date(guess), tz);
  // Koreksi sekali untuk transisi DST
  const off2 = tzOffsetMs(new Date(ts), tz);
  ts = guess - off2;
  return new Date(ts);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' tanggal lokal di tz. */
export function localDateString(date: Date, tz = DEFAULT_TZ): string {
  const p = zonedParts(date, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** 'HH:MM' jam lokal di tz. */
export function localTimeString(date: Date, tz = DEFAULT_TZ): string {
  const p = zonedParts(date, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function parseDateString(s: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** Awal hari lokal (00:00 di tz) untuk tanggal 'YYYY-MM-DD'. */
export function startOfLocalDate(dateStr: string, tz = DEFAULT_TZ): Date {
  const p = parseDateString(dateStr);
  if (!p) throw new Error(`Tanggal tidak valid: ${dateStr}`);
  return zonedTimeToUtc(p.year, p.month, p.day, 0, 0, 0, tz);
}

/** Tambah n hari ke 'YYYY-MM-DD' (kalender, tanpa timezone). */
export function addDays(dateStr: string, n: number): string {
  const p = parseDateString(dateStr);
  if (!p) throw new Error(`Tanggal tidak valid: ${dateStr}`);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + n));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Hari ISO (1=Senin … 7=Minggu) untuk 'YYYY-MM-DD'. */
export function isoWeekday(dateStr: string): number {
  const p = parseDateString(dateStr);
  if (!p) throw new Error(`Tanggal tidak valid: ${dateStr}`);
  const wd = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  return wd === 0 ? 7 : wd;
}

/** Jumlah hari dalam bulan (month 1–12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 'HH:MM' atau 'HH:MM:SS' → menit sejak 00:00. */
export function timeToMinutes(t: string): number {
  const [h = '0', m = '0'] = t.split(':');
  return Number(h) * 60 + Number(m);
}

const ID_DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const ID_DAYS_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const ID_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const dayName = (isoDay: number) => ID_DAYS[isoDay - 1] ?? '';

/** Contoh: "Kamis 10 Des, 23:59" (waktu lokal tz). */
export function formatDueShort(date: Date, tz = DEFAULT_TZ): string {
  const p = zonedParts(date, tz);
  return `${ID_DAYS[p.weekday - 1]} ${p.day} ${ID_MONTHS_SHORT[p.month - 1]}, ${pad(p.hour)}:${pad(p.minute)}`;
}

/** Contoh: "Kam, 10 Des" (waktu lokal tz). */
export function formatDateShort(date: Date, tz = DEFAULT_TZ): string {
  const p = zonedParts(date, tz);
  return `${ID_DAYS_SHORT[p.weekday - 1]}, ${p.day} ${ID_MONTHS_SHORT[p.month - 1]}`;
}
