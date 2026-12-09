import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestApp, createUser, resetDb, type Agent } from './helpers.js';

const app = createTestApp();

async function addClass(agent: Agent, body: Record<string, unknown>) {
  const res = await agent
    .post('/api/schedule')
    .send({ course: 'Matkul', dayOfWeek: 1, startTime: '08:00', endTime: '09:40', ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.schedule;
}

beforeAll(async () => {
  await resetDb();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('CRUD /api/schedule', () => {
  it('membuat jadwal (warna default) dan urut hari lalu jam mulai', async () => {
    const { agent } = await createUser(app);
    const a = await addClass(agent, {
      course: 'Sistem Terdistribusi',
      dayOfWeek: 3,
      startTime: '10:00',
      endTime: '11:40',
      room: 'Gedung B 301',
      lecturer: 'Ahmad Fauzi, M.T.',
      className: 'IF-5A',
    });
    expect(a).toMatchObject({
      course: 'Sistem Terdistribusi',
      dayOfWeek: 3,
      startTime: '10:00',
      endTime: '11:40',
      color: '#3fb8c9',
      room: 'Gedung B 301',
    });
    await addClass(agent, {
      course: 'AI',
      dayOfWeek: 3,
      startTime: '08:00',
      endTime: '09:40',
      color: '#8D75ED',
    });
    await addClass(agent, { course: 'Basis Data', dayOfWeek: 1 });
    const list = await agent.get('/api/schedule');
    expect(list.body.schedule.map((s: { course: string }) => s.course)).toEqual([
      'Basis Data',
      'AI',
      'Sistem Terdistribusi',
    ]);
    expect(list.body.schedule[1].color).toBe('#8d75ed');
    const day3 = await agent.get('/api/schedule?day=3');
    expect(day3.body.schedule).toHaveLength(2);
  });

  it('validasi: jam selesai harus setelah jam mulai, field wajib, format jam & warna', async () => {
    const { agent } = await createUser(app);
    const bad = await agent
      .post('/api/schedule')
      .send({ course: 'X', dayOfWeek: 2, startTime: '10:00', endTime: '09:00' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields).toEqual({ endTime: 'Jam selesai harus setelah jam mulai' });
    const same = await agent
      .post('/api/schedule')
      .send({ course: 'X', dayOfWeek: 2, startTime: '10:00', endTime: '10:00' });
    expect(same.status).toBe(400);
    const empty = await agent.post('/api/schedule').send({});
    expect(empty.status).toBe(400);
    expect(Object.keys(empty.body.error.fields).sort()).toEqual([
      'course',
      'dayOfWeek',
      'endTime',
      'startTime',
    ]);
    const fmt = await agent
      .post('/api/schedule')
      .send({ course: 'X', dayOfWeek: 8, startTime: '25:00', endTime: '9.40', color: 'merah' });
    expect(fmt.body.error.fields).toMatchObject({
      dayOfWeek: 'Hari harus Senin–Minggu',
      startTime: 'Format jam tidak valid (JJ:MM)',
      endTime: 'Format jam tidak valid (JJ:MM)',
      color: 'Warna harus format #RRGGBB',
    });
  });

  it('PATCH memeriksa urutan jam terhadap nilai tersimpan; DELETE', async () => {
    const { agent } = await createUser(app);
    const c = await addClass(agent, { startTime: '08:00', endTime: '09:40' });
    const bad = await agent.patch(`/api/schedule/${c.id}`).send({ startTime: '10:00' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.endTime).toBe('Jam selesai harus setelah jam mulai');
    const ok = await agent
      .patch(`/api/schedule/${c.id}`)
      .send({ startTime: '10:00', endTime: '11:40', room: '' });
    expect(ok.status).toBe(200);
    expect(ok.body.schedule).toMatchObject({ startTime: '10:00', endTime: '11:40', room: null });
    expect((await agent.delete(`/api/schedule/${c.id}`)).status).toBe(204);
    expect((await agent.get(`/api/schedule/${c.id}`)).status).toBe(404);
  });

  it('isolasi data: user lain → 404 dan tidak terlihat di daftar', async () => {
    const a = await createUser(app);
    const b = await createUser(app);
    const c = await addClass(a.agent, { course: 'Milik A' });
    expect((await b.agent.get(`/api/schedule/${c.id}`)).status).toBe(404);
    expect((await b.agent.patch(`/api/schedule/${c.id}`).send({ course: 'x' })).status).toBe(404);
    expect((await b.agent.delete(`/api/schedule/${c.id}`)).status).toBe(404);
    expect((await b.agent.get('/api/schedule')).body.schedule).toEqual([]);
    expect((await a.agent.get(`/api/schedule/${c.id}`)).body.schedule.course).toBe('Milik A');
  });
});

describe('GET /api/schedule/today', () => {
  it('state done/ongoing/next/later sesuai jam WIB (waktu di-mock)', async () => {
    const { agent } = await createUser(app);
    // Rabu 9 Des 2026 (day 3) & kelas Kamis sebagai pengganggu
    await addClass(agent, { course: 'Pagi', dayOfWeek: 3, startTime: '07:00', endTime: '08:40' });
    await addClass(agent, { course: 'Berlangsung', dayOfWeek: 3, startTime: '09:00', endTime: '10:40' });
    await addClass(agent, { course: 'Siang', dayOfWeek: 3, startTime: '13:00', endTime: '14:40' });
    await addClass(agent, { course: 'Sore', dayOfWeek: 3, startTime: '15:00', endTime: '16:40' });
    await addClass(agent, { course: 'Besok', dayOfWeek: 4, startTime: '08:00', endTime: '09:40' });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T10:00:00+07:00'));
    const res = await agent.get('/api/schedule/today');
    expect(res.status).toBe(200);
    expect(res.body.date).toBe('2026-12-09');
    expect(res.body.dayOfWeek).toBe(3);
    expect(res.body.classes.map((c: { course: string; state: string }) => [c.course, c.state])).toEqual([
      ['Pagi', 'done'],
      ['Berlangsung', 'ongoing'],
      ['Siang', 'next'],
      ['Sore', 'later'],
    ]);

    // 23:30 WIB = 16:30 UTC di hari yang sama → semua selesai
    vi.setSystemTime(new Date('2026-12-09T16:30:00Z'));
    const late = await agent.get('/api/schedule/today');
    expect(late.body.classes.every((c: { state: string }) => c.state === 'done')).toBe(true);

    // 00:30 WIB Kamis = 17:30 UTC Rabu → hari berganti mengikuti WIB
    vi.setSystemTime(new Date('2026-12-09T17:30:00Z'));
    const thu = await agent.get('/api/schedule/today');
    expect(thu.body.dayOfWeek).toBe(4);
    expect(thu.body.classes.map((c: { course: string; state: string }) => [c.course, c.state])).toEqual([
      ['Besok', 'next'],
    ]);
  });
});
