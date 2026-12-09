import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestApp, createUser, resetDb } from './helpers.js';

const app = createTestApp();

beforeAll(async () => {
  await resetDb();
});
afterEach(() => {
  vi.useRealTimers();
});

interface Ev {
  date: string;
  time: string | null;
  title: string;
  type: string;
}

describe('GET /api/calendar', () => {
  it('jadwal Senin muncul di semua Senin bulan itu; deadline & agenda di tanggal lokal yang benar', async () => {
    const { agent } = await createUser(app);
    await agent
      .post('/api/schedule')
      .send({ course: 'Basis Data', dayOfWeek: 1, startTime: '08:00', endTime: '09:40' });
    await agent
      .post('/api/schedule')
      .send({ course: 'Etika', dayOfWeek: 5, startTime: '13:00', endTime: '14:40' });
    // 23:59 WIB 10 Des = 16:59 UTC 10 Des; 01:00 WIB 11 Des = 18:00 UTC 10 Des (harus tampil 11 Des)
    await agent
      .post('/api/tasks')
      .send({ title: 'Laporan', course: 'Jaringan', dueAt: '2099-03-10T23:59:00+07:00' });
    await agent.post('/api/tasks').send({ title: 'Dini hari', course: 'X', dueAt: '2099-03-10T18:00:00Z' });
    await agent
      .post('/api/tasks')
      .send({ title: 'Bulan lain', course: 'X', dueAt: '2099-04-01T08:00:00+07:00' });
    await agent.post('/api/agendas').send({ title: 'UAS', type: 'exam', date: '2099-03-16', time: '10:00' });
    await agent.post('/api/agendas').send({ title: 'Presentasi', type: 'presentation', date: '2099-03-20' });

    const res = await agent.get('/api/calendar?month=2099-03');
    expect(res.status).toBe(200);
    const events: Ev[] = res.body.events;
    // Maret 2099: 1 Maret = Minggu → Senin: 2, 9, 16, 23, 30
    expect(events.filter((e) => e.title === 'Basis Data').map((e) => e.date)).toEqual([
      '2099-03-02',
      '2099-03-09',
      '2099-03-16',
      '2099-03-23',
      '2099-03-30',
    ]);
    expect(events.filter((e) => e.title === 'Etika')).toHaveLength(4);
    expect(events.find((e) => e.title === 'Laporan')).toMatchObject({
      date: '2099-03-10',
      time: '23:59',
      type: 'deadline',
    });
    expect(events.find((e) => e.title === 'Dini hari')).toMatchObject({ date: '2099-03-11', time: '01:00' });
    expect(events.some((e) => e.title === 'Bulan lain')).toBe(false);
    expect(events.find((e) => e.title === 'UAS')).toMatchObject({
      date: '2099-03-16',
      time: '10:00',
      type: 'exam',
    });
    expect(events.find((e) => e.title === 'Presentasi')).toMatchObject({ type: 'presentation', time: null });
    // urut tanggal lalu jam
    const keys = events.map((e) => `${e.date} ${e.time ?? ''}`);
    expect([...keys].sort()).toEqual(keys);
    const d16 = events.filter((e) => e.date === '2099-03-16').map((e) => e.title);
    expect(d16).toEqual(['Basis Data', 'UAS']);
  });

  it('default bulan berjalan (WIB), validasi format, isolasi', async () => {
    const a = await createUser(app);
    const b = await createUser(app);
    await a.agent
      .post('/api/schedule')
      .send({ course: 'Privat', dayOfWeek: 2, startTime: '08:00', endTime: '09:00' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T18:00:00Z')); // 1 Jan 2027 01:00 WIB
    const res = await a.agent.get('/api/calendar');
    expect(res.body.month).toBe('2027-01');
    vi.useRealTimers();
    expect((await a.agent.get('/api/calendar?month=2026-13')).status).toBe(400);
    const other = await b.agent.get('/api/calendar?month=2026-12');
    expect(other.body.events).toEqual([]);
  });
});

/** Parser iCalendar minimal untuk test: unfold baris, pecah VEVENT jadi map properti. */
function parseIcs(text: string) {
  expect(text.includes('\r\n')).toBe(true);
  for (const line of text.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  const lines = text
    .replace(/\r\n[ \t]/g, '')
    .split('\r\n')
    .filter(Boolean);
  expect(lines[0]).toBe('BEGIN:VCALENDAR');
  expect(lines.at(-1)).toBe('END:VCALENDAR');
  const events: Array<Record<string, string>> = [];
  let cur: Record<string, string> | null = null;
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') cur = {};
    else if (l === 'END:VEVENT') {
      events.push(cur!);
      cur = null;
    } else if (cur) {
      const i = l.indexOf(':');
      cur[l.slice(0, i).split(';')[0]!] = l.slice(i + 1);
      cur[`${l.slice(0, i).split(';')[0]!}#raw`] = l;
    }
  }
  return { lines, events };
}

describe('Ekspor .ics & feed bertoken', () => {
  const NOW = new Date('2026-12-09T05:00:00Z'); // Rabu 12:00 WIB

  it('export.ics: deadline belum selesai + agenda (berjam & seharian), milik sendiri saja', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const { agent } = await createUser(app);
    const other = await createUser(app);
    const t = (
      await agent.post('/api/tasks').send({
        title: 'Laporan, Jaringan; "final"',
        course: 'Jarkom',
        dueAt: '2026-12-10T23:59:00+07:00',
        priority: 'high',
      })
    ).body.task;
    const done = (
      await agent.post('/api/tasks').send({ title: 'Beres', course: 'X', dueAt: '2026-12-11T10:00:00+07:00' })
    ).body.task;
    await agent.patch(`/api/tasks/${done.id}`).send({ status: 'done' });
    await agent
      .post('/api/agendas')
      .send({ title: 'UTS Kalkulus', type: 'exam', date: '2026-12-15', time: '13:00' });
    await agent.post('/api/agendas').send({ title: 'Libur', type: 'other', date: '2026-12-25' });
    await agent.post('/api/agendas').send({ title: 'Lampau', type: 'other', date: '2026-12-01' });
    await other.agent
      .post('/api/tasks')
      .send({ title: 'Rahasia', course: 'X', dueAt: '2026-12-10T10:00:00+07:00' });

    const res = await agent.get('/api/calendar/export.ics');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/calendar; charset=utf-8');
    expect(res.headers['content-disposition']).toContain('campusflow.ics');
    const { lines, events } = parseIcs(res.text);
    expect(lines).toContain('VERSION:2.0');
    expect(lines.some((l) => l.startsWith('PRODID:') && l.includes('CampusFlow'))).toBe(true);
    expect(res.text).not.toContain('Rahasia');
    expect(res.text).not.toContain('Beres');
    expect(res.text).not.toContain('Lampau');
    expect(events).toHaveLength(3);

    const dl = events.find((e) => e.UID === `task-${t.id}@campusflow`)!;
    expect(dl.SUMMARY).toBe(String.raw`Deadline: Laporan\, Jaringan\; "final"`);
    expect(dl.DTEND).toBe('20261210T165900Z');
    expect(dl.DTSTART).toBe('20261210T162900Z');
    expect(dl.DESCRIPTION).toContain('Prioritas: tinggi');

    const exam = events.find((e) => e.SUMMARY === 'Ujian: UTS Kalkulus')!;
    expect(exam.DTSTART).toBe('20261215T060000Z');
    expect(exam.DTEND).toBe('20261215T070000Z');
    const allDay = events.find((e) => e.SUMMARY === 'Agenda: Libur')!;
    expect(allDay['DTSTART#raw']).toBe('DTSTART;VALUE=DATE:20261225');
    expect(allDay['DTEND#raw']).toBe('DTEND;VALUE=DATE:20261226');
  });

  it('export.ics butuh login', async () => {
    const { default: request } = await import('supertest');
    expect((await request(app).get('/api/calendar/export.ics')).status).toBe(401);
  });

  it('feed: buat token → URL publik bisa diakses; rotasi mematikan token lama; nonaktifkan → 404', async () => {
    const { default: request } = await import('supertest');
    const { agent } = await createUser(app);
    await agent.post('/api/agendas').send({ title: 'Seminar', type: 'presentation', date: '2027-01-05' });
    const me0 = await agent.get('/api/auth/me');
    expect(me0.body.user.calendarFeedEnabled).toBe(false);

    const r1 = await agent.post('/api/calendar/feed-token');
    expect(r1.status).toBe(200);
    const url1 = new URL(r1.body.url);
    expect(url1.origin).toBe(process.env.APP_ORIGIN ?? 'http://localhost:3000');
    expect(url1.pathname).toMatch(/^\/cal\/[A-Za-z0-9_-]{43}\.ics$/);
    expect((await agent.get('/api/auth/me')).body.user.calendarFeedEnabled).toBe(true);

    const feed = await request(app).get(url1.pathname);
    expect(feed.status).toBe(200);
    expect(feed.headers['content-type']).toBe('text/calendar; charset=utf-8');
    expect(feed.headers['cache-control']).toBe('private, max-age=900');
    expect(feed.text).toContain('SUMMARY:Presentasi: Seminar');

    const r2 = await agent.post('/api/calendar/feed-token');
    const url2 = new URL(r2.body.url);
    expect(url2.pathname).not.toBe(url1.pathname);
    expect((await request(app).get(url1.pathname)).status).toBe(404);
    expect((await request(app).get(url2.pathname)).status).toBe(200);

    expect((await agent.delete('/api/calendar/feed-token')).status).toBe(204);
    expect((await request(app).get(url2.pathname)).status).toBe(404);
    expect((await agent.get('/api/auth/me')).body.user.calendarFeedEnabled).toBe(false);
  });

  it('token feed disimpan sebagai hash; token sembarang → 404', async () => {
    const { default: request } = await import('supertest');
    const { getPool } = await import('../src/db/client.js');
    const { agent, user } = await createUser(app);
    const { url } = (await agent.post('/api/calendar/feed-token')).body;
    const token = /\/cal\/(.+)\.ics$/.exec(url)![1]!;
    const { rows } = await getPool().query('select ics_token from users where id = $1', [user.id]);
    expect(rows[0].ics_token).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].ics_token).not.toContain(token);
    expect((await request(app).get('/cal/' + 'a'.repeat(43) + '.ics')).status).toBe(404);
    expect((await request(app).get('/cal/pendek.ics')).status).toBe(404);
    expect((await request(app).get(`/cal/${token}`)).status).toBe(404);
  });
});
