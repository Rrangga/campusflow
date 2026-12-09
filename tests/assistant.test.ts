import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { detectIntent, normalize } from '../src/modules/assistant/intent.js';
import { relativeDue } from '../src/modules/assistant/service.js';
import { createTestApp, createUser, ORIGIN, resetDb, type Agent } from './helpers.js';

const app = createTestApp();

describe('normalize()', () => {
  it('lowercase, hapus tanda baca, sinonim, frasa', () => {
    expect(normalize('Ada PR minggu ini??')).toEqual(['ada', 'tugas', 'mingguini']);
    expect(normalize('Kelas BESOK, jam berapa!')).toEqual(['jadwal', 'besok', 'jam', 'berapa']);
    expect(normalize('  Jadwal   kuliah  hari ini ')).toEqual(['jadwal', 'jadwal', 'hariini']);
    expect(normalize('tugas yg telat')).toEqual(['tugas', 'yg', 'terlambat']);
  });
});

describe('detectIntent()', () => {
  const cases: Array<[string, string]> = [
    ['Apa deadline tugas terdekat saya?', 'next_deadline'],
    ['ada pr ga?', 'next_deadline'],
    ['Tenggat terdekat kapan', 'next_deadline'],
    ['Tugas apa saja minggu ini?', 'tasks_this_week'],
    ['deadline pekan ini', 'tasks_this_week'],
    ['Ada tugas yang terlambat?', 'overdue'],
    ['pr yang sudah lewat', 'overdue'],
    ['Apa jadwal kuliah hari ini?', 'schedule_today'],
    ['kelas apa sekarang', 'schedule_today'],
    ['Besok ada kelas apa?', 'schedule_tomorrow'],
    ['jadwal besok', 'schedule_tomorrow'],
    ['Bagaimana progres tugas saya?', 'progress'],
    ['statistik', 'progress'],
    ['Ringkas pengumuman terbaru', 'announcements'],
    ['ada info beasiswa?', 'announcements'],
    ['Halo!', 'greeting'],
    ['selamat pagi', 'greeting'],
    ['kamu bisa apa', 'help'],
    ['xyz qwerty', 'help'],
  ];
  it.each(cases)('%s → %s', (msg, intent) => {
    expect(detectIntent(msg)).toBe(intent);
  });
});

describe('relativeDue()', () => {
  const now = new Date('2026-12-09T05:00:00Z');
  it('menit/jam/hari, lagi/terlambat', () => {
    expect(relativeDue(new Date(now.getTime() + 20 * 60_000), now)).toBe('20 menit lagi');
    expect(relativeDue(new Date(now.getTime() + 5 * 3_600_000), now)).toBe('5 jam lagi');
    expect(relativeDue(new Date(now.getTime() + 50 * 3_600_000), now)).toBe('2 hari lagi');
    expect(relativeDue(new Date(now.getTime() - 3 * 3_600_000), now)).toBe('terlambat 3 jam');
  });
});

// Rabu 9 Des 2026, 12:00 WIB
const NOW = new Date('2026-12-09T05:00:00Z');
const ask = (agent: Agent, message: unknown) => agent.post('/api/assistant').send({ message });

async function addTask(agent: Agent, body: Record<string, unknown>) {
  const res = await agent.post('/api/tasks').send({ course: 'Matkul', priority: 'medium', ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.task;
}

describe('POST /api/assistant', () => {
  let agent: Agent;
  let other: Agent;

  beforeAll(async () => {
    await resetDb();
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    ({ agent } = await createUser(app, { name: 'Andi Pratama' }));
    ({ agent: other } = await createUser(app));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('401 tanpa sesi', async () => {
    const res = await request(app).post('/api/assistant').set('Origin', ORIGIN).send({ message: 'halo' });
    expect(res.status).toBe(401);
  });

  it('validasi pesan kosong dan > 300 karakter', async () => {
    const empty = await ask(agent, '   ');
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields.message).toBe('Pesan wajib diisi');
    const long = await ask(agent, 'a'.repeat(301));
    expect(long.status).toBe(400);
    expect(long.body.error.fields.message).toMatch(/300/);
    const wrongType = await ask(agent, 42);
    expect(wrongType.status).toBe(400);
  });

  it('deadline terdekat: urut, hanya milik sendiri, item terstruktur', async () => {
    await addTask(other, { title: 'Tugas orang lain', dueAt: '2026-12-09T13:00:00+07:00' });
    const none = await ask(agent, 'deadline terdekat?');
    expect(none.body.intent).toBe('next_deadline');
    expect(none.body.reply.text).toMatch(/Tidak ada tugas aktif/);
    expect(none.body.reply.items).toBeUndefined();

    await addTask(agent, { title: 'Esai Etika', dueAt: '2026-12-12T23:59:00+07:00' });
    const t = await addTask(agent, {
      title: 'Laporan Jarkom',
      course: 'Jaringan',
      dueAt: '2026-12-09T15:00:00+07:00',
    });
    await addTask(agent, { title: 'Telat', dueAt: '2026-12-09T08:00:00+07:00' });
    const res = await ask(agent, 'Apa deadline tugas terdekat saya?');
    expect(res.status).toBe(200);
    expect(res.body.intent).toBe('next_deadline');
    expect(res.body.reply.text).toContain('"Laporan Jarkom" (Jaringan), Rabu 9 Des, 15:00 — 3 jam lagi');
    expect(res.body.reply.text).toContain('1 tugas yang sudah lewat deadline');
    expect(res.body.reply.items.map((i: { title: string }) => i.title)).toEqual([
      'Laporan Jarkom',
      'Esai Etika',
    ]);
    expect(res.body.reply.items[0]).toMatchObject({
      detail: 'Jaringan · Rabu 9 Des, 15:00 · 3 jam lagi',
      badge: 'Prioritas sedang',
      link: `#tasks?focus=${t.id}`,
    });
    expect(JSON.stringify(res.body)).not.toContain('Tugas orang lain');
  });

  it('tugas minggu ini: sampai Minggu 23:59 WIB, tanpa yang selesai', async () => {
    await addTask(agent, { title: 'Minggu malam', dueAt: '2026-12-13T23:59:00+07:00' });
    await addTask(agent, { title: 'Senin depan', dueAt: '2026-12-14T00:00:00+07:00' });
    const done = await addTask(agent, { title: 'Sudah beres', dueAt: '2026-12-10T10:00:00+07:00' });
    await agent.patch(`/api/tasks/${done.id}`).send({ status: 'done' });
    await addTask(other, { title: 'Punya orang', dueAt: '2026-12-10T10:00:00+07:00' });
    const res = await ask(agent, 'Tugas apa saja minggu ini?');
    expect(res.body.intent).toBe('tasks_this_week');
    expect(res.body.reply.items.map((i: { title: string }) => i.title)).toEqual(['Minggu malam']);
  });

  it('tugas terlambat', async () => {
    const empty = await ask(agent, 'ada yang telat?');
    expect(empty.body.intent).toBe('overdue');
    expect(empty.body.reply.text).toMatch(/Tidak ada tugas yang terlambat/);
    await addTask(agent, { title: 'Lewat', dueAt: '2026-12-09T10:00:00+07:00' });
    await addTask(other, { title: 'Lewat orang lain', dueAt: '2026-12-09T10:00:00+07:00' });
    const res = await ask(agent, 'tugas yang terlambat');
    expect(res.body.reply.text).toMatch(/Ada 1 tugas/);
    expect(res.body.reply.items[0]).toMatchObject({
      title: 'Lewat',
      detail: expect.stringContaining('terlambat 2 jam'),
    });
  });

  it('jadwal hari ini dan besok (hari WIB)', async () => {
    await agent
      .post('/api/schedule')
      .send({ course: 'Basis Data', dayOfWeek: 3, startTime: '08:00', endTime: '09:40', room: 'A-204' });
    await agent
      .post('/api/schedule')
      .send({ course: 'AI', dayOfWeek: 4, startTime: '10:00', endTime: '11:40' });
    await other
      .post('/api/schedule')
      .send({ course: 'Rahasia', dayOfWeek: 3, startTime: '13:00', endTime: '14:00' });

    const today = await ask(agent, 'Apa jadwal kuliah hari ini?');
    expect(today.body.intent).toBe('schedule_today');
    expect(today.body.reply.text).toBe('Ada 1 kelas hari ini (Rabu):');
    expect(today.body.reply.items).toEqual([
      { title: 'Basis Data', detail: '08:00–09:40 · A-204', link: '#schedule' },
    ]);

    const tomorrow = await ask(agent, 'besok kuliah apa?');
    expect(tomorrow.body.intent).toBe('schedule_tomorrow');
    expect(tomorrow.body.reply.items[0].title).toBe('AI');

    // Rabu 23:30 WIB = Rabu (UTC masih Rabu 16:30) → "besok" = Kamis
    vi.setSystemTime(new Date('2026-12-09T16:30:00Z'));
    const late = await ask(agent, 'jadwal besok');
    expect(late.body.reply.text).toContain('(Kamis)');
    // Kamis 00:30 WIB (UTC masih Rabu) → "hari ini" = Kamis
    vi.setSystemTime(new Date('2026-12-09T17:30:00Z'));
    const after = await ask(agent, 'jadwal hari ini');
    expect(after.body.reply.text).toBe('Ada 1 kelas hari ini (Kamis):');

    const none = await ask(other, 'jadwal besok');
    expect(none.body.reply.text).toMatch(/^Tidak ada kelas besok \(Jumat\)/);
  });

  it('progres', async () => {
    const empty = await ask(agent, 'progres saya');
    expect(empty.body.intent).toBe('progress');
    expect(empty.body.reply.text).toMatch(/belum mencatat tugas/);
    const a = await addTask(agent, { title: 'A', dueAt: '2026-12-10T10:00:00+07:00' });
    await addTask(agent, { title: 'B', dueAt: '2026-12-11T10:00:00+07:00' });
    await agent.patch(`/api/tasks/${a.id}`).send({ status: 'done' });
    const res = await ask(agent, 'Bagaimana progres tugas saya?');
    expect(res.body.reply.text).toBe('Dalam 7 hari terakhir kamu menyelesaikan 1 dari 1 tugas (100%).');
    expect(res.body.reply.items).toEqual([
      { title: 'Belum dikerjakan', detail: '1' },
      { title: 'Sedang dikerjakan', detail: '0' },
      { title: 'Selesai', detail: '1' },
      { title: 'Terlambat', detail: '0' },
    ]);
  });

  it('pengumuman (data contoh)', async () => {
    const res = await ask(agent, 'Ringkas pengumuman terbaru');
    expect(res.body.intent).toBe('announcements');
    expect(res.body.reply.text).toMatch(/data contoh/);
    expect(res.body.reply.items).toHaveLength(3);
    expect(res.body.reply.items[0]).toMatchObject({ badge: 'Akademik', link: '#information' });
  });

  it('sapaan memakai nama depan dan jam WIB; fallback bantuan', async () => {
    const hi = await ask(agent, 'halo');
    expect(hi.body.intent).toBe('greeting');
    expect(hi.body.reply.text).toMatch(/^Selamat siang, Andi! Saya asisten berbasis aturan/);
    expect(hi.body.reply.items.length).toBeGreaterThan(3);
    const help = await ask(agent, 'blablabla');
    expect(help.body.intent).toBe('help');
    expect(help.body.reply.text).toMatch(/asisten berbasis aturan/);
  });

  it('tidak pernah mengembalikan HTML dari input user', async () => {
    await addTask(agent, { title: '<img src=x onerror=alert(1)>', dueAt: '2026-12-10T10:00:00+07:00' });
    const res = await ask(agent, 'deadline <b>terdekat</b>');
    expect(res.body.reply.items[0].title).toBe('<img src=x onerror=alert(1)>');
    expect(res.headers['content-type']).toMatch(/application\/json/);
  });
});
