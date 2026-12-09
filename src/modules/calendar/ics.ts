import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, gte, lte, ne } from 'drizzle-orm';
import { createEvents, type EventAttributes } from 'ics';
import { getDb } from '../../db/client.js';
import { tasks, users, type User } from '../../db/schema.js';
import { PRIORITY_LABEL } from '../../lib/priority.js';
import { DAY_MS, addDays, localDateString, parseDateString, zonedTimeToUtc } from '../../lib/time.js';
import { listAgendas } from '../agenda/service.js';

const TYPE_LABEL = { exam: 'Ujian', presentation: 'Presentasi', other: 'Agenda' } as const;
/** Jendela ekspor: deadline belum selesai 30 hari ke belakang s.d. ~6 bulan ke depan; agenda hari ini s.d. 6 bulan. */
const PAST_DAYS = 30;
const FUTURE_DAYS = 183;
const DEADLINE_BLOCK_MIN = 30;

export const FEED_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const hashFeedToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Buat/rotasi token feed; hanya hash yang disimpan (ADR-020). Kembalikan token mentah. */
export async function rotateFeedToken(userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await getDb()
    .update(users)
    .set({ icsToken: hashFeedToken(token), updatedAt: new Date() })
    .where(eq(users.id, userId));
  return token;
}

export async function disableFeed(userId: string): Promise<void> {
  await getDb().update(users).set({ icsToken: null, updatedAt: new Date() }).where(eq(users.id, userId));
}

export async function userByFeedToken(token: string): Promise<User | null> {
  if (!FEED_TOKEN_RE.test(token)) return null;
  const [u] = await getDb()
    .select()
    .from(users)
    .where(eq(users.icsToken, hashFeedToken(token)));
  return u ?? null;
}

const dateArray = (s: string): [number, number, number] => {
  const p = parseDateString(s)!;
  return [p.year, p.month, p.day];
};

/** Kalender .ics (iCalendar) berisi deadline tugas belum selesai + agenda milik user. */
export async function buildIcs(user: User, origin: string, now = new Date()): Promise<string> {
  const tz = user.timezone;
  const today = localDateString(now, tz);
  const [taskRows, agendaRows] = await Promise.all([
    getDb()
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, user.id),
          ne(tasks.status, 'done'),
          gte(tasks.dueAt, new Date(now.getTime() - PAST_DAYS * DAY_MS)),
          lte(tasks.dueAt, new Date(now.getTime() + FUTURE_DAYS * DAY_MS)),
        ),
      )
      .orderBy(asc(tasks.dueAt))
      .limit(1000),
    listAgendas(user.id, today, addDays(today, FUTURE_DAYS)),
  ]);

  const events: EventAttributes[] = [];
  for (const t of taskRows) {
    const end = t.dueAt.getTime();
    events.push({
      uid: `task-${t.id}@campusflow`,
      title: `Deadline: ${t.title}`,
      description: [
        `Mata kuliah: ${t.course}`,
        `Prioritas: ${PRIORITY_LABEL[t.priority]}`,
        t.description ? `\n${t.description}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      start: end - DEADLINE_BLOCK_MIN * 60_000,
      startInputType: 'utc',
      startOutputType: 'utc',
      end,
      endInputType: 'utc',
      endOutputType: 'utc',
      url: `${origin}/#tasks?focus=${t.id}`,
      categories: ['CampusFlow', 'Deadline'],
      status: 'CONFIRMED',
      busyStatus: 'FREE',
      transp: 'TRANSPARENT',
    });
  }
  for (const a of agendaRows) {
    const base = {
      uid: `agenda-${a.id}@campusflow`,
      title: `${TYPE_LABEL[a.type]}: ${a.title}`,
      description: a.notes ?? undefined,
      categories: ['CampusFlow', TYPE_LABEL[a.type]],
      status: 'CONFIRMED' as const,
    };
    if (a.time) {
      const p = parseDateString(a.date)!;
      const [h, m] = a.time.split(':').map(Number) as [number, number];
      const start = zonedTimeToUtc(p.year, p.month, p.day, h, m, 0, tz).getTime();
      events.push({
        ...base,
        start,
        startInputType: 'utc',
        startOutputType: 'utc',
        end: start + 60 * 60_000,
        endInputType: 'utc',
        endOutputType: 'utc',
      });
    } else {
      events.push({ ...base, start: dateArray(a.date), end: dateArray(addDays(a.date, 1)) });
    }
  }

  const { error, value } = createEvents(events, {
    productId: '-//CampusFlow//Kalender Akademik//ID',
    calName: 'CampusFlow',
  });
  if (error || !value) throw error ?? new Error('gagal membuat .ics');
  return value;
}
