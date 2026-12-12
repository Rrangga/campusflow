import type { Express } from 'express';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPool } from '../src/db/client.js';
import { runReminderJob } from '../src/modules/notifications/scheduler.js';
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
let member: LoggedInUser;
let course: { id: string; name: string };
let posts: string;

beforeAll(() => {
  app = createTestApp();
});
beforeEach(async () => {
  await resetDb();
  cls = await createClassWith(app);
  course = await createCourseIn(cls);
  posts = `/api/classes/${cls.id}/courses/${course.id}/posts`;
  pj = await joinAs(app, cls, 'Pj Basdat');
  member = await joinAs(app, cls);
  await cls.kosma.agent
    .put(`/api/classes/${cls.id}/courses/${course.id}/pjs`)
    .send({ userIds: [pj.user.id] });
});

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const info = (over = {}) => ({ kind: 'info', title: 'Ruang pindah', body: 'Pindah ke Lab 2', ...over });
const assignment = (over = {}) => ({
  kind: 'assignment',
  title: 'ERD perpustakaan',
  body: 'Buat ERD minimal 5 entitas.',
  dueAt: inDays(5),
  priority: 'high',
  ...over,
});
const tasksOf = async (u: LoggedInUser) => (await u.agent.get('/api/tasks?status=all')).body.tasks;
const rows = async (sql: string) => (await getPool().query(sql)).rows;

describe('hak posting', () => {
  it('PJ & kosma boleh, anggota 403, bukan anggota 404', async () => {
    const outsider = await createUser(app);
    for (const [who, status] of [
      [pj, 201],
      [cls.kosma, 201],
      [member, 403],
      [outsider, 404],
    ] as const)
      expect((await who.agent.post(posts).send(info())).status).toBe(status);
    // PJ mata kuliah lain tidak punya hak di sini.
    const other = await createCourseIn(cls, { name: 'Jaringan' });
    expect(
      (await pj.agent.post(`/api/classes/${cls.id}/courses/${other.id}/posts`).send(info())).status,
    ).toBe(403);
  });

  it('PJ mengubah posting sendiri & PJ lain, bukan posting kosma; kosma semuanya', async () => {
    const pj2 = await joinAs(app, cls, 'Pj Dua');
    await cls.kosma.agent
      .put(`/api/classes/${cls.id}/courses/${course.id}/pjs`)
      .send({ userIds: [pj.user.id, pj2.user.id] });
    const mine = (await pj.agent.post(posts).send(info())).body.post;
    const theirs = (await cls.kosma.agent.post(posts).send(info())).body.post;
    const edit = (u: LoggedInUser, id: string) => u.agent.patch(`${posts}/${id}`).send({ pinned: true });
    expect((await edit(pj, mine.id)).body.post.pinned).toBe(true);
    expect((await edit(pj2, mine.id)).status).toBe(200);
    expect((await edit(pj, theirs.id)).status).toBe(403);
    expect((await edit(member, mine.id)).status).toBe(403);
    expect((await edit(cls.kosma, mine.id)).status).toBe(200);
    expect((await pj.agent.delete(`${posts}/${theirs.id}`)).status).toBe(403);
    const seen = (await pj.agent.get(`/api/classes/${cls.id}/courses/${course.id}`)).body.posts;
    expect(Object.fromEntries(seen.map((p: { id: string; canEdit: boolean }) => [p.id, p.canEdit]))).toEqual({
      [mine.id]: true,
      [theirs.id]: false,
    });
  });

  it('validasi: judul, tautan non-https, deadline lewat, jenis', async () => {
    const bad = async (body: object) => (await pj.agent.post(posts).send(body)).body.error.fields;
    expect(await bad(info({ title: '' }))).toHaveProperty('title');
    expect(await bad(info({ links: [{ label: 'x', url: 'javascript:alert(1)' }] }))).toHaveProperty([
      'links.0.url',
    ]);
    expect(await bad(info({ links: Array(6).fill({ label: 'x', url: 'https://a.id' }) }))).toHaveProperty(
      'links',
    );
    expect(await bad(assignment({ dueAt: inDays(-1) }))).toHaveProperty('dueAt');
    expect(await bad({ ...info(), kind: 'lain' })).toHaveProperty('kind');
  });
});

describe('feed', () => {
  it('yang disematkan dulu, lalu terbaru; paginasi before; satu notifikasi per anggota', async () => {
    const pinned = (await pj.agent.post(posts).send(info({ title: 'Pin', pinned: true }))).body.post;
    for (let i = 0; i < 22; i++) await pj.agent.post(posts).send(info({ title: `Info ${i}` }));
    const path = `/api/classes/${cls.id}/courses/${course.id}`;
    const first = (await member.agent.get(path)).body;
    expect(first.posts).toHaveLength(21);
    expect(first.posts[0]).toMatchObject({ id: pinned.id, canEdit: false, authorName: 'Pj Basdat' });
    expect(first.posts[1].title).toBe('Info 21');
    const second = (await member.agent.get(`${path}?before=${first.nextBefore}`)).body;
    expect(second.posts.map((p: { title: string }) => p.title)).toEqual(['Info 1', 'Info 0']);
    expect(second.nextBefore).toBeNull();
    const notes = await rows(`select user_id, title, url from notifications where dedupe_key like
      'class_post:${pinned.id}:%'`);
    expect(notes).toHaveLength(3);
    expect(notes[0]).toMatchObject({
      title: 'Info Basis Data: Pin',
      url: `/#matkul?kelas=${cls.id}&id=${course.id}&post=${pinned.id}`,
    });
  });
});

describe('penugasan', () => {
  it('menjadi tugas semua anggota dengan label kelas, instruksi 1000 karakter, satu notifikasi', async () => {
    const res = await pj.agent.post(posts).send(assignment({ body: 'x'.repeat(1500) }));
    expect(res.status).toBe(201);
    for (const u of [cls.kosma, pj, member]) {
      const [t] = await tasksOf(u);
      expect(t).toMatchObject({
        title: 'ERD perpustakaan',
        course: 'Basis Data',
        priority: 'high',
        status: 'todo',
        assignment: {
          source: 'class',
          className: 'IF-5A',
          courseName: 'Basis Data',
          classId: cls.id,
          courseId: course.id,
          postId: res.body.post.id,
          createdByName: 'Pj Basdat',
        },
      });
      expect(t.description).toHaveLength(1000);
    }
    const notes = await rows(`select title from notifications where kind = 'assignment_new'`);
    expect(notes).toEqual(Array(3).fill({ title: 'Tugas baru · Basis Data: ERD perpustakaan' }));
    expect(await rows(`select 1 from notifications where kind = 'class_post'`)).toEqual([]);
  });

  it('anggota baru menerima yang belum lewat, sekali saja; non-anggota tidak', async () => {
    await pj.agent.post(posts).send(assignment());
    const old = (await pj.agent.post(posts).send(assignment({ title: 'Lama' }))).body.post;
    await getPool().query(`update assignments set due_at = now() - interval '1 day' where id = $1`, [
      old.assignment.id,
    ]);
    await cls.kosma.agent.patch(`/api/classes/${cls.id}`).send({ joinMode: 'approval' });
    const late = await joinAs(app, cls, 'Telat');
    expect(await tasksOf(late)).toEqual([]);
    const approve = () =>
      cls.kosma.agent.patch(`/api/classes/${cls.id}/members/${late.user.id}`).send({ action: 'approve' });
    await approve();
    await approve();
    expect((await tasksOf(late)).map((t: { title: string }) => t.title)).toEqual(['ERD perpustakaan']);
    expect(await rows(`select 1 from notifications where user_id = '${late.user.id}'`)).toHaveLength(1);
    expect(await tasksOf(await createUser(app))).toEqual([]);
  });

  it('edit menyalin isi tanpa mengubah status; tugas turunan read-only', async () => {
    const { post } = (await pj.agent.post(posts).send(assignment())).body;
    const [task] = await tasksOf(member);
    await member.agent.patch(`/api/tasks/${task.id}`).send({ status: 'doing' });
    const dueAt = inDays(9);
    const res = await pj.agent.patch(`${posts}/${post.id}`).send({ title: 'ERD v2', body: 'Baru', dueAt });
    expect(res.body.post).toMatchObject({ title: 'ERD v2', assignment: { dueAt, priority: 'high' } });
    const [after] = await tasksOf(member);
    expect(after).toMatchObject({ title: 'ERD v2', description: 'Baru', dueAt, status: 'doing' });
    const locked = await member.agent.patch(`/api/tasks/${task.id}`).send({ title: 'X' });
    expect(locked.status).toBe(403);
    expect(locked.body.error.code).toBe('ASSIGNED_TASK_READONLY');
    const infoPost = (await pj.agent.post(posts).send(info())).body.post;
    expect((await pj.agent.patch(`${posts}/${infoPost.id}`).send({ dueAt })).status).toBe(400);
    // Nama mata kuliah baru ikut ke tugas.
    await cls.kosma.agent
      .patch(`/api/classes/${cls.id}/courses/${course.id}`)
      .send({ name: 'Basis Data Lanjut' });
    expect((await tasksOf(member))[0].course).toBe('Basis Data Lanjut');
  });

  it('progres hanya agregat dan hanya untuk PJ/kosma', async () => {
    const { post } = (await pj.agent.post(posts).send(assignment())).body;
    const [task] = await tasksOf(member);
    await member.agent.patch(`/api/tasks/${task.id}`).send({ status: 'done' });
    const path = `${posts}/${post.id}/progress`;
    const expected = { total: 3, todo: 2, doing: 0, done: 1 };
    for (const u of [pj, cls.kosma]) expect((await u.agent.get(path)).body).toEqual({ progress: expected });
    expect((await member.agent.get(path)).status).toBe(403);
    const feed = (u: LoggedInUser) => u.agent.get(`/api/classes/${cls.id}/courses/${course.id}`);
    expect((await feed(pj)).body.posts[0].assignment.progress).toEqual(expected);
    const mine = (await feed(member)).body.posts[0].assignment;
    expect(mine).not.toHaveProperty('progress');
    expect(mine.task).toEqual({ id: task.id, status: 'done' });
  });

  it('hapus posting, keluar kelas, hapus mata kuliah: tugas turunan & notifikasinya hilang', async () => {
    const own = await member.agent
      .post('/api/tasks')
      .send({ title: 'Pribadi', course: 'X', dueAt: inDays(2) });
    expect(own.status).toBe(201);
    const { post } = (await pj.agent.post(posts).send(assignment())).body;
    expect((await pj.agent.delete(`${posts}/${post.id}`)).status).toBe(204);
    expect(await tasksOf(pj)).toEqual([]);
    expect(await rows('select 1 from notifications')).toEqual([]);

    await pj.agent.post(posts).send(assignment());
    await member.agent.post(`/api/classes/${cls.id}/leave`);
    expect((await tasksOf(member)).map((t: { title: string }) => t.title)).toEqual(['Pribadi']);
    expect(await tasksOf(pj)).toHaveLength(1);

    await cls.kosma.agent.delete(`/api/classes/${cls.id}/courses/${course.id}`);
    expect(await tasksOf(pj)).toEqual([]);
    expect(await rows('select 1 from assignments')).toEqual([]);
  });

  it('pengingat H-1 berlaku untuk tugas turunan tanpa ganda', async () => {
    await pj.agent.post(posts).send(assignment({ dueAt: new Date(Date.now() + 10 * 3_600_000) }));
    expect((await runReminderJob()).created).toBe(3);
    expect((await runReminderJob()).created).toBe(0);
  });
});
