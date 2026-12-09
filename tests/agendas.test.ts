import { beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createUser, resetDb } from './helpers.js';

const app = createTestApp();

beforeAll(async () => {
  await resetDb();
});

describe('CRUD /api/agendas', () => {
  it('membuat, membaca, filter rentang tanggal, urut tanggal lalu jam', async () => {
    const { agent } = await createUser(app);
    const uas = await agent
      .post('/api/agendas')
      .send({ title: 'UAS Basis Data', type: 'exam', date: '2026-12-15', time: '08:00', notes: 'Ruang 204' });
    expect(uas.status).toBe(201);
    expect(uas.body.agenda).toMatchObject({
      title: 'UAS Basis Data',
      type: 'exam',
      date: '2026-12-15',
      time: '08:00',
      notes: 'Ruang 204',
    });
    await agent.post('/api/agendas').send({ title: 'Presentasi', type: 'presentation', date: '2026-12-15' });
    await agent.post('/api/agendas').send({ title: 'Rapat himpunan', date: '2026-12-01', time: '' });
    await agent.post('/api/agendas').send({ title: 'Januari', date: '2027-01-05' });

    const all = await agent.get('/api/agendas');
    expect(all.body.agendas.map((a: { title: string }) => a.title)).toEqual([
      'Rapat himpunan',
      'Presentasi',
      'UAS Basis Data',
      'Januari',
    ]);
    expect(all.body.agendas[0]).toMatchObject({ type: 'other', time: null });
    const dec = await agent.get('/api/agendas?from=2026-12-10&to=2026-12-31');
    expect(dec.body.agendas.map((a: { title: string }) => a.title)).toEqual(['Presentasi', 'UAS Basis Data']);
    expect((await agent.get(`/api/agendas/${uas.body.agenda.id}`)).body.agenda.title).toBe('UAS Basis Data');
  });

  it('validasi per kolom', async () => {
    const { agent } = await createUser(app);
    const res = await agent
      .post('/api/agendas')
      .send({ title: '', type: 'kuis', date: '2026-02-30', time: '8 pagi' });
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toMatchObject({
      title: 'Judul agenda wajib diisi',
      type: 'Jenis agenda harus ujian, presentasi, atau lainnya',
      date: 'Format tanggal tidak valid (YYYY-MM-DD)',
    });
    expect(res.body.error.fields.time).toBeTruthy();
    expect((await agent.post('/api/agendas').send({})).body.error.fields).toMatchObject({
      title: 'Judul agenda wajib diisi',
      date: 'Tanggal wajib diisi',
    });
  });

  it('PATCH parsial: tidak mengirim time = tidak berubah; time null = dikosongkan; DELETE', async () => {
    const { agent } = await createUser(app);
    const a = (
      await agent.post('/api/agendas').send({ title: 'UTS', type: 'exam', date: '2026-12-20', time: '10:00' })
    ).body.agenda;
    const p1 = await agent.patch(`/api/agendas/${a.id}`).send({ title: 'UTS Jaringan' });
    expect(p1.body.agenda).toMatchObject({ title: 'UTS Jaringan', time: '10:00' });
    const p2 = await agent.patch(`/api/agendas/${a.id}`).send({ time: null });
    expect(p2.body.agenda.time).toBeNull();
    expect((await agent.delete(`/api/agendas/${a.id}`)).status).toBe(204);
    expect((await agent.get(`/api/agendas/${a.id}`)).status).toBe(404);
  });

  it('isolasi data antar user → 404', async () => {
    const a = await createUser(app);
    const b = await createUser(app);
    const ag = (await a.agent.post('/api/agendas').send({ title: 'Privat A', date: '2026-12-20' })).body
      .agenda;
    expect((await b.agent.get(`/api/agendas/${ag.id}`)).status).toBe(404);
    expect((await b.agent.patch(`/api/agendas/${ag.id}`).send({ title: 'x' })).status).toBe(404);
    expect((await b.agent.delete(`/api/agendas/${ag.id}`)).status).toBe(404);
    expect((await b.agent.get('/api/agendas')).body.agendas).toEqual([]);
    expect((await a.agent.get(`/api/agendas/${ag.id}`)).body.agenda.title).toBe('Privat A');
  });
});
