import { getTableColumns, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

/** Kolom `bytea` yang dibaca dan ditulis sebagai Buffer. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

const tz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => tz('created_at').notNull().defaultNow();
const updatedAt = () =>
  tz('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const taskPriority = pgEnum('task_priority', ['low', 'medium', 'high']);
export const taskStatus = pgEnum('task_status', ['todo', 'doing', 'done']);
export const agendaType = pgEnum('agenda_type', ['exam', 'presentation', 'other']);
export const notificationKind = pgEnum('notification_kind', [
  'reminder_24h',
  'reminder_3h',
  'daily_digest',
  'test',
  'assignment_new',
  'class_post',
  'class_attendance',
  'class_join_request',
]);
export const userRole = pgEnum('user_role', ['student', 'admin']);
export const assignmentTarget = pgEnum('assignment_target', [
  'all',
  'class_group',
  'study_program',
  'users',
  'class',
]);
export const classJoinMode = pgEnum('class_join_mode', ['open', 'approval']);
export const classMemberRole = pgEnum('class_member_role', ['kosma', 'wakosma', 'member']);
export const classMemberStatus = pgEnum('class_member_status', ['active', 'pending']);
export const coursePostKind = pgEnum('course_post_kind', ['info', 'assignment']);
export const courseMode = pgEnum('course_mode', ['offline', 'online']);
export const examKind = pgEnum('exam_kind', ['uts', 'uas', 'quiz']);
export const studentAttendanceStatus = pgEnum('student_attendance_status', [
  'hadir',
  'izin',
  'sakit',
  'alpha',
]);
export const leaveRequestStatus = pgEnum('leave_request_status', ['pending', 'approved', 'rejected']);
export const calendarOverrideKind = pgEnum('calendar_override_kind', [
  'holiday',
  'uts',
  'uas',
  'quiz',
  'reschedule',
]);
export const attendanceStatus = pgEnum('attendance_status', [
  'hadir',
  'terlambat',
  'tidak_hadir',
  'online',
  'diganti_tugas',
]);
export const identityProvider = pgEnum('identity_provider', ['google']);
export const aiMessageRole = pgEnum('ai_message_role', ['user', 'assistant']);
export const surveyPromptStatus = pgEnum('survey_prompt_status', [
  'shown',
  'snoozed',
  'dismissed',
  'completed',
]);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 100 }).notNull(),
    /** Opsional sampai user membuat atau bergabung ke kelas. */
    nim: varchar('nim', { length: 20 }).unique(),
    email: varchar('email', { length: 254 }).notNull().unique(),
    /** NULL = akun tanpa password (hanya login Google). */
    passwordHash: text('password_hash'),
    /** Diisi saat kepemilikan email terbukti (Google atau reset lewat email). */
    emailVerifiedAt: tz('email_verified_at'),
    /** NULL = onboarding belum selesai. */
    onboardedAt: tz('onboarded_at'),
    studyProgram: varchar('study_program', { length: 100 }),
    faculty: varchar('faculty', { length: 100 }),
    university: varchar('university', { length: 150 }),
    semester: smallint('semester'),
    timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Jakarta'),
    notify24h: boolean('notify_24h').notNull().default(true),
    notify3h: boolean('notify_3h').notNull().default(true),
    notifyDailyDigest: boolean('notify_daily_digest').notNull().default(true),
    icsToken: varchar('ics_token', { length: 64 }).unique(),
    role: userRole('role').notNull().default('student'),
    /** Kelas (mis. IF-5A), disimpan uppercase + trim. */
    classGroup: varchar('class_group', { length: 30 }),
    /** false = tidak bisa login; sesinya dihapus. */
    isActive: boolean('is_active').notNull().default(true),
    /** Nomor WhatsApp opsional, dinormalisasi ke format 628... */
    whatsapp: varchar('whatsapp', { length: 20 }),
    /** Foto profil opsional (JPEG/PNG/WebP), disimpan di DB (ADR-036). */
    avatarMime: varchar('avatar_mime', { length: 40 }),
    avatarContent: bytea('avatar_content'),
    avatarUpdatedAt: tz('avatar_updated_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('users_nim_digits', sql`${t.nim} ~ '^[0-9]{6,20}$'`),
    check('users_semester_range', sql`${t.semester} is null or ${t.semester} between 1 and 14`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 hex dari token cookie. Token mentah tidak pernah disimpan. */
    id: varchar('id', { length: 64 }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: tz('expires_at').notNull(),
    userAgent: varchar('user_agent', { length: 300 }),
    createdAt: createdAt(),
    lastSeenAt: tz('last_seen_at').notNull().defaultNow(),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId), index('sessions_expires_at_idx').on(t.expiresAt)],
);

/** Tautan reset password sekali pakai. */
export const passwordResets = pgTable(
  'password_resets',
  {
    /** SHA-256 hex dari token di tautan. Token mentah tidak pernah disimpan. */
    id: varchar('id', { length: 64 }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: tz('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('password_resets_user_id_idx').on(t.userId)],
);

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 120 }).notNull(),
    course: varchar('course', { length: 80 }).notNull(),
    description: varchar('description', { length: 1000 }),
    dueAt: tz('due_at').notNull(),
    priority: taskPriority('priority').notNull().default('medium'),
    status: taskStatus('status').notNull().default('todo'),
    completedAt: tz('completed_at'),
    /** Diisi bila tugas berasal dari penugasan kelas (read-only bagi anggota kecuali status). */
    assignmentId: uuid('assignment_id').references((): AnyPgColumn => assignments.id, {
      onDelete: 'cascade',
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('tasks_user_status_due_idx').on(t.userId, t.status, t.dueAt),
    uniqueIndex('tasks_assignment_user_unique').on(t.assignmentId, t.userId),
    index('tasks_due_active_idx')
      .on(t.dueAt)
      .where(sql`${t.status} <> 'done'`),
  ],
);

export const classSchedules = pgTable(
  'class_schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    course: varchar('course', { length: 80 }).notNull(),
    dayOfWeek: smallint('day_of_week').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    room: varchar('room', { length: 60 }),
    lecturer: varchar('lecturer', { length: 100 }),
    className: varchar('class_name', { length: 30 }),
    color: varchar('color', { length: 7 }).notNull().default('#3fb8c9'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('class_schedules_user_day_idx').on(t.userId, t.dayOfWeek),
    check('class_schedules_day_range', sql`${t.dayOfWeek} between 1 and 7`),
    check('class_schedules_time_order', sql`${t.endTime} > ${t.startTime}`),
  ],
);

export const agendas = pgTable(
  'agendas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 120 }).notNull(),
    type: agendaType('type').notNull().default('other'),
    date: date('date', { mode: 'string' }).notNull(),
    time: time('time'),
    notes: varchar('notes', { length: 500 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('agendas_user_date_idx').on(t.userId, t.date)],
);

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    userAgent: varchar('user_agent', { length: 300 }),
    createdAt: createdAt(),
    lastSuccessAt: tz('last_success_at'),
    failureCount: integer('failure_count').notNull().default(0),
  },
  (t) => [index('push_subscriptions_user_idx').on(t.userId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    taskId: uuid('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    kind: notificationKind('kind').notNull(),
    dueAtSnapshot: tz('due_at_snapshot'),
    dedupeKey: varchar('dedupe_key', { length: 120 }).notNull().unique(),
    title: varchar('title', { length: 120 }).notNull(),
    body: varchar('body', { length: 300 }),
    url: varchar('url', { length: 200 }),
    pushSentCount: integer('push_sent_count').notNull().default(0),
    readAt: tz('read_at'),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_user_created_idx').on(t.userId, t.createdAt)],
);

export const assignments = pgTable(
  'assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    title: varchar('title', { length: 120 }).notNull(),
    course: varchar('course', { length: 80 }).notNull(),
    description: varchar('description', { length: 1000 }),
    dueAt: tz('due_at').notNull(),
    priority: taskPriority('priority').notNull().default('medium'),
    targetType: assignmentTarget('target_type').notNull(),
    targetValue: varchar('target_value', { length: 100 }),
    classId: uuid('class_id').references((): AnyPgColumn => classes.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id').references((): AnyPgColumn => classCourses.id, { onDelete: 'cascade' }),
    /** Posting asal (tanpa FK agar tidak melingkar dengan course_posts.assignment_id). */
    postId: uuid('post_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('assignments_due_idx').on(t.dueAt),
    index('assignments_class_due_idx').on(t.classId, t.dueAt),
    index('assignments_course_idx').on(t.courseId),
  ],
);

/** Penerima eksplisit untuk penugasan bertarget `users`. */
export const assignmentTargets = pgTable(
  'assignment_targets',
  {
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.assignmentId, t.userId] })],
);

export const attachmentExtractStatus = pgEnum('attachment_extract_status', [
  'ok',
  'empty',
  'unsupported',
  'failed',
]);
export const guideStatus = pgEnum('guide_status', ['draft', 'published']);

/**
 * Lampiran dokumen tugas (ADR-035). Menempel pada tepat satu dari: penugasan kelas (dilampirkan PJ atau
 * kosma, dibaca semua anggota lewat tugas turunannya) atau tugas mandiri milik user.
 */
export const taskAttachments = pgTable(
  'task_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assignmentId: uuid('assignment_id').references(() => assignments.id, { onDelete: 'cascade' }),
    taskId: uuid('task_id').references(() => tasks.id, { onDelete: 'cascade' }),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    fileName: varchar('file_name', { length: 200 }).notNull(),
    mime: varchar('mime', { length: 100 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    content: bytea('content').notNull(),
    extractedText: text('extracted_text'),
    extractStatus: attachmentExtractStatus('extract_status').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check('task_attachments_one_owner', sql`(${t.assignmentId} is not null) <> (${t.taskId} is not null)`),
    index('task_attachments_assignment_idx').on(t.assignmentId),
    index('task_attachments_task_idx').on(t.taskId),
  ],
);

/** Panduan pengerjaan per penugasan kelas atau tugas mandiri. Tugas kelas baru terlihat anggota bila `published`. */
export const taskGuides = pgTable(
  'task_guides',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assignmentId: uuid('assignment_id').references(() => assignments.id, { onDelete: 'cascade' }),
    taskId: uuid('task_id').references(() => tasks.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    status: guideStatus('status').notNull(),
    /** true bila isinya dibuat AI dan belum diubah manusia. */
    aiGenerated: boolean('ai_generated').notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('task_guides_one_owner', sql`(${t.assignmentId} is not null) <> (${t.taskId} is not null)`),
    uniqueIndex('task_guides_assignment_unique').on(t.assignmentId),
    uniqueIndex('task_guides_task_unique').on(t.taskId),
  ],
);

export const userIdentities = pgTable(
  'user_identities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: identityProvider('provider').notNull(),
    /** Klaim `sub` dari penyedia. Token penyedia tidak pernah disimpan. */
    providerUserId: varchar('provider_user_id', { length: 255 }).notNull(),
    email: varchar('email', { length: 254 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('user_identities_provider_unique').on(t.provider, t.providerUserId),
    index('user_identities_user_idx').on(t.userId),
  ],
);

/** Kelas yang dikelola kosma (bukan jadwal pribadi, lihat `classSchedules`). */
export const classes = pgTable('classes', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 60 }).notNull(),
  university: varchar('university', { length: 150 }).notNull(),
  faculty: varchar('faculty', { length: 100 }).notNull(),
  studyProgram: varchar('study_program', { length: 100 }).notNull(),
  term: varchar('term', { length: 30 }),
  description: varchar('description', { length: 500 }),
  joinCode: varchar('join_code', { length: 12 }).notNull().unique(),
  joinMode: classJoinMode('join_mode').notNull().default('open'),
  joinOpen: boolean('join_open').notNull().default(true),
  /** Pengaturan periode semester & checkpoint pertemuan (REV-04). */
  semesterEndDate: date('semester_end_date'),
  totalMeetings: smallint('total_meetings').notNull().default(16),
  currentMeeting: smallint('current_meeting').notNull().default(1),
  /** Tanggal (WIB) `currentMeeting` terakhir disetel; null = kelas lama, prediksi memakai perilaku lama (ADR-039). */
  currentMeetingOn: date('current_meeting_on'),
  /** Logo kustom kelas (REV-07). */
  logoMime: varchar('logo_mime', { length: 40 }),
  logoContent: bytea('logo_content'),
  logoUpdatedAt: tz('logo_updated_at'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const classMembers = pgTable(
  'class_members',
  {
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: classMemberRole('role').notNull().default('member'),
    status: classMemberStatus('status').notNull().default('active'),
    joinedAt: tz('joined_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.classId, t.userId] }),
    index('class_members_user_idx').on(t.userId),
    uniqueIndex('class_members_single_kosma')
      .on(t.classId)
      .where(sql`${t.role} = 'kosma'`),
    check('class_members_kosma_active', sql`${t.role} <> 'kosma' or ${t.status} = 'active'`),
  ],
);

export const classCourses = pgTable(
  'class_courses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 80 }).notNull(),
    code: varchar('code', { length: 20 }),
    lecturer: varchar('lecturer', { length: 100 }),
    color: varchar('color', { length: 7 }).notNull().default('#3fb8c9'),
    archived: boolean('archived').notNull().default(false),
    /** Mode perkuliahan & tautan Google Meet (REV-03). */
    mode: courseMode('mode').notNull().default('offline'),
    meetUrl: varchar('meet_url', { length: 500 }),
    /** Batas maksimal ketidakhadiran per semester (REV-06). */
    maxAbsences: smallint('max_absences').notNull().default(3),
    /** Silabus PDF & bobot penilaian total 100% (REV-05). */
    syllabusFileName: varchar('syllabus_file_name', { length: 200 }),
    syllabusContent: bytea('syllabus_content'),
    syllabusUpdatedAt: tz('syllabus_updated_at'),
    weightUts: smallint('weight_uts'),
    weightUas: smallint('weight_uas'),
    weightIndividual: smallint('weight_individual'),
    weightGroup: smallint('weight_group'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('class_courses_class_idx').on(t.classId)],
);

export const classCourseMeetings = pgTable(
  'class_course_meetings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => classCourses.id, { onDelete: 'cascade' }),
    dayOfWeek: smallint('day_of_week').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    room: varchar('room', { length: 60 }),
  },
  (t) => [
    index('class_course_meetings_course_idx').on(t.courseId, t.dayOfWeek),
    check('class_course_meetings_day_range', sql`${t.dayOfWeek} between 1 and 7`),
    check('class_course_meetings_time_order', sql`${t.endTime} > ${t.startTime}`),
  ],
);

/** Penanggung jawab (PJ) per mata kuliah. */
export const coursePjs = pgTable(
  'course_pjs',
  {
    courseId: uuid('course_id')
      .notNull()
      .references(() => classCourses.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.userId] }), index('course_pjs_user_idx').on(t.userId)],
);

export interface PostLink {
  label: string;
  url: string;
}

export const coursePosts = pgTable(
  'course_posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => classCourses.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    kind: coursePostKind('kind').notNull(),
    title: varchar('title', { length: 120 }).notNull(),
    body: varchar('body', { length: 4000 }).notNull(),
    links: jsonb('links').$type<PostLink[]>().notNull().default([]),
    pinned: boolean('pinned').notNull().default(false),
    assignmentId: uuid('assignment_id').references(() => assignments.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('course_posts_feed_idx').on(t.courseId, t.pinned.desc(), t.createdAt.desc())],
);

/** Laporan kehadiran dosen, satu per mata kuliah per tanggal. */
export const attendanceReports = pgTable(
  'attendance_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => classCourses.id, { onDelete: 'cascade' }),
    meetingDate: date('meeting_date', { mode: 'string' }).notNull(),
    status: attendanceStatus('status').notNull(),
    note: varchar('note', { length: 200 }),
    reportedBy: uuid('reported_by').references(() => users.id, { onDelete: 'set null' }),
    verifiedBy: uuid('verified_by').references(() => users.id, { onDelete: 'set null' }),
    /** Penentu label "Diverifikasi PJ" (tetap terisi walau akun pemverifikasi dihapus). */
    verifiedAt: tz('verified_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('attendance_reports_course_date_unique').on(t.courseId, t.meetingDate)],
);

export const attendanceConfirmations = pgTable(
  'attendance_confirmations',
  {
    reportId: uuid('report_id')
      .notNull()
      .references(() => attendanceReports.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.reportId, t.userId] })],
);

/** Arsip materi kuliah per pertemuan (1..totalMeetings), berupa berkas atau tautan (REV-03). */
export const courseMaterials = pgTable(
  'course_materials',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => classCourses.id, { onDelete: 'cascade' }),
    meetingNumber: smallint('meeting_number').notNull(),
    title: varchar('title', { length: 140 }).notNull(),
    url: varchar('url', { length: 500 }),
    fileName: varchar('file_name', { length: 200 }),
    mime: varchar('mime', { length: 100 }),
    sizeBytes: integer('size_bytes'),
    content: bytea('content'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('course_materials_course_meeting_idx').on(t.courseId, t.meetingNumber),
    check('course_materials_meeting_range', sql`${t.meetingNumber} between 1 and 32`),
    check('course_materials_has_source', sql`${t.url} is not null or ${t.content} is not null`),
  ],
);

/** Pengumuman evaluasi (UTS, UAS, Quiz) per mata kuliah dari PJ (REV-05). */
export const courseExams = pgTable(
  'course_exams',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => classCourses.id, { onDelete: 'cascade' }),
    kind: examKind('kind').notNull(),
    title: varchar('title', { length: 120 }).notNull(),
    meetingNumber: smallint('meeting_number'),
    examAt: tz('exam_at'),
    location: varchar('location', { length: 120 }),
    notes: varchar('notes', { length: 2000 }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('course_exams_course_idx').on(t.courseId, t.examAt)],
);

/** Presensi mahasiswa per pertemuan dan pengajuan izin/sakit dengan lampiran bukti (REV-06). */
export const studentAttendance = pgTable(
  'student_attendance',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => classCourses.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    meetingNumber: smallint('meeting_number').notNull(),
    status: studentAttendanceStatus('status').notNull(),
    reason: varchar('reason', { length: 500 }),
    proofFileName: varchar('proof_file_name', { length: 200 }),
    proofMime: varchar('proof_mime', { length: 100 }),
    proofContent: bytea('proof_content'),
    /** Diisi saat mahasiswa mengajukan izin/sakit; null bila dicatat langsung oleh PJ. */
    requestStatus: leaveRequestStatus('request_status'),
    recordedBy: uuid('recorded_by').references(() => users.id, { onDelete: 'set null' }),
    verifiedBy: uuid('verified_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('student_attendance_unique').on(t.courseId, t.userId, t.meetingNumber),
    index('student_attendance_course_meeting_idx').on(t.courseId, t.meetingNumber),
    check('student_attendance_meeting_range', sql`${t.meetingNumber} between 1 and 32`),
  ],
);

/** Perubahan kalender per tanggal oleh PJ/Kosma/Wakosma: libur, UTS/UAS/Quiz, atau jadwal pengganti. */
export const courseCalendarOverrides = pgTable(
  'course_calendar_overrides',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => classCourses.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    kind: calendarOverrideKind('kind').notNull(),
    meetingNumber: smallint('meeting_number'),
    note: varchar('note', { length: 200 }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('course_calendar_overrides_course_date_unique').on(t.courseId, t.date),
    index('course_calendar_overrides_course_idx').on(t.courseId, t.date),
    check(
      'course_calendar_overrides_meeting_range',
      sql`${t.meetingNumber} is null or ${t.meetingNumber} between 1 and 32`,
    ),
  ],
);

export const aiConversations = pgTable(
  'ai_conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 80 }).notNull(),
    taskId: uuid('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('ai_conversations_user_updated_idx').on(t.userId, t.updatedAt)],
);

export const aiMessages = pgTable(
  'ai_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => aiConversations.id, { onDelete: 'cascade' }),
    role: aiMessageRole('role').notNull(),
    content: text('content').notNull(),
    model: varchar('model', { length: 40 }),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    feedback: smallint('feedback'),
    createdAt: createdAt(),
  },
  (t) => [
    index('ai_messages_conversation_idx').on(t.conversationId, t.createdAt),
    check('ai_messages_feedback_range', sql`${t.feedback} is null or ${t.feedback} in (-1, 1)`),
  ],
);

/** Pemakaian AI per user per hari (tanggal WIB). */
export const aiUsage = pgTable(
  'ai_usage',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    day: date('day', { mode: 'string' }).notNull(),
    points: integer('points').notNull().default(0),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] }), index('ai_usage_day_idx').on(t.day)],
);

/** Permintaan per hari (WIB) seluruh aplikasi ke penyedia AI gratis. */
export const aiAppUsage = pgTable(
  'ai_app_usage',
  {
    providerKey: varchar('provider_key', { length: 200 }).notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    requests: integer('requests').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.providerKey, t.day] })],
);

export const surveys = pgTable(
  'surveys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title', { length: 150 }).notNull(),
    description: varchar('description', { length: 1000 }),
    consentText: varchar('consent_text', { length: 2000 }).notNull(),
    questions: jsonb('questions').$type<SurveyQuestion[]>().notNull().default([]),
    delaySeconds: integer('delay_seconds').notNull().default(60),
    isActive: boolean('is_active').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('surveys_single_active')
      .on(t.isActive)
      .where(sql`${t.isActive}`),
    check('surveys_delay_range', sql`${t.delaySeconds} between 10 and 3600`),
  ],
);

export const surveyResponses = pgTable(
  'survey_responses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    surveyId: uuid('survey_id')
      .notNull()
      .references(() => surveys.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    answers: jsonb('answers').$type<SurveyAnswers>().notNull(),
    consentAt: tz('consent_at').notNull(),
    durationSeconds: integer('duration_seconds'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('survey_responses_survey_user_unique').on(t.surveyId, t.userId),
    index('survey_responses_survey_created_idx').on(t.surveyId, t.createdAt),
  ],
);

export const surveyPrompts = pgTable(
  'survey_prompts',
  {
    surveyId: uuid('survey_id')
      .notNull()
      .references(() => surveys.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: surveyPromptStatus('status').notNull(),
    shownCount: integer('shown_count').notNull().default(0),
    snoozeUntil: tz('snooze_until'),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.surveyId, t.userId] })],
);

export type SurveyQuestionType = 'single' | 'multiple' | 'scale' | 'short_text' | 'long_text';
export interface SurveyQuestion {
  id: string;
  type: SurveyQuestionType;
  label: string;
  required: boolean;
  options?: string[];
  scaleMin?: number;
  scaleMax?: number;
  minLabel?: string;
  maxLabel?: string;
}
export type SurveyAnswerValue = string | string[] | number;
export type SurveyAnswers = Record<string, SurveyAnswerValue>;

export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type ClassSchedule = typeof classSchedules.$inferSelect;
export type Agenda = typeof agendas.$inferSelect;
export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Assignment = typeof assignments.$inferSelect;
export type Survey = typeof surveys.$inferSelect;
export type SurveyResponse = typeof surveyResponses.$inferSelect;
export type SurveyPrompt = typeof surveyPrompts.$inferSelect;
export type Class = typeof classes.$inferSelect;
export type ClassMember = typeof classMembers.$inferSelect;
export type ClassCourse = typeof classCourses.$inferSelect;
export type CoursePost = typeof coursePosts.$inferSelect;
export type AttendanceReport = typeof attendanceReports.$inferSelect;
export type AiMessage = typeof aiMessages.$inferSelect;
export type TaskAttachment = typeof taskAttachments.$inferSelect;
export type TaskGuide = typeof taskGuides.$inferSelect;
export type CourseMaterial = typeof courseMaterials.$inferSelect;
export type CourseExam = typeof courseExams.$inferSelect;
export type StudentAttendance = typeof studentAttendance.$inferSelect;
export type CourseCalendarOverride = typeof courseCalendarOverrides.$inferSelect;

function omitColumn<T extends Record<string, unknown>, K extends keyof T>(obj: T, key: K): Omit<T, K> {
  const copy = { ...obj };
  delete copy[key];
  return copy;
}

/** Proyeksi kolom tanpa `bytea` agar query rutin (auth, daftar, kalender) tidak membaca TOAST. */
export const userSelect = {
  ...omitColumn(getTableColumns(users), 'avatarContent'),
  avatarContent: sql<Buffer | null>`null`,
};

export const classSelect = {
  ...omitColumn(getTableColumns(classes), 'logoContent'),
  logoContent: sql<Buffer | null>`null`,
};

export const courseSelect = {
  ...omitColumn(getTableColumns(classCourses), 'syllabusContent'),
  syllabusContent: sql<Buffer | null>`null`,
};
