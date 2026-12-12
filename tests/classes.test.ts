import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPool } from '../src/db/client.js';
import { generateCode } from '../src/modules/classes/service.js';
import {
  agentFor,
  classInput,
  createClassWith,
  createTestApp,
  createUser,
  joinAs,
  relaxedLimits,
  resetDb,
  type Agent,
} from './helpers.js';

let app: Express;
beforeAll(() => {
  app = createTestApp();
});
beforeEach(resetDb);

const rows = async (sql: string, params: unknown[] = []) => (await getPool().query(sql, params)).rows;

describe('buat & lihat kelas', () => {
  it('kosma mendapat kode 8 karakter, tautan, dan teks ajakan', async () => {
    const k = await createUser(app);
    const res = await k.agent
      .post('/api/classes')
      .send(classInput({ term: 'Semester 5', description: 'Kelas pagi' }));
    expect(res.status).toBe(201);
    const c = res.body.class;
    expect(c).toMatchObject({
      name: 'IF-5A',
      role: 'kosma',
      memberCount: 1,
      pendingCount: 0,
      joinOpen: true,
    });
    expect(c.joinCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(c.shareLink).toBe(`http://localhost:3000/j/${c.joinCode}`);
    expect(c.shareText).toBe(
      `Gabung kelas IF-5A di CampusFlow
UIN Sunan Gunung Djati Bandung · Teknik Informatika · Semester 5
Kelas pagi

Di sini kita bisa lihat tugas, jadwal, info dari PJ, dan kehadiran dosen dalam satu tempat.
Gabung: ${c.shareLink}
Kode kelas: ${c.joinCode}`,
    );
  });

  it('teks ajakan melewati baris yang kosong', async () => {
    const k = await createUser(app);
    const { shareText } = (await k.agent.post('/api/classes').send(classInput())).body.class;
    expect(shareText).toContain('Bandung · Teknik Informatika\n\nDi sini');
    expect(shareText).not.toContain('null');
  });

  it('validasi, butuh NIM, butuh login', async () => {
    const k = await createUser(app, { nim: undefined });
    const bad = await k.agent.post('/api/classes').send({ name: '' });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields).sort()).toEqual([
      'faculty',
      'name',
      'studyProgram',
      'university',
    ]);
    const noNim = await k.agent.post('/api/classes').send(classInput());
    expect(noNim.status).toBe(409);
    expect(noNim.body.error.code).toBe('NIM_REQUIRED');
    expect((await agentFor(app).post('/api/classes').send(classInput())).status).toBe(401);
  });

  it('batas CLASS_MAX_OWNED dan CLASS_MAX_PER_USER, juga untuk permintaan bersamaan', async () => {
    const small = createTestApp({ CLASS_MAX_OWNED: '2', CLASS_MAX_PER_USER: '3' });
    const k = await createUser(small);
    const all = await Promise.all(
      [1, 2, 3, 4].map((n) => k.agent.post('/api/classes').send(classInput({ name: `K${n}` }))),
    );
    expect(all.map((r) => r.status).sort()).toEqual([201, 201, 409, 409]);
    const a = await createClassWith(small);
    const b = await createClassWith(small);
    expect((await k.agent.post('/api/classes/join').send({ code: a.code })).status).toBe(200);
    const full = await k.agent.post('/api/classes/join').send({ code: b.code });
    expect(full.status).toBe(409);
    expect(full.body.error.code).toBe('CLASS_LIMIT');
    createTestApp();
  });

  it('daftar kelas milik sendiri; pendingCount hanya untuk kosma', async () => {
    const cls = await createClassWith(app, { joinMode: 'approval' });
    const m = await joinAs(app, cls);
    const mine = (await cls.kosma.agent.get('/api/classes')).body.classes;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ role: 'kosma', status: 'active', memberCount: 1, pendingCount: 1 });
    const theirs = (await m.agent.get('/api/classes')).body.classes;
    expect(theirs[0]).toMatchObject({ id: cls.id, role: 'member', status: 'pending' });
    expect(theirs[0]).not.toHaveProperty('pendingCount');
    const other = await createUser(app);
    expect((await other.agent.get('/api/classes')).body.classes).toEqual([]);
  });

  it('kode acak: unik dan hanya memakai alfabet yang ditentukan', () => {
    const codes = new Set(Array.from({ length: 2000 }, generateCode));
    expect(codes.size).toBe(2000);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });
});

describe('matriks hak', () => {
  type Call = [name: string, run: (a: Agent, id: string, memberId: string) => request.Test, member: number];
  const calls: Call[] = [
    ['detail', (a, id) => a.get(`/api/classes/${id}`), 200],
    ['anggota', (a, id) => a.get(`/api/classes/${id}/members`), 200],
    ['ubah', (a, id) => a.patch(`/api/classes/${id}`).send({ name: 'X' }), 403],
    ['kode baru', (a, id) => a.post(`/api/classes/${id}/code/regenerate`), 403],
    ['hapus', (a, id) => a.delete(`/api/classes/${id}`).send({ confirmName: 'IF-5A' }), 403],
    ['setujui', (a, id, m) => a.patch(`/api/classes/${id}/members/${m}`).send({ action: 'approve' }), 403],
    [
      'pindah kosma',
      (a, id, m) => a.patch(`/api/classes/${id}/members/${m}`).send({ action: 'make_kosma' }),
      403,
    ],
    ['keluarkan', (a, id, m) => a.delete(`/api/classes/${id}/members/${m}`), 403],
  ];

  it.each(calls)('%s: bukan anggota & pending → 404, anggota → sesuai matriks', async (_n, run, expected) => {
    const cls = await createClassWith(app);
    const member = await joinAs(app, cls);
    await cls.kosma.agent.patch(`/api/classes/${cls.id}`).send({ joinMode: 'approval' });
    const pending = await joinAs(app, cls);
    const researcher = await createUser(app);
    await getPool().query(`update users set role = 'admin' where id = $1`, [researcher.user.id]);
    expect((await run(researcher.agent, cls.id, member.user.id)).status).toBe(404);
    expect((await run(pending.agent, cls.id, member.user.id)).status).toBe(404);
    expect((await run(member.agent, cls.id, cls.kosma.user.id)).status).toBe(expected);
    expect((await run(cls.kosma.agent, randomUUID(), member.user.id)).status).toBe(404);
    expect((await run(agentFor(app), cls.id, member.user.id)).status).toBe(401);
  });

  it('NIM, kode, dan antrean hanya terlihat oleh kosma', async () => {
    const cls = await createClassWith(app);
    const member = await joinAs(app, cls);
    const detail = (await member.agent.get(`/api/classes/${cls.id}`)).body.class;
    for (const key of ['joinCode', 'shareLink', 'shareText', 'pendingCount'])
      expect(detail).not.toHaveProperty(key);
    const seen = await member.agent.get(`/api/classes/${cls.id}/members`);
    expect(seen.body.members).toHaveLength(2);
    expect(seen.body.members[0].role).toBe('kosma');
    expect(seen.body).not.toHaveProperty('pending');
    expect(seen.text).not.toContain(cls.kosma.input.nim);
    expect(seen.text).not.toContain('@example.com');
    const full = await cls.kosma.agent.get(`/api/classes/${cls.id}/members`);
    expect(full.body.members[1].nim).toBe(member.input.nim);
    expect(full.text).not.toContain('@example.com');
  });
});

describe('gabung', () => {
  it('mode open: langsung aktif, kode tanpa peka huruf besar, idempoten', async () => {
    const cls = await createClassWith(app);
    const m = await createUser(app);
    const code = `${cls.code.slice(0, 4)}-${cls.code.slice(4)}`.toLowerCase();
    for (let i = 0; i < 2; i++) {
      const res = await m.agent.post('/api/classes/join').send({ code });
      expect(res.body).toEqual({ status: 'active', classId: cls.id });
    }
    expect((await m.agent.get(`/api/classes/${cls.id}`)).body.class.memberCount).toBe(2);
  });

  it('mode approval: pending + satu notifikasi ke kosma, lalu disetujui', async () => {
    const cls = await createClassWith(app, { joinMode: 'approval' });
    const m = await joinAs(app, cls, 'Budi Santoso');
    await m.agent.post('/api/classes/join').send({ code: cls.code });
    const notes = await rows(
      `select user_id, title, url from notifications where kind = 'class_join_request'`,
    );
    expect(notes).toEqual([
      {
        user_id: cls.kosma.user.id,
        title: 'Budi Santoso ingin bergabung ke IF-5A',
        url: `/#kelas-detail?id=${cls.id}&tab=anggota`,
      },
    ]);
    const path = `/api/classes/${cls.id}/members/${m.user.id}`;
    expect((await cls.kosma.agent.patch(path).send({ action: 'make_kosma' })).status).toBe(409);
    const ok = await cls.kosma.agent.patch(path).send({ action: 'approve' });
    expect(ok.body.members).toHaveLength(2);
    expect(ok.body.pending).toEqual([]);
    expect((await m.agent.get(`/api/classes/${cls.id}`)).status).toBe(200);
  });

  it('kode salah 404, pendaftaran ditutup 409, kelas penuh 409, tanpa NIM 409', async () => {
    const small = createTestApp({ CLASS_MAX_MEMBERS: '2' });
    const cls = await createClassWith(small);
    const m = await createUser(small);
    for (const code of ['ABCDEFGH', '0O1I0O1I', 'x'])
      expect((await m.agent.post('/api/classes/join').send({ code })).status).toBe(404);
    const noNim = await createUser(small, { nim: undefined });
    const res = await noNim.agent.post('/api/classes/join').send({ code: cls.code });
    expect(res.body.error.code).toBe('NIM_REQUIRED');
    await cls.kosma.agent.patch(`/api/classes/${cls.id}`).send({ joinOpen: false });
    expect((await m.agent.post('/api/classes/join').send({ code: cls.code })).body.error.code).toBe(
      'CLASS_CLOSED',
    );
    await cls.kosma.agent.patch(`/api/classes/${cls.id}`).send({ joinOpen: true });
    const late = await createUser(small);
    const race = await Promise.all(
      [m, late].map((u) => u.agent.post('/api/classes/join').send({ code: cls.code })),
    );
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    createTestApp();
  });

  it('regenerate mematikan kode lama', async () => {
    const cls = await createClassWith(app);
    const res = await cls.kosma.agent.post(`/api/classes/${cls.id}/code/regenerate`);
    expect(res.body.class.joinCode).not.toBe(cls.code);
    const m = await createUser(app);
    expect((await m.agent.post('/api/classes/join').send({ code: cls.code })).status).toBe(404);
    expect((await request(app).get(`/api/classes/preview/${cls.code}`)).status).toBe(404);
    const ok = await m.agent.post('/api/classes/join').send({ code: res.body.class.joinCode });
    expect(ok.status).toBe(200);
  });

  it('pratinjau publik tanpa id atau data anggota', async () => {
    const cls = await createClassWith(app);
    const res = await request(app).get(`/api/classes/preview/${cls.code.toLowerCase()}`);
    expect(res.status).toBe(200);
    expect(res.body.class).toEqual({
      ...classInput(),
      term: null,
      description: null,
      memberCount: 1,
      joinable: true,
      joinMode: 'open',
    });
    expect((await request(app).get('/api/classes/preview/AAAAAAAA')).status).toBe(404);
  });

  it('percobaan gabung dibatasi 10/menit/user', async () => {
    const strict = createTestApp({}, { ...relaxedLimits, classJoinPerUser: 10, classPreviewPerIp: 2 });
    const m = await createUser(strict);
    const tries = [];
    for (let i = 0; i < 11; i++)
      tries.push((await m.agent.post('/api/classes/join').send({ code: 'ABCDEFGH' })).status);
    expect(tries).toEqual([...Array(10).fill(404), 429]);
    const previews = [];
    for (let i = 0; i < 3; i++)
      previews.push((await request(strict).get('/api/classes/preview/ABCDEFGH')).status);
    expect(previews).toEqual([404, 404, 429]);
  });
});

describe('anggota & kosma', () => {
  it('kosma tidak bisa keluar; setelah pindah peran bisa', async () => {
    const cls = await createClassWith(app);
    const m = await joinAs(app, cls);
    expect((await cls.kosma.agent.post(`/api/classes/${cls.id}/leave`)).status).toBe(409);
    const self = `/api/classes/${cls.id}/members/${cls.kosma.user.id}`;
    expect((await cls.kosma.agent.delete(self)).status).toBe(409);
    const moved = await cls.kosma.agent
      .patch(`/api/classes/${cls.id}/members/${m.user.id}`)
      .send({ action: 'make_kosma' });
    expect(moved.status).toBe(200);
    expect((await m.agent.get(`/api/classes/${cls.id}`)).body.class.role).toBe('kosma');
    expect((await cls.kosma.agent.patch(`/api/classes/${cls.id}`).send({ name: 'X' })).status).toBe(403);
    expect((await cls.kosma.agent.post(`/api/classes/${cls.id}/leave`)).status).toBe(204);
    expect((await cls.kosma.agent.get(`/api/classes/${cls.id}`)).status).toBe(404);
  });

  it('keluarkan anggota dan tolak permintaan; id asing 404', async () => {
    const cls = await createClassWith(app);
    const m = await joinAs(app, cls);
    const path = `/api/classes/${cls.id}/members`;
    expect((await cls.kosma.agent.delete(`${path}/${m.user.id}`)).status).toBe(204);
    expect((await cls.kosma.agent.delete(`${path}/${m.user.id}`)).status).toBe(404);
    expect((await cls.kosma.agent.delete(`${path}/bukan-uuid`)).status).toBe(404);
    expect((await m.agent.get(`/api/classes/${cls.id}`)).status).toBe(404);
  });

  it('permintaan yang menunggu bisa dibatalkan sendiri; bukan anggota 404', async () => {
    const cls = await createClassWith(app, { joinMode: 'approval' });
    const m = await joinAs(app, cls);
    expect((await m.agent.post(`/api/classes/${cls.id}/leave`)).status).toBe(204);
    expect((await m.agent.post(`/api/classes/${cls.id}/leave`)).status).toBe(404);
    expect((await m.agent.get('/api/classes')).body.classes).toEqual([]);
  });

  it('hapus kelas butuh nama yang sama', async () => {
    const cls = await createClassWith(app);
    const wrong = await cls.kosma.agent.delete(`/api/classes/${cls.id}`).send({ confirmName: 'if-5a' });
    expect(wrong.body.error.fields.confirmName).toBeTruthy();
    const ok = await cls.kosma.agent.delete(`/api/classes/${cls.id}`).send({ confirmName: 'IF-5A' });
    expect(ok.status).toBe(204);
    expect(await rows('select 1 from classes')).toEqual([]);
  });

  it('hapus akun kosma: ditolak bila ada anggota lain, kelas kosong ikut terhapus', async () => {
    const cls = await createClassWith(app);
    const m = await joinAs(app, cls);
    const bye = () => cls.kosma.agent.delete('/api/me').send({ password: cls.kosma.input.password });
    const blocked = await bye();
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toContain('IF-5A');
    await m.agent.post(`/api/classes/${cls.id}/leave`);
    expect((await bye()).status).toBe(204);
    expect(await rows('select 1 from classes')).toEqual([]);
  });
});

describe('permintaan bersamaan', () => {
  it('calon kosma yang keluar tepat saat perannya dipindahkan tidak meninggalkan kelas tanpa kosma', async () => {
    const cls = await createClassWith(app);
    const { kosma } = cls;
    const target = await joinAs(app, cls);
    // Transaksi "keluar" milik target sedang berjalan ketika kosma menekan Jadikan kosma.
    const leaving = await getPool().connect();
    try {
      await leaving.query('begin');
      await leaving.query('select id from classes where id = $1 for update', [cls.id]);
      await leaving.query('delete from class_members where class_id = $1 and user_id = $2', [
        cls.id,
        target.user.id,
      ]);
      const transfer = kosma.agent
        .patch(`/api/classes/${cls.id}/members/${target.user.id}`)
        .send({ action: 'make_kosma' })
        .then((r) => r);
      await new Promise((r) => setTimeout(r, 300));
      await leaving.query('commit');
      expect((await transfer).status).toBe(404);
    } finally {
      leaving.release();
    }
    const left = await rows("select user_id from class_members where class_id = $1 and role = 'kosma'", [
      cls.id,
    ]);
    expect(left).toEqual([{ user_id: kosma.user.id }]);
  });
});
