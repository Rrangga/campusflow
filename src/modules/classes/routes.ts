import { Router } from 'express';
import type { Env } from '../../config/env.js';
import { localDateString } from '../../lib/time.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import type { RateLimiters } from '../../middleware/rate-limit.js';
import {
  requireCourse,
  requireCourseManager,
  requireKosma,
  requireMember,
  type ClassAccess,
} from './access.js';
import {
  attendanceHistory,
  attendanceOn,
  confirmAttendance,
  reportAttendance,
  verifyAttendance,
} from './attendance.js';
import { courseView, createCourse, deleteCourse, listCourses, setPjs, updateCourse } from './courses.js';
import {
  attendanceQuery,
  attendanceSchema,
  createClassSchema,
  createCourseSchema,
  createPostSchema,
  deleteClassSchema,
  feedQuery,
  joinSchema,
  memberActionSchema,
  pjsSchema,
  updateClassSchema,
  updateCourseSchema,
  updatePostSchema,
} from './schemas.js';
import { classOverview } from './overview.js';
import {
  createPost,
  deletePost,
  listPosts,
  postProgress,
  postView,
  requireEditablePost,
  updatePost,
} from './posts.js';
import {
  approveMember,
  classDetail,
  createClass,
  deleteClass,
  joinClass,
  leaveClass,
  listClasses,
  listMembers,
  previewClass,
  regenerateCode,
  removeMember,
  transferKosma,
  updateClass,
} from './service.js';

export function classesRouter(env: Env, limits: RateLimiters): Router {
  const router = Router();
  const detail = async (access: ClassAccess, userId: string) => ({
    ...(await classDetail(access, env)),
    courses: await listCourses(access.cls.id, userId),
  });

  // Publik: dibuka dari tautan ajakan sebelum login.
  router.get('/classes/preview/:code', limits.classPreview, async (req, res) => {
    res.json({ class: await previewClass(req.params.code, env) });
  });

  router.use('/classes', requireAuth);

  router.get('/classes', async (req, res) => {
    res.json({ classes: await listClasses(currentUser(req).id) });
  });

  router.get('/classes/overview', async (req, res) => {
    res.json(await classOverview(currentUser(req)));
  });

  router.post('/classes', async (req, res) => {
    const input = parseOrThrow(createClassSchema, req.body);
    const user = currentUser(req);
    res.status(201).json({ class: await detail(await createClass(user, input, env), user.id) });
  });

  router.post('/classes/join', limits.classJoinIp, limits.classJoinUser, async (req, res) => {
    const { code } = parseOrThrow(joinSchema, req.body);
    res.json(await joinClass(currentUser(req), code, env));
  });

  router.get('/classes/:id', async (req, res) => {
    const userId = currentUser(req).id;
    res.json({ class: await detail(await requireMember(userId, req.params.id), userId) });
  });

  router.patch('/classes/:id', async (req, res) => {
    const userId = currentUser(req).id;
    const access = await requireKosma(userId, req.params.id);
    const cls = await updateClass(access.cls, parseOrThrow(updateClassSchema, req.body));
    res.json({ class: await detail({ ...access, cls }, userId) });
  });

  router.delete('/classes/:id', async (req, res) => {
    const { cls } = await requireKosma(currentUser(req).id, req.params.id);
    await deleteClass(cls, parseOrThrow(deleteClassSchema, req.body).confirmName);
    res.status(204).end();
  });

  router.post('/classes/:id/code/regenerate', async (req, res) => {
    const userId = currentUser(req).id;
    const access = await requireKosma(userId, req.params.id);
    res.json({ class: await detail({ ...access, cls: await regenerateCode(access.cls) }, userId) });
  });

  router.post('/classes/:id/leave', async (req, res) => {
    await leaveClass(req.params.id, currentUser(req).id);
    res.status(204).end();
  });

  router.get('/classes/:id/members', async (req, res) => {
    res.json(await listMembers(await requireMember(currentUser(req).id, req.params.id)));
  });

  router.patch('/classes/:id/members/:userId', async (req, res) => {
    const user = currentUser(req);
    const access = await requireKosma(user.id, req.params.id);
    const { action } = parseOrThrow(memberActionSchema, req.body);
    if (action === 'approve') await approveMember(access, req.params.userId, env);
    else await transferKosma(access, user.id, req.params.userId, env);
    res.json(await listMembers(await requireMember(user.id, access.cls.id)));
  });

  router.delete('/classes/:id/members/:userId', async (req, res) => {
    await removeMember(await requireKosma(currentUser(req).id, req.params.id), req.params.userId);
    res.status(204).end();
  });

  // ---------- Mata kuliah ----------

  router.post('/classes/:id/courses', async (req, res) => {
    const { cls } = await requireKosma(currentUser(req).id, req.params.id);
    const course = await createCourse(cls.id, parseOrThrow(createCourseSchema, req.body));
    res.status(201).json({ course: await courseView(course, currentUser(req).id) });
  });

  router.get('/classes/:id/courses/:courseId', async (req, res) => {
    const userId = currentUser(req).id;
    const access = await requireCourse(userId, req.params.id, req.params.courseId);
    const { cls, role, course, canManage } = access;
    const { before } = parseOrThrow(feedQuery, req.query);
    const today = localDateString(new Date());
    const [report = null] = await attendanceOn([course.id], today, userId);
    res.json({
      class: { id: cls.id, name: cls.name, role },
      course: { ...(await courseView(course, userId)), canManage },
      attendance: { today, report },
      ...(await listPosts(access, userId, before)),
    });
  });

  router.patch('/classes/:id/courses/:courseId', async (req, res) => {
    const userId = currentUser(req).id;
    await requireKosma(userId, req.params.id);
    const { course } = await requireCourse(userId, req.params.id, req.params.courseId);
    const updated = await updateCourse(course, parseOrThrow(updateCourseSchema, req.body));
    res.json({ course: await courseView(updated, userId) });
  });

  router.delete('/classes/:id/courses/:courseId', async (req, res) => {
    const userId = currentUser(req).id;
    await requireKosma(userId, req.params.id);
    const { course } = await requireCourse(userId, req.params.id, req.params.courseId);
    await deleteCourse(course.id);
    res.status(204).end();
  });

  router.put('/classes/:id/courses/:courseId/pjs', async (req, res) => {
    const userId = currentUser(req).id;
    await requireKosma(userId, req.params.id);
    const { course } = await requireCourse(userId, req.params.id, req.params.courseId);
    await setPjs(course, parseOrThrow(pjsSchema, req.body).userIds);
    res.json({ course: await courseView(course, userId) });
  });

  // ---------- Posting & penugasan ----------

  const posts = '/classes/:id/courses/:courseId/posts';

  router.post(posts, async (req, res) => {
    const userId = currentUser(req).id;
    const access = await requireCourseManager(userId, req.params.id, req.params.courseId);
    const post = await createPost(access, userId, parseOrThrow(createPostSchema, req.body));
    res.status(201).json({ post: await postView(access, userId, post) });
  });

  router.patch(`${posts}/:postId`, async (req, res) => {
    const userId = currentUser(req).id;
    const access = await requireCourseManager(userId, req.params.id, req.params.courseId);
    const post = await requireEditablePost(access, userId, req.params.postId);
    const updated = await updatePost(post, parseOrThrow(updatePostSchema, req.body));
    res.json({ post: await postView(access, userId, updated) });
  });

  router.delete(`${posts}/:postId`, async (req, res) => {
    const userId = currentUser(req).id;
    const access = await requireCourseManager(userId, req.params.id, req.params.courseId);
    await deletePost(await requireEditablePost(access, userId, req.params.postId));
    res.status(204).end();
  });

  router.get(`${posts}/:postId/progress`, async (req, res) => {
    const access = await requireCourseManager(currentUser(req).id, req.params.id, req.params.courseId);
    res.json({ progress: await postProgress(access, req.params.postId) });
  });

  // ---------- Kehadiran dosen ----------

  const attendance = '/classes/:id/courses/:courseId/attendance';

  router.get(attendance, async (req, res) => {
    const userId = currentUser(req).id;
    const { course } = await requireCourse(userId, req.params.id, req.params.courseId);
    const { limit } = parseOrThrow(attendanceQuery, req.query);
    res.json({ reports: await attendanceHistory(course.id, userId, limit) });
  });

  router.post(attendance, async (req, res) => {
    const user = currentUser(req);
    const access = await requireCourse(user.id, req.params.id, req.params.courseId);
    const result = await reportAttendance(access, user, parseOrThrow(attendanceSchema, req.body));
    res.status(result.created ? 201 : 200).json({ report: result.report });
  });

  router.post(`${attendance}/:reportId/confirm`, async (req, res) => {
    const userId = currentUser(req).id;
    const access = await requireCourse(userId, req.params.id, req.params.courseId);
    res.json({ report: await confirmAttendance(access, userId, req.params.reportId) });
  });

  router.post(`${attendance}/:reportId/verify`, async (req, res) => {
    const userId = currentUser(req).id;
    const access = await requireCourseManager(userId, req.params.id, req.params.courseId);
    res.json({ report: await verifyAttendance(access, userId, req.params.reportId) });
  });

  return router;
}
