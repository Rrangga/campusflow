import type { Express } from 'express';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { isoWeekday, localDateString } from '../src/lib/time.js';
import { createClassWith, createCourseIn, createTestApp, createUser, joinAs, resetDb } from './helpers.js';

let app: Express;
beforeAll(() => {
  app = createTestApp();
});
beforeEach(resetDb);

it('GET /classes/overview: posting terbaru dan kehadiran hari ini hanya dari kelas sendiri', async () => {
  const today = localDateString(new Date());
  const meetings = [{ dayOfWeek: isoWeekday(today), startTime: '08:00', endTime: '09:40' }];
  const cls = await createClassWith(app);
  const course = await createCourseIn(cls, { meetings });
  const other = await createCourseIn(cls, { name: 'Jaringan', meetings });
  const member = await joinAs(app, cls);
  const url = `/api/classes/${cls.id}/courses/${course.id}`;
  for (let i = 1; i <= 5; i++)
    await cls.kosma.agent.post(`${url}/posts`).send({ kind: 'info', title: `Info ${i}`, body: 'isi' });
  await member.agent.post(`${url}/attendance`).send({ meetingDate: today, status: 'terlambat' });

  const { body } = await member.agent.get('/api/classes/overview').expect(200);
  expect(body.classCount).toBe(1);
  expect(body.posts.map((p: { title: string }) => p.title)).toEqual(['Info 5', 'Info 4', 'Info 3', 'Info 2']);
  expect(body.posts[0]).toMatchObject({ courseId: course.id, classId: cls.id, kind: 'info', dueAt: null });
  const byCourse = new Map(
    body.today.map((t: { courseId: string; report: unknown }) => [t.courseId, t.report]),
  );
  expect(byCourse.get(course.id)).toEqual({ status: 'terlambat', verified: false, confirmations: 0 });
  expect(byCourse.get(other.id)).toBeNull();

  const solo = await createUser(app);
  expect((await solo.agent.get('/api/classes/overview')).body).toEqual({
    classCount: 0,
    posts: [],
    today: [],
  });
});
