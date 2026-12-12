import type { Express } from 'express';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPool } from '../src/db/client.js';
import { zonedParts } from '../src/lib/time.js';
import {
  createClassWith,
  createCourseIn,
  createTestApp,
  createUser,
  joinAs,
  resetDb,
  type TestClass,
} from './helpers.js';

let app: Express;
let cls: TestClass;
beforeAll(() => {
  app = createTestApp();
});
beforeEach(async () => {
  await resetDb();
  cls = await createClassWith(app);
});

const meeting = (over = {}) => ({
  dayOfWeek: 1,
  startTime: '08:00',
  endTime: '09:40',
  room: 'R.301',
  ...over,
});

describe('mata kuliah', () => {
  it('kosma membuat, mengubah, menghapus; anggota 403; bukan anggota 404', async () => {
    const path = `/api/classes/${cls.id}/courses`;
    const body = { name: 'Basis Data', code: 'IF301', lecturer: 'Bu Rina', meetings: [meeting()] };
    const res = await cls.kosma.agent.post(path).send(body);
    expect(res.status).toBe(201);
    expect(res.body.course).toMatchObject({ ...body, pjs: [], isPj: false, archived: false });
    const one = `${path}/${res.body.course.id}`;

    const member = await joinAs(app, cls);
    const outsider = await createUser(app);
    for (const [who, read, write] of [
      [member, 200, 403],
      [outsider, 404, 404],
    ] as const) {
      expect((await who.agent.get(one)).status).toBe(read);
      expect((await who.agent.post(path).send(body)).status).toBe(write);
      expect((await who.agent.patch(one).send({ name: 'X' })).status).toBe(write);
      expect((await who.agent.delete(one)).status).toBe(write);
      expect((await who.agent.put(`${one}/pjs`).send({ userIds: [] })).status).toBe(write);
    }
    // Mengubah nama saja tidak menghapus jadwal.
    const renamed = await cls.kosma.agent.patch(one).send({ name: 'Basis Data II' });
    expect(renamed.body.course).toMatchObject({ name: 'Basis Data II', meetings: [meeting()] });
    const cleared = await cls.kosma.agent.patch(one).send({ meetings: [] });
    expect(cleared.body.course.meetings).toEqual([]);
    expect((await cls.kosma.agent.delete(one)).status).toBe(204);
    expect((await cls.kosma.agent.get(one)).status).toBe(404);
  });

  it('mata kuliah kelas lain tidak bisa dijangkau lewat kelas sendiri', async () => {
    const other = await createClassWith(app);
    const course = await createCourseIn(other);
    const path = `/api/classes/${cls.id}/courses/${course.id}`;
    expect((await cls.kosma.agent.get(path)).status).toBe(404);
    expect((await cls.kosma.agent.patch(path).send({ name: 'X' })).status).toBe(404);
    expect((await cls.kosma.agent.delete(path)).status).toBe(404);
  });

  it('validasi jadwal: jam terbalik, lebih dari 7 pertemuan', async () => {
    const path = `/api/classes/${cls.id}/courses`;
    const flip = await cls.kosma.agent
      .post(path)
      .send({ name: 'A', meetings: [meeting({ startTime: '10:00', endTime: '09:00' })] });
    expect(flip.body.error.fields['meetings.0.endTime']).toBeTruthy();
    const many = await cls.kosma.agent.post(path).send({ name: 'A', meetings: Array(8).fill(meeting()) });
    expect(many.body.error.fields.meetings).toContain('7');
  });

  it('PJ harus anggota aktif, maksimal 5, dan hilang saat anggota keluar', async () => {
    const course = await createCourseIn(cls);
    const path = `/api/classes/${cls.id}/courses/${course.id}`;
    const member = await joinAs(app, cls, 'Pj Satu');
    const outsider = await createUser(app);
    await cls.kosma.agent.patch(`/api/classes/${cls.id}`).send({ joinMode: 'approval' });
    const pending = await joinAs(app, cls);
    for (const u of [outsider, pending]) {
      const bad = await cls.kosma.agent.put(`${path}/pjs`).send({ userIds: [member.user.id, u.user.id] });
      expect(bad.status).toBe(400);
      expect(bad.body.error.fields.userIds).toBeTruthy();
    }
    const ok = await cls.kosma.agent
      .put(`${path}/pjs`)
      .send({ userIds: [member.user.id, member.user.id, cls.kosma.user.id] });
    expect(ok.body.course.pjs.map((p: { name: string }) => p.name)).toEqual(['Kosma Uji', 'Pj Satu']);
    const detail = (await member.agent.get(`/api/classes/${cls.id}`)).body.class;
    expect(detail.courses[0]).toMatchObject({ id: course.id, isPj: true });
    expect((await member.agent.get(path)).body.course.canManage).toBe(true);
    await member.agent.post(`/api/classes/${cls.id}/leave`);
    expect((await cls.kosma.agent.get(path)).body.course.pjs).toHaveLength(1);
  });
});

describe('jadwal gabungan', () => {
  it('pertemuan kelas muncul di /schedule anggota tanpa disalin, tidak di non-anggota', async () => {
    const course = await createCourseIn(cls, { name: 'Basis Data', meetings: [meeting({ dayOfWeek: 2 })] });
    const member = await joinAs(app, cls);
    await member.agent
      .post('/api/schedule')
      .send({ course: 'Les Pribadi', dayOfWeek: 2, startTime: '07:00', endTime: '07:45' });
    const { schedule } = (await member.agent.get('/api/schedule')).body;
    expect(schedule.map((s: { course: string }) => s.course)).toEqual(['Les Pribadi', 'Basis Data']);
    expect(schedule[0]).toMatchObject({ source: 'personal', classId: null });
    expect(schedule[1]).toMatchObject({
      source: 'class',
      classId: cls.id,
      courseId: course.id,
      className: 'IF-5A',
      room: 'R.301',
    });
    const stored = await getPool().query('select course from class_schedules');
    expect(stored.rows).toEqual([{ course: 'Les Pribadi' }]);
    const outsider = await createUser(app);
    expect((await outsider.agent.get('/api/schedule')).body.schedule).toEqual([]);

    // Read-only lewat /schedule, dan perubahan kosma langsung terlihat.
    expect((await member.agent.patch(`/api/schedule/${schedule[1].id}`).send({ room: 'X' })).status).toBe(
      404,
    );
    await cls.kosma.agent
      .patch(`/api/classes/${cls.id}/courses/${course.id}`)
      .send({ meetings: [meeting({ dayOfWeek: 3, room: 'Lab' })] });
    const day3 = (await member.agent.get('/api/schedule?day=3')).body.schedule;
    expect(day3).toHaveLength(1);
    expect(day3[0].room).toBe('Lab');

    await member.agent.post(`/api/classes/${cls.id}/leave`);
    expect((await member.agent.get('/api/schedule?day=3')).body.schedule).toEqual([]);
  });

  it('ikut di /schedule/today dan kalender; diarsipkan atau masih pending → tidak tampil', async () => {
    const day = zonedParts(new Date()).weekday;
    const course = await createCourseIn(cls, {
      meetings: [meeting({ dayOfWeek: day, startTime: '00:00', endTime: '23:59' })],
    });
    const today = async () => (await cls.kosma.agent.get('/api/schedule/today')).body.classes;
    expect(await today()).toMatchObject([{ source: 'class', courseId: course.id }]);
    const month = new Date().toISOString().slice(0, 7);
    const { events } = (await cls.kosma.agent.get(`/api/calendar?month=${month}`)).body;
    expect(events[0]).toMatchObject({ type: 'class', classId: cls.id, courseId: course.id });

    await cls.kosma.agent.patch(`/api/classes/${cls.id}`).send({ joinMode: 'approval' });
    const pending = await joinAs(app, cls);
    expect((await pending.agent.get('/api/schedule')).body.schedule).toEqual([]);
    await cls.kosma.agent.patch(`/api/classes/${cls.id}/courses/${course.id}`).send({ archived: true });
    expect(await today()).toEqual([]);
  });
});
