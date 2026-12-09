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
