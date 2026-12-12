import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPool } from '../src/db/client.js';
import { addDays, localDateString } from '../src/lib/time.js';
import {
  createClassWith,
  createCourseIn,
  createTestApp,
  createUser,
  joinAs,
  resetDb,
  type LoggedInUser,
  type TestClass,
} from './helpers.js';

let app: Express;
let cls: TestClass;
let pj: LoggedInUser;
let a: LoggedInUser;
let b: LoggedInUser;
let path: string;
const today = () => localDateString(new Date());

beforeAll(() => {
  app = createTestApp();
});
beforeEach(async () => {
  await resetDb();
  cls = await createClassWith(app);
  const course = await createCourseIn(cls);
  path = `/api/classes/${cls.id}/courses/${course.id}`;
  pj = await joinAs(app, cls, 'Pj Basdat');
  a = await joinAs(app, cls, 'Ani');
  b = await joinAs(app, cls, 'Beni');
  await cls.kosma.agent.put(`${path}/pjs`).send({ userIds: [pj.user.id] });
});

const report = (u: LoggedInUser, over = {}) =>
  u.agent.post(`${path}/attendance`).send({ meetingDate: today(), status: 'hadir', ...over });
const titles = async () =>
  (
    await getPool().query(
      `select u.name, n.title from notifications n join users u on u.id = n.user_id
       where n.kind = 'class_attendance' order by n.created_at, u.name`,
    )
  ).rows;

describe('kehadiran dosen', () => {
  it('laporan anggota belum terverifikasi dan PJ + kosma diberi tahu', async () => {
    const res = await report(a, { status: 'tidak_hadir', note: 'Kelas kosong' });
    expect(res.status).toBe(201);
    expect(res.body.report).toMatchObject({
      meetingDate: today(),
      status: 'tidak_hadir',
      note: 'Kelas kosong',
      verified: false,
      verifiedByName: null,
      confirmations: 0,
      reportedByName: 'Ani',
      mine: { confirmed: false, reported: true },
    });
    const title = 'Ada laporan kehadiran dosen Basis Data, mohon diverifikasi';
    expect(await titles()).toEqual([
      { name: 'Kosma Uji', title },
      { name: 'Pj Basdat', title },
    ]);
    expect((await b.agent.get(path)).body.attendance).toMatchObject({
      today: today(),
      report: { id: res.body.report.id, mine: { reported: false } },
    });
  });

  it('laporan PJ atau kosma langsung terverifikasi dan semua anggota diberi tahu', async () => {
    const res = await report(pj, { status: 'online' });
    expect(res.body.report).toMatchObject({ verified: true, verifiedByName: 'Pj Basdat' });
    expect(await titles()).toEqual(
      ['Ani', 'Beni', 'Kosma Uji', 'Pj Basdat'].map((name) => ({
        name,
        title: 'Basis Data: dosen mengajar daring. Diverifikasi PJ',
      })),
    );
    const k = await report(cls.kosma, { meetingDate: addDays(today(), -1) });
    expect(k.body.report.verified).toBe(true);
  });

  it('konfirmasi sekali per user, bukan pelapor, bukan PJ; laporan kedua anggota 409', async () => {
    const { id } = (await report(a)).body.report;
    const confirm = (u: LoggedInUser) => u.agent.post(`${path}/attendance/${id}/confirm`);
    const ok = await confirm(b);
    expect(ok.body.report).toMatchObject({ confirmations: 1, mine: { confirmed: true }, verified: false });
    expect((await confirm(b)).status).toBe(409);
    expect((await confirm(a)).status).toBe(409);
    expect((await confirm(pj)).status).toBe(403);
    expect((await report(b, { status: 'terlambat' })).status).toBe(409);
  });

  it('verifikasi hanya PJ/kosma dan tidak mengirim notifikasi ganda', async () => {
    const { id } = (await report(a)).body.report;
    const verify = (u: LoggedInUser) => u.agent.post(`${path}/attendance/${id}/verify`);
    expect((await verify(b)).status).toBe(403);
    expect((await verify(await createUser(app))).status).toBe(404);
    expect((await verify(pj)).body.report.verified).toBe(true);
    expect((await verify(cls.kosma)).body.report.verifiedByName).toBe('Pj Basdat');
    const verified = (await titles()).filter((t) => t.title.includes('Diverifikasi'));
    expect(verified).toHaveLength(4);
  });

  it('koreksi oleh PJ mereset konfirmasi, memverifikasi, dan mengabarkan status baru', async () => {
    const { id } = (await report(a)).body.report;
    await b.agent.post(`${path}/attendance/${id}/confirm`);
    const fixed = await report(pj, { status: 'terlambat', note: 'Mulai 08.30' });
    expect(fixed.status).toBe(200);
    expect(fixed.body.report).toMatchObject({
      id,
      status: 'terlambat',
      note: 'Mulai 08.30',
      confirmations: 0,
      verified: true,
      reportedByName: 'Ani',
    });
    await report(pj, { status: 'terlambat', note: 'Mulai 08.40' });
    const verified = (await titles()).filter((t) => t.title.includes('Diverifikasi'));
    expect(verified).toHaveLength(4);
  });

  it('tanggal di luar ±7 hari ditolak; riwayat terbaru dulu; non-anggota 404', async () => {
    for (const n of [-8, 8]) {
      const res = await report(a, { meetingDate: addDays(today(), n) });
      expect(res.body.error.fields.meetingDate).toBeTruthy();
    }
    expect((await report(a, { status: 'bolos' })).body.error.fields.status).toBeTruthy();
    for (const n of [-7, 7]) expect((await report(a, { meetingDate: addDays(today(), n) })).status).toBe(201);
    const list = (await b.agent.get(`${path}/attendance?limit=1`)).body.reports;
    expect(list.map((r: { meetingDate: string }) => r.meetingDate)).toEqual([addDays(today(), 7)]);
    const outsider = await createUser(app);
    expect((await outsider.agent.get(`${path}/attendance`)).status).toBe(404);
    expect((await report(outsider)).status).toBe(404);
    expect((await outsider.agent.post(`${path}/attendance/${randomUUID()}/confirm`)).status).toBe(404);
    expect((await b.agent.post(`${path}/attendance/${randomUUID()}/confirm`)).status).toBe(404);
  });
});
