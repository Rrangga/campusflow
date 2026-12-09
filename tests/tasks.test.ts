import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createUser, resetDb, type Agent } from './helpers.js';

const app = createTestApp();
const HOUR = 3_600_000;
const inHours = (h: number) => new Date(Date.now() + h * HOUR).toISOString();

async function addTask(agent: Agent, body: Record<string, unknown>) {
  const res = await agent
    .post('/api/tasks')
    .send({ title: 'Tugas', course: 'Matkul', dueAt: inHours(48), ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.task;
}

beforeAll(async () => {
  await resetDb();
});

describe('S2-01 CRUD /api/tasks', () => {
  it('membuat tugas valid (default prioritas sedang, status todo) dan tampil di daftar', async () => {
    const { agent } = await createUser(app);
    const res = await agent.post('/api/tasks').send({
      title: '  Laporan Praktikum Jaringan ',
      course: 'Jaringan Komputer',
      description: 'Analisis Wireshark',
      dueAt: '2099-12-10T23:59:00+07:00',
    });
    expect(res.status).toBe(201);
    expect(res.body.task).toMatchObject({
      title: 'Laporan Praktikum Jaringan',
      course: 'Jaringan Komputer',
      description: 'Analisis Wireshark',
      dueAt: '2099-12-10T16:59:00.000Z',
      priority: 'medium',
      status: 'todo',
      completedAt: null,
    });
    const list = await agent.get('/api/tasks');
    expect(list.body.tasks.map((t: { id: string }) => t.id)).toContain(res.body.task.id);
    const one = await agent.get(`/api/tasks/${res.body.task.id}`);
    expect(one.status).toBe(200);
    expect(one.body.task.title).toBe('Laporan Praktikum Jaringan');
  });

  it('input tidak lengkap → 400 dengan pesan Indonesia per kolom, tidak tersimpan', async () => {
    const { agent } = await createUser(app);
    const res = await agent.post('/api/tasks').send({ title: '', course: '   ', dueAt: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.fields).toEqual({
      title: 'Nama tugas wajib diisi',
      course: 'Mata kuliah wajib diisi',
      dueAt: 'Tanggal deadline wajib diisi',
    });
    const missing = await agent.post('/api/tasks').send({});
    expect(Object.keys(missing.body.error.fields).sort()).toEqual(['course', 'dueAt', 'title']);
    expect((await agent.get('/api/tasks')).body.tasks).toHaveLength(0);
  });

  it('validasi format: deadline tanpa zona, prioritas/status asing, teks terlalu panjang', async () => {
    const { agent } = await createUser(app);
    const res = await agent.post('/api/tasks').send({
      title: 'x'.repeat(121),
      course: 'Matkul',
      dueAt: '2099-12-10 23:59',
      priority: 'urgent',
      status: 'selesai',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toMatchObject({
      title: 'Nama tugas maksimal 120 karakter',
      dueAt: 'Format deadline tidak valid',
      priority: 'Prioritas harus rendah, sedang, atau tinggi',
      status: 'Status harus belum, proses, atau selesai',
    });
  });

  it('deadline > 1 hari di masa lalu ditolak saat membuat, tapi boleh saat mengedit', async () => {
    const { agent } = await createUser(app);
    const res = await agent.post('/api/tasks').send({ title: 'Lama', course: 'X', dueAt: inHours(-30) });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.dueAt).toBe('Deadline sudah lewat');
    const recent = await addTask(agent, { dueAt: inHours(-2) });
    expect(recent.dueAt).toBeTruthy();
    const edited = await agent.patch(`/api/tasks/${recent.id}`).send({ dueAt: inHours(-72) });
    expect(edited.status).toBe(200);
  });

  it('PATCH parsial; completed_at otomatis saat done dan kosong saat keluar dari done', async () => {
    const { agent } = await createUser(app);
    const t = await addTask(agent, { priority: 'low' });
    const p1 = await agent.patch(`/api/tasks/${t.id}`).send({ title: 'Judul baru', priority: 'high' });
    expect(p1.body.task).toMatchObject({
      title: 'Judul baru',
      priority: 'high',
      course: 'Matkul',
      completedAt: null,
    });
    const done = await agent.patch(`/api/tasks/${t.id}`).send({ status: 'done' });
    expect(done.body.task.status).toBe('done');
    expect(Date.parse(done.body.task.completedAt)).toBeGreaterThan(Date.now() - 60_000);
    const back = await agent.patch(`/api/tasks/${t.id}`).send({ status: 'doing' });
    expect(back.body.task.completedAt).toBeNull();
    const createdDone = await addTask(agent, { status: 'done' });
    expect(createdDone.completedAt).not.toBeNull();
    expect((await agent.patch(`/api/tasks/${t.id}`).send({ unknownField: 1 })).status).toBe(400);
  });

  it('DELETE → 204, lalu 404', async () => {
    const { agent } = await createUser(app);
    const t = await addTask(agent, {});
    expect((await agent.delete(`/api/tasks/${t.id}`)).status).toBe(204);
    expect((await agent.get(`/api/tasks/${t.id}`)).status).toBe(404);
    expect((await agent.delete(`/api/tasks/${t.id}`)).status).toBe(404);
    expect((await agent.get('/api/tasks/bukan-uuid')).status).toBe(404);
  });

  it('tanpa login → 401', async () => {
    const res = await request(app).get('/api/tasks');
    expect(res.status).toBe(401);
  });
});

describe('S2-02 isolasi data', () => {
  it('user B tidak bisa GET/PATCH/DELETE/cycle tugas user A (404) dan list B tidak berisi tugas A', async () => {
    const a = await createUser(app);
    const b = await createUser(app);
    const ta = await addTask(a.agent, { title: 'Rahasia A' });
    await addTask(b.agent, { title: 'Milik B' });

    expect((await b.agent.get(`/api/tasks/${ta.id}`)).status).toBe(404);
    const patch = await b.agent.patch(`/api/tasks/${ta.id}`).send({ title: 'dibajak' });
    expect(patch.status).toBe(404);
    expect(patch.body.error.code).toBe('NOT_FOUND');
    expect((await b.agent.post(`/api/tasks/${ta.id}/cycle-status`)).status).toBe(404);
    expect((await b.agent.delete(`/api/tasks/${ta.id}`)).status).toBe(404);

    const listB = await b.agent.get('/api/tasks');
    expect(listB.body.tasks.map((t: { title: string }) => t.title)).toEqual(['Milik B']);
    const summaryB = await b.agent.get('/api/tasks/summary');
    expect(summaryB.body.total).toBe(1);

    const stillA = await a.agent.get(`/api/tasks/${ta.id}`);
    expect(stillA.body.task.title).toBe('Rahasia A');
  });
});

describe('S2-03 urutan & filter', () => {
  it('tiga tugas deadline berbeda urut naik (T07: 10, 5, 7 Des → 5, 7, 10)', async () => {
    const { agent } = await createUser(app);
    await addTask(agent, { title: 'D10', dueAt: '2099-12-10T23:59:00+07:00' });
    await addTask(agent, { title: 'D05', dueAt: '2099-12-05T23:59:00+07:00' });
    await addTask(agent, { title: 'D07', dueAt: '2099-12-07T23:59:00+07:00' });
    const res = await agent.get('/api/tasks');
    expect(res.body.tasks.map((t: { title: string }) => t.title)).toEqual(['D05', 'D07', 'D10']);
  });

  it('deadline sama → prioritas tinggi sebelum rendah (T08), lalu waktu dibuat', async () => {
    const { agent } = await createUser(app);
    const due = '2099-12-08T23:59:00+07:00';
    await addTask(agent, { title: 'Rendah', priority: 'low', dueAt: due });
    await addTask(agent, { title: 'Sedang-1', priority: 'medium', dueAt: due });
    await addTask(agent, { title: 'Tinggi', priority: 'high', dueAt: due });
    await addTask(agent, { title: 'Sedang-2', priority: 'medium', dueAt: due });
    const res = await agent.get('/api/tasks');
    expect(res.body.tasks.map((t: { title: string }) => t.title)).toEqual([
      'Tinggi',
      'Sedang-1',
      'Sedang-2',
      'Rendah',
    ]);
  });

  it('filter status, active, overdue, q, from/to', async () => {
    const { agent } = await createUser(app);
    const late = await addTask(agent, { title: 'Terlambat', course: 'Basis Data', dueAt: inHours(-3) });
    const doing = await addTask(agent, {
      title: 'Proses',
      course: 'Jaringan',
      dueAt: inHours(10),
      status: 'doing',
    });
    const done = await addTask(agent, {
      title: 'Beres',
      course: 'Basis Data',
      dueAt: inHours(-1),
      status: 'done',
    });
    const later = await addTask(agent, {
      title: 'Nanti 100%_x',
      course: 'Etika',
      dueAt: '2099-01-15T10:00:00+07:00',
    });
    const titles = async (qs: string) =>
      (await agent.get(`/api/tasks?${qs}`)).body.tasks.map((t: { id: string }) => t.id);

    expect(await titles('status=done')).toEqual([done.id]);
    expect(await titles('status=doing')).toEqual([doing.id]);
    expect(await titles('status=todo')).toEqual([late.id, later.id]);
    expect(await titles('status=active')).toEqual([late.id, doing.id, later.id]);
    expect(await titles('status=overdue')).toEqual([late.id]);
    expect(await titles('q=basis')).toEqual([late.id, done.id]);
    expect(await titles('q=PROSES')).toEqual([doing.id]);
    expect(await titles(`q=${encodeURIComponent('100%_')}`)).toEqual([later.id]);
    expect(await titles('from=2099-01-15&to=2099-01-15')).toEqual([later.id]);
    expect(await titles('from=2099-01-16')).toEqual([]);
    expect((await agent.get('/api/tasks?status=aneh')).status).toBe(400);
    expect((await agent.get('/api/tasks?from=kemarin')).status).toBe(400);
  });
});

describe('S2-04 cycle-status & summary', () => {
  it('cycle todo → doing → done → todo', async () => {
    const { agent } = await createUser(app);
    const t = await addTask(agent, {});
    const seq: string[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await agent.post(`/api/tasks/${t.id}/cycle-status`);
      expect(res.status).toBe(200);
      seq.push(res.body.task.status);
      if (res.body.task.status === 'done') expect(res.body.task.completedAt).not.toBeNull();
      else expect(res.body.task.completedAt).toBeNull();
    }
    expect(seq).toEqual(['doing', 'done', 'todo']);
  });

  it('summary: angka benar, nextDeadline, focus top-3, weekly', async () => {
    const { agent } = await createUser(app);
    const empty = await agent.get('/api/tasks/summary');
    expect(empty.body).toEqual({
      total: 0,
      todo: 0,
      doing: 0,
      done: 0,
      overdue: 0,
      nextDeadline: null,
      focus: [],
      weekly: { completed: 0, total: 0 },
    });

    const overdue = await addTask(agent, { title: 'Lewat', dueAt: inHours(-5), priority: 'low' });
    const soonHigh = await addTask(agent, { title: 'Besok tinggi', dueAt: inHours(20), priority: 'high' });
    const soonDoing = await addTask(agent, {
      title: 'Besok proses',
      dueAt: inHours(10),
      priority: 'medium',
      status: 'doing',
    });
    await addTask(agent, { title: 'Minggu depan', dueAt: inHours(24 * 10), priority: 'high' });
    await addTask(agent, { title: 'Selesai', dueAt: inHours(-2), status: 'done' });

    const res = await agent.get('/api/tasks/summary');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 5, todo: 3, doing: 1, done: 1, overdue: 1 });
    expect(res.body.nextDeadline.id).toBe(soonDoing.id);
    // skor: Lewat 100+0=100; Besok tinggi 80+30=110; Besok proses 80+15+5=100 (due lebih awal dari Lewat? tidak: Lewat due lebih awal)
    expect(res.body.focus.map((f: { task: { id: string } }) => f.task.id)).toEqual([
      soonHigh.id,
      overdue.id,
      soonDoing.id,
    ]);
    expect(res.body.focus[0]).toMatchObject({
      score: 110,
      reasons: ['Deadline < 24 jam', 'Prioritas tinggi'],
    });
    // weekly: selesai 7 hari = 1; total = (due di 7 hari terakhir: Lewat, Selesai) ∪ selesai = 2
    expect(res.body.weekly).toEqual({ completed: 1, total: 2 });
  });
});
