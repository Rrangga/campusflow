import { and, desc, eq, inArray, lt, or } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import {
  assignments,
  classMembers,
  coursePjs,
  coursePosts,
  tasks,
  users,
  type Assignment,
  type CoursePost,
  type PostLink,
  type Task,
} from '../../db/schema.js';
import { AppError, notFound, validationError } from '../../lib/errors.js';
import { requireUuid } from '../../lib/ids.js';
import { clip } from '../../lib/text.js';
import {
  createClassAssignment,
  deleteClassAssignment,
  progressFor,
  updateClassAssignment,
  type ProgressCounts,
} from '../assignments/service.js';
import { insertNotifications, pushInBackground } from '../notifications/notify.js';
import { isClassAdmin, type CourseAccess } from './access.js';
import type { CreatePostInput, UpdatePostInput } from './schemas.js';

const POST_NOT_FOUND = 'Posting tidak ditemukan.';
const PAGE_SIZE = 20;
/** Batas kolom tasks.description; isi lengkap tetap ada di posting. */
const TASK_DESCRIPTION_MAX = 1000;

export interface PostView {
  id: string;
  kind: CoursePost['kind'];
  title: string;
  body: string;
  links: PostLink[];
  pinned: boolean;
  authorName: string | null;
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
  assignment: {
    id: string;
    dueAt: string;
    priority: Assignment['priority'];
    /** Tugas turunan milik pemanggil. */
    task: { id: string; status: Task['status'] } | null;
    /** Hanya untuk PJ dan kosma, tanpa nama. */
    progress?: ProgressCounts;
  } | null;
}

/** PJ boleh mengubah posting sendiri dan posting PJ lain di mata kuliah ini; kosma & wakosma boleh semuanya. */
function mayEdit(access: CourseAccess, userId: string, authorId: string | null, pjIds: Set<string>): boolean {
  if (isClassAdmin(access.role)) return true;
  return access.isPj && authorId !== null && (authorId === userId || pjIds.has(authorId));
}

async function pjIdsOf(courseId: string): Promise<Set<string>> {
  const rows = await getDb()
    .select({ id: coursePjs.userId })
    .from(coursePjs)
    .where(eq(coursePjs.courseId, courseId));
  return new Set(rows.map((r) => r.id));
}

async function toViews(access: CourseAccess, userId: string, posts: CoursePost[]): Promise<PostView[]> {
  if (!posts.length) return [];
  const authorIds = posts.map((p) => p.authorId).filter((id): id is string => id !== null);
  const assignmentIds = posts.map((p) => p.assignmentId).filter((id): id is string => id !== null);
  const [authors, linked, pjIds, progress] = await Promise.all([
    authorIds.length
      ? getDb().select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, authorIds))
      : [],
    assignmentIds.length
      ? getDb()
          .select({ a: assignments, taskId: tasks.id, status: tasks.status })
          .from(assignments)
          .leftJoin(tasks, and(eq(tasks.assignmentId, assignments.id), eq(tasks.userId, userId)))
          .where(inArray(assignments.id, assignmentIds))
      : [],
    pjIdsOf(access.course.id),
    access.canManage ? progressFor(assignmentIds) : null,
  ]);
  const names = new Map(authors.map((a) => [a.id, a.name]));
  const byId = new Map(linked.map((l) => [l.a.id, l]));
  return posts.map((p) => {
    const link = p.assignmentId ? byId.get(p.assignmentId) : undefined;
    const counts = link && progress?.get(link.a.id);
    return {
      id: p.id,
      kind: p.kind,
      title: p.title,
      body: p.body,
      links: p.links,
      pinned: p.pinned,
      authorName: (p.authorId && names.get(p.authorId)) || null,
      canEdit: mayEdit(access, userId, p.authorId, pjIds),
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      assignment: link
        ? {
            id: link.a.id,
            dueAt: link.a.dueAt.toISOString(),
            priority: link.a.priority,
            task: link.taskId && link.status ? { id: link.taskId, status: link.status } : null,
            ...(counts ? { progress: counts } : {}),
          }
        : null,
    };
  });
}

export async function postView(access: CourseAccess, userId: string, post: CoursePost): Promise<PostView> {
  return (await toViews(access, userId, [post]))[0] as PostView;
}

async function getPost(courseId: string, rawPostId: unknown): Promise<CoursePost> {
  const postId = requireUuid(rawPostId, POST_NOT_FOUND);
  const [post] = await getDb()
    .select()
    .from(coursePosts)
    .where(and(eq(coursePosts.id, postId), eq(coursePosts.courseId, courseId)))
    .limit(1);
  if (!post) throw notFound(POST_NOT_FOUND);
  return post;
}

export async function requireEditablePost(
  access: CourseAccess,
  userId: string,
  rawPostId: unknown,
): Promise<CoursePost> {
  const post = await getPost(access.course.id, rawPostId);
  if (!mayEdit(access, userId, post.authorId, await pjIdsOf(access.course.id)))
    throw new AppError(403, 'FORBIDDEN', 'Posting ini hanya bisa diubah oleh penulisnya atau kosma.');
  return post;
}

/** Halaman pertama memuat semua yang disematkan lalu yang terbaru; `before` (id posting) memuat yang lebih lama. */
export async function listPosts(
  access: CourseAccess,
  userId: string,
  before?: string,
): Promise<{ posts: PostView[]; nextBefore: string | null }> {
  const inCourse = eq(coursePosts.courseId, access.course.id);
  const cursor = before ? await getPost(access.course.id, before) : null;
  const newest = [desc(coursePosts.createdAt), desc(coursePosts.id)];
  const [pinned, rest] = await Promise.all([
    cursor
      ? []
      : getDb()
          .select()
          .from(coursePosts)
          .where(and(inCourse, eq(coursePosts.pinned, true)))
          .orderBy(...newest),
    getDb()
      .select()
      .from(coursePosts)
      .where(
        and(
          inCourse,
          eq(coursePosts.pinned, false),
          cursor
            ? or(
                lt(coursePosts.createdAt, cursor.createdAt),
                and(eq(coursePosts.createdAt, cursor.createdAt), lt(coursePosts.id, cursor.id)),
              )
            : undefined,
        ),
      )
      .orderBy(...newest)
      .limit(PAGE_SIZE + 1),
  ]);
  const page = rest.slice(0, PAGE_SIZE);
  return {
    posts: await toViews(access, userId, [...pinned, ...page]),
    nextBefore: rest.length > PAGE_SIZE ? (page.at(-1)?.id ?? null) : null,
  };
}

/** Simpan posting; penugasan sekaligus disalin menjadi tugas semua anggota aktif dalam transaksi yang sama. */
export async function createPost(
  { cls, course }: CourseAccess,
  userId: string,
  input: CreatePostInput,
): Promise<CoursePost> {
  const { post, notes } = await getDb().transaction(async (tx) => {
    const { kind, title, body, links, pinned } = input;
    const [inserted] = await tx
      .insert(coursePosts)
      .values({ courseId: course.id, authorId: userId, kind, title, body, links, pinned })
      .returning();
    if (!inserted) throw new Error('gagal membuat posting');
    if (input.kind === 'assignment') {
      const created = await createClassAssignment(
        tx,
        { classId: cls.id, courseId: course.id, postId: inserted.id, createdBy: userId },
        {
          title,
          course: course.name,
          description: clip(body, TASK_DESCRIPTION_MAX),
          dueAt: input.dueAt,
          priority: input.priority,
        },
      );
      const [linked] = await tx
        .update(coursePosts)
        .set({ assignmentId: created.assignment.id })
        .where(eq(coursePosts.id, inserted.id))
        .returning();
      return { post: linked ?? inserted, notes: created.notes };
    }
    const members = await tx
      .select({ id: classMembers.userId })
      .from(classMembers)
      .where(and(eq(classMembers.classId, cls.id), eq(classMembers.status, 'active')));
    const created = await insertNotifications(
      tx,
      members.map((m) => ({
        userId: m.id,
        kind: 'class_post' as const,
        dedupeKey: `class_post:${inserted.id}:${m.id}`,
        title: `Info ${course.name}: ${title}`,
        body,
        url: `/#matkul?kelas=${cls.id}&id=${course.id}&post=${inserted.id}`,
      })),
    );
    return { post: inserted, notes: created };
  });
  void pushInBackground(notes);
  return post;
}

/** Isi penugasan ikut disalin ke tugas turunan; status pengerjaan tidak disentuh. */
export async function updatePost(post: CoursePost, patch: UpdatePostInput): Promise<CoursePost> {
  const { dueAt, priority, ...content } = patch;
  if (post.kind === 'info' && (dueAt || priority))
    throw validationError({ [dueAt ? 'dueAt' : 'priority']: 'Info tidak punya deadline atau prioritas' });
  return getDb().transaction(async (tx) => {
    const set = Object.fromEntries(Object.entries(content).filter(([, v]) => v !== undefined));
    const [row] = Object.keys(set).length
      ? await tx.update(coursePosts).set(set).where(eq(coursePosts.id, post.id)).returning()
      : [post];
    if (post.assignmentId)
      await updateClassAssignment(tx, post.assignmentId, {
        ...(content.title ? { title: content.title } : {}),
        ...(content.body ? { description: clip(content.body, TASK_DESCRIPTION_MAX) } : {}),
        ...(dueAt ? { dueAt } : {}),
        ...(priority ? { priority } : {}),
      });
    return row ?? post;
  });
}

export async function deletePost(post: CoursePost): Promise<void> {
  await getDb().transaction(async (tx) => {
    if (post.assignmentId) await deleteClassAssignment(tx, post.assignmentId);
    await tx.delete(coursePosts).where(eq(coursePosts.id, post.id));
  });
}

export async function postProgress(access: CourseAccess, rawPostId: unknown): Promise<ProgressCounts> {
  const { assignmentId } = await getPost(access.course.id, rawPostId);
  const counts = assignmentId && (await progressFor([assignmentId])).get(assignmentId);
  if (!counts) throw notFound('Progres hanya tersedia untuk penugasan.');
  return counts;
}
