import express, { Router } from 'express';
import type { Env } from '../../config/env.js';
import { AppError, notFound, validationError } from '../../lib/errors.js';
import {
  attachmentDisposition,
  cleanFileName,
  detectImageMime,
  detectMaterialMime,
  detectProofMime,
  headerFileName,
  isPdfBuffer,
  MB,
  rawBodyBuffer,
} from '../../lib/files.js';
import { localDateString } from '../../lib/time.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import type { RateLimiters } from '../../middleware/rate-limit.js';
import {
  requireClassAdmin,
  requireCourse,
  requireCourseManager,
  requireKosma,
  requireMember,
  type ClassAccess,
} from './access.js';
import {
  addMaterialFile,
  addMaterialLink,
  assertClassStorage,
  attachLeaveProof,
  createExam,
  deleteCalendarOverride,
  deleteExam,
  deleteMaterial,
  downloadLeaveProof,
  downloadMaterial,
  getStudentAttendanceSummary,
  listCalendarOverrides,
  listExams,
  listMaterials,
  recordStudentAttendance,
  submitLeaveRequest,
  updateExam,
  upsertCalendarOverride,
  verifyLeaveRequest,
} from './academics.js';
import {
  attendanceHistory,
  attendanceOn,
  confirmAttendance,
  reportAttendance,
  verifyAttendance,
} from './attendance.js';
import {
  clearSyllabus,
  courseView,
  createCourse,
  deleteCourse,
  getSyllabus,
  listCourses,
  setPjs,
  setSyllabus,
  updateCourse,
  updateCourseSettings,
} from './courses.js';
import {
  attendanceQuery,
  attendanceSchema,
  calendarOverrideSchema,
  courseSettingsSchema,
  createClassSchema,
  createCourseSchema,
  createPostSchema,
  deleteClassSchema,
  examSchema,
  feedQuery,
  joinSchema,
  leaveRequestSchema,
  materialLinkSchema,
  memberActionSchema,
  pjsSchema,
  recordStudentAttendanceSchema,
  updateClassSchema,
  updateCourseSchema,
  updateExamSchema,
  updatePostSchema,
  verifyLeaveSchema,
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
  clearClassLogo,
  createClass,
  deleteClass,
  getClassLogo,
  joinClass,
  leaveClass,
  listClasses,
  listMembers,
  previewClass,
  regenerateCode,
  removeMember,
  setClassLogo,
  setWakosma,
  transferKosma,
  updateClass,
} from './service.js';

export function classesRouter(env: Env, limits: RateLimiters): Router {
  const router = Router();
  const raw2Mb = express.raw({ type: 'application/octet-stream', limit: 2 * MB });
  const raw5Mb = express.raw({ type: 'application/octet-stream', limit: 5 * MB });
  const raw10Mb = express.raw({ type: 'application/octet-stream', limit: 10 * MB });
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
    const access = await requireClassAdmin(userId, req.params.id);
    const cls = await updateClass(access.cls, parseOrThrow(updateClassSchema, req.body));
    res.json({ class: await detail({ ...access, cls }, userId) });
  });

  router.get('/classes/:id/logo', async (req, res) => {
    const { cls } = await requireMember(currentUser(req).id, req.params.id);
    const logo = await getClassLogo(cls.id);
    if (!logo) throw notFound('Logo kelas tidak ditemukan.');
    res.setHeader('Content-Type', logo.mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.end(logo.content);
  });

  router.put('/classes/:id/logo', limits.attachUpload, raw2Mb, async (req, res) => {
    const userId = currentUser(req).id;
    const access = await requireClassAdmin(userId, req.params.id);
    const buf = rawBodyBuffer(req, 2);
    const mime = detectImageMime(buf);
    if (!mime)
      throw new AppError(415, 'UNSUPPORTED_FILE', 'Logo kelas harus berupa gambar JPEG, PNG, atau WebP.');
    const cls = await setClassLogo(access.cls, mime, buf);
    res.json({ class: await detail({ ...access, cls }, userId) });
  });

  router.delete('/classes/:id/logo', async (req, res) => {
    const access = await requireClassAdmin(currentUser(req).id, req.params.id);
    await clearClassLogo(access.cls);
    res.status(204).end();
  });

  router.delete('/classes/:id', async (req, res) => {
    const { cls } = await requireKosma(currentUser(req).id, req.params.id);
    await deleteClass(cls, parseOrThrow(deleteClassSchema, req.body).confirmName);
    res.status(204).end();
  });

  router.post('/classes/:id/code/regenerate', async (req, res) => {
    const userId = currentUser(req).id;
    const access = await requireClassAdmin(userId, req.params.id);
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
    const { action } = parseOrThrow(memberActionSchema, req.body);
    if (action === 'approve') {
      const access = await requireClassAdmin(user.id, req.params.id);
      await approveMember(access, req.params.userId, env);
      res.json(await listMembers(await requireMember(user.id, access.cls.id)));
      return;
    }
    const access = await requireKosma(user.id, req.params.id);
    if (action === 'make_kosma') await transferKosma(access, user.id, req.params.userId, env);
    else if (action === 'make_wakosma') await setWakosma(access, req.params.userId, true);
    else await setWakosma(access, req.params.userId, false);
    res.json(await listMembers(await requireMember(user.id, access.cls.id)));
  });

  router.delete('/classes/:id/members/:userId', async (req, res) => {
    await removeMember(await requireClassAdmin(currentUser(req).id, req.params.id), req.params.userId);
    res.status(204).end();
  });

  // ---------- Mata kuliah ----------

  router.post('/classes/:id/courses', async (req, res) => {
    const { cls } = await requireClassAdmin(currentUser(req).id, req.params.id);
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
      class: {
        id: cls.id,
        name: cls.name,
        role,
        semesterEndDate: cls.semesterEndDate,
        totalMeetings: cls.totalMeetings,
        currentMeeting: cls.currentMeeting,
      },
      course: { ...(await courseView(course, userId)), canManage },
      attendance: { today, report },
      ...(await listPosts(access, userId, before)),
    });
  });

  router.patch('/classes/:id/courses/:courseId', async (req, res) => {
    const userId = currentUser(req).id;
    await requireClassAdmin(userId, req.params.id);
    const { course } = await requireCourse(userId, req.params.id, req.params.courseId);
    const updated = await updateCourse(course, parseOrThrow(updateCourseSchema, req.body));
    res.json({ course: await courseView(updated, userId) });
  });

  router.patch('/classes/:id/courses/:courseId/settings', async (req, res) => {
    const userId = currentUser(req).id;
    const { course, canManage } = await requireCourseManager(userId, req.params.id, req.params.courseId);
    const updated = await updateCourseSettings(course, parseOrThrow(courseSettingsSchema, req.body));
    res.json({ course: { ...(await courseView(updated, userId)), canManage } });
  });

  router.delete('/classes/:id/courses/:courseId', async (req, res) => {
    const userId = currentUser(req).id;
    await requireClassAdmin(userId, req.params.id);
    const { course } = await requireCourse(userId, req.params.id, req.params.courseId);
    await deleteCourse(course.id);
    res.status(204).end();
  });

  router.put('/classes/:id/courses/:courseId/pjs', async (req, res) => {
    const userId = currentUser(req).id;
    await requireClassAdmin(userId, req.params.id);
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

  // ---------- Silabus PDF (REV-05) ----------

  const courseBase = '/classes/:id/courses/:courseId';

  router.get(`${courseBase}/syllabus`, async (req, res) => {
    const { course } = await requireCourse(currentUser(req).id, req.params.id, req.params.courseId);
    const file = await getSyllabus(course.id);
    if (!file) throw notFound('Silabus belum diunggah.');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', attachmentDisposition(file.fileName));
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.end(file.content);
  });

  router.put(`${courseBase}/syllabus`, limits.attachUpload, raw10Mb, async (req, res) => {
    const userId = currentUser(req).id;
    const { course, canManage } = await requireCourseManager(userId, req.params.id, req.params.courseId);
    const buf = rawBodyBuffer(req, 10);
    if (!isPdfBuffer(buf)) throw new AppError(415, 'UNSUPPORTED_FILE', 'Silabus harus berupa berkas PDF.');
    await assertClassStorage(course.classId, buf.length, env.CLASS_STORAGE_MAX_MB);
    const updated = await setSyllabus(
      course,
      cleanFileName(headerFileName(req) || 'silabus.pdf', 'pdf'),
      buf,
    );
    res.json({ course: { ...(await courseView(updated, userId)), canManage } });
  });

  router.delete(`${courseBase}/syllabus`, async (req, res) => {
    const { course } = await requireCourseManager(currentUser(req).id, req.params.id, req.params.courseId);
    await clearSyllabus(course);
    res.status(204).end();
  });

  // ---------- Materi pertemuan (REV-03) ----------

  router.get(`${courseBase}/materials`, async (req, res) => {
    const { course } = await requireCourse(currentUser(req).id, req.params.id, req.params.courseId);
    res.json({ materials: await listMaterials(course.id) });
  });

  router.post(`${courseBase}/materials`, async (req, res) => {
    const userId = currentUser(req).id;
    const { cls, course } = await requireCourseManager(userId, req.params.id, req.params.courseId);
    const input = parseOrThrow(materialLinkSchema, req.body);
    if (input.meetingNumber > cls.totalMeetings)
      throw validationError({ meetingNumber: `Pertemuan maksimal ${cls.totalMeetings}` });
    res.status(201).json({ material: await addMaterialLink(course.id, userId, input) });
  });

  router.post(`${courseBase}/materials/file`, limits.attachUpload, raw5Mb, async (req, res) => {
    const userId = currentUser(req).id;
    const { cls, course } = await requireCourseManager(userId, req.params.id, req.params.courseId);
    const meetingNumber = Number(req.query.meetingNumber ?? 1);
    const title = String(req.query.title ?? '')
      .trim()
      .slice(0, 140);
    if (!Number.isInteger(meetingNumber) || meetingNumber < 1 || meetingNumber > cls.totalMeetings)
      throw validationError({ meetingNumber: `Pilih pertemuan 1 sampai ${cls.totalMeetings}` });
    const buf = rawBodyBuffer(req, 5);
    const rawName = headerFileName(req) || 'materi';
    const detected = detectMaterialMime(buf, rawName);
    if (!detected)
      throw new AppError(
        415,
        'UNSUPPORTED_FILE',
        'Jenis berkas materi tidak didukung. Gunakan PDF, DOCX, PPTX, gambar, atau teks.',
      );
    const fileName = cleanFileName(rawName, detected.ext);
    await assertClassStorage(cls.id, buf.length, env.CLASS_STORAGE_MAX_MB);
    res.status(201).json({
      material: await addMaterialFile(course.id, userId, {
        meetingNumber,
        title: title || fileName,
        fileName,
        mime: detected.mime,
        content: buf,
      }),
    });
  });

  router.get(`${courseBase}/materials/:materialId`, async (req, res) => {
    const { course } = await requireCourse(currentUser(req).id, req.params.id, req.params.courseId);
    const file = await downloadMaterial(course.id, req.params.materialId);
    res.setHeader('Content-Type', file.mime.startsWith('text/') ? `${file.mime}; charset=utf-8` : file.mime);
    res.setHeader('Content-Disposition', attachmentDisposition(file.fileName));
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.end(file.content);
  });

  router.delete(`${courseBase}/materials/:materialId`, async (req, res) => {
    const { course } = await requireCourseManager(currentUser(req).id, req.params.id, req.params.courseId);
    await deleteMaterial(course.id, req.params.materialId);
    res.status(204).end();
  });

  // ---------- Pengumuman evaluasi UTS/UAS/Quiz (REV-05) ----------

  router.get(`${courseBase}/exams`, async (req, res) => {
    const { course } = await requireCourse(currentUser(req).id, req.params.id, req.params.courseId);
    res.json({ exams: await listExams(course.id) });
  });

  router.post(`${courseBase}/exams`, async (req, res) => {
    const userId = currentUser(req).id;
    const { course } = await requireCourseManager(userId, req.params.id, req.params.courseId);
    res.status(201).json({ exam: await createExam(course, userId, parseOrThrow(examSchema, req.body)) });
  });

  router.patch(`${courseBase}/exams/:examId`, async (req, res) => {
    const { course } = await requireCourseManager(currentUser(req).id, req.params.id, req.params.courseId);
    res.json({
      exam: await updateExam(
        course,
        currentUser(req).id,
        req.params.examId,
        parseOrThrow(updateExamSchema, req.body),
      ),
    });
  });

  router.delete(`${courseBase}/exams/:examId`, async (req, res) => {
    const { course } = await requireCourseManager(currentUser(req).id, req.params.id, req.params.courseId);
    await deleteExam(course.id, req.params.examId);
    res.status(204).end();
  });

  // ---------- Presensi mahasiswa & izin/sakit (REV-06) ----------

  const stuAtt = `${courseBase}/student-attendance`;

  router.get(stuAtt, async (req, res) => {
    const userId = currentUser(req).id;
    const access = await requireCourse(userId, req.params.id, req.params.courseId);
    const { cls } = access;
    const m = req.query.meetingNumber ? Number(req.query.meetingNumber) : cls.currentMeeting;
    const meeting = Number.isInteger(m) && m >= 1 && m <= cls.totalMeetings ? m : cls.currentMeeting;
    res.json(await getStudentAttendanceSummary(access, userId, meeting));
  });

  router.put(stuAtt, async (req, res) => {
    const userId = currentUser(req).id;
    const { cls, course } = await requireCourseManager(userId, req.params.id, req.params.courseId);
    const input = parseOrThrow(recordStudentAttendanceSchema, req.body);
    if (input.meetingNumber > cls.totalMeetings)
      throw validationError({ meetingNumber: `Pertemuan maksimal ${cls.totalMeetings}` });
    res.json({ record: await recordStudentAttendance(course, cls.id, userId, input) });
  });

  router.post(`${stuAtt}/leave`, async (req, res) => {
    const userId = currentUser(req).id;
    const { cls, course } = await requireCourse(userId, req.params.id, req.params.courseId);
    const input = parseOrThrow(leaveRequestSchema, req.body);
    if (input.meetingNumber > cls.totalMeetings)
      throw validationError({ meetingNumber: `Pertemuan maksimal ${cls.totalMeetings}` });
    res.status(201).json({ record: await submitLeaveRequest(course, currentUser(req), input) });
  });

  router.put(`${stuAtt}/:recordId/proof`, limits.attachUpload, raw5Mb, async (req, res) => {
    const userId = currentUser(req).id;
    const { course } = await requireCourse(userId, req.params.id, req.params.courseId);
    const buf = rawBodyBuffer(req, 5);
    const detected = detectProofMime(buf);
    if (!detected)
      throw new AppError(415, 'UNSUPPORTED_FILE', 'Bukti surat harus berupa PDF, JPEG, PNG, atau WebP.');
    const fileName = cleanFileName(headerFileName(req) || `surat.${detected.ext}`, detected.ext);
    res.json({
      record: await attachLeaveProof(course.id, userId, req.params.recordId, {
        fileName,
        mime: detected.mime,
        content: buf,
      }),
    });
  });

  router.get(`${stuAtt}/:recordId/proof`, async (req, res) => {
    const userId = currentUser(req).id;
    const { course, canManage } = await requireCourse(userId, req.params.id, req.params.courseId);
    const file = await downloadLeaveProof(course.id, userId, canManage, req.params.recordId);
    res.setHeader('Content-Type', file.mime);
    res.setHeader('Content-Disposition', attachmentDisposition(file.fileName));
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.end(file.content);
  });

  router.patch(`${stuAtt}/:recordId/verify`, async (req, res) => {
    const userId = currentUser(req).id;
    const { course } = await requireCourseManager(userId, req.params.id, req.params.courseId);
    const { decision } = parseOrThrow(verifyLeaveSchema, req.body);
    res.json({ record: await verifyLeaveRequest(course, userId, req.params.recordId, decision) });
  });

  // ---------- Perubahan kalender per tanggal oleh PJ ----------

  const calOv = `${courseBase}/calendar-overrides`;

  router.get(calOv, async (req, res) => {
    const user = currentUser(req);
    const { cls, course } = await requireCourse(user.id, req.params.id, req.params.courseId);
    res.json(await listCalendarOverrides(cls, course.id, user.timezone));
  });

  router.put(calOv, async (req, res) => {
    const userId = currentUser(req).id;
    const { course } = await requireCourseManager(userId, req.params.id, req.params.courseId);
    const input = parseOrThrow(calendarOverrideSchema, req.body);
    res.json({ override: await upsertCalendarOverride(course, userId, input) });
  });

  router.delete(`${calOv}/:overrideId`, async (req, res) => {
    const { course } = await requireCourseManager(currentUser(req).id, req.params.id, req.params.courseId);
    await deleteCalendarOverride(course.id, req.params.overrideId);
    res.status(204).end();
  });

  return router;
}
