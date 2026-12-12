import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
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
]);
export const userRole = pgEnum('user_role', ['student', 'admin']);
export const assignmentTarget = pgEnum('assignment_target', ['all', 'class_group', 'study_program', 'users']);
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
    nim: varchar('nim', { length: 20 }).notNull().unique(),
    email: varchar('email', { length: 254 }).notNull().unique(),
    passwordHash: text('password_hash').notNull(),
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
    /** Diisi bila tugas berasal dari penugasan admin (read-only bagi mahasiswa kecuali status). */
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
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('assignments_due_idx').on(t.dueAt)],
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
