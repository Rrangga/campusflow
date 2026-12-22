import { randomInt } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Env } from '../../config/env.js';
import { getDb, type DbLike, type Tx } from '../../db/client.js';
import {
  assignments,
  classCourses,
  classes,
  classMembers,
  classSelect,
  coursePjs,
  users,
  type Class,
  type ClassMember,
  type User,
} from '../../db/schema.js';
import { AppError, conflict, notFound, validationError } from '../../lib/errors.js';
import { requireUuid } from '../../lib/ids.js';
import { localDateString } from '../../lib/time.js';
import { deleteAssignments, removeClassTasks, syncClassAssignmentsSafely } from '../assignments/service.js';
import { insertNotifications, pushInBackground } from '../notifications/notify.js';
import { isUniqueViolation } from '../auth/service.js';
import { CLASS_NOT_FOUND, isClassAdmin, type ClassAccess } from './access.js';
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  normalizeCode,
  type CreateClassInput,
  type UpdateClassInput,
} from './schemas.js';

const CODE_NOT_FOUND = 'Kode kelas tidak ditemukan. Periksa lagi atau minta tautan baru ke kosma.';
const MEMBER_NOT_FOUND = 'Anggota tidak ditemukan.';

type Limits = Pick<Env, 'CLASS_MAX_PER_USER' | 'CLASS_MAX_OWNED' | 'CLASS_MAX_MEMBERS'>;

export const generateCode = (): string =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

/** Jalankan `save` dengan kode baru; ulangi bila kode kebetulan sudah terpakai. */
async function withFreshCode<T>(save: (code: string) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await save(generateCode());
    } catch (err) {
      if (!isUniqueViolation(err) || attempt >= 5) throw err;
    }
  }
}

const memberCount = (status: ClassMember['status']) =>
  sql<number>`(select count(*)::int from class_members m where m.class_id = ${classes.id} and m.status = ${status})`;

async function countMembers(db: DbLike, classId: string, status: ClassMember['status']): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(classMembers)
    .where(and(eq(classMembers.classId, classId), eq(classMembers.status, status)));
  return row?.n ?? 0;
}

/** Kunci baris user supaya batas jumlah kelas tidak bisa dilewati oleh permintaan bersamaan. */
async function lockUser(tx: Tx, userId: string): Promise<void> {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
}

/** Kunci baris kelas: perubahan anggota dan peran kosma di satu kelas berjalan bergantian. */
async function lockClass(tx: Tx, classId: string): Promise<void> {
  await tx.select({ id: classes.id }).from(classes).where(eq(classes.id, classId)).for('update');
}

async function assertClassQuota(tx: Tx, userId: string, limits: Limits): Promise<void> {
  const [row] = await tx.select({ n: count() }).from(classMembers).where(eq(classMembers.userId, userId));
  if ((row?.n ?? 0) >= limits.CLASS_MAX_PER_USER)
    throw new AppError(
      409,
      'CLASS_LIMIT',
      `Kamu sudah berada di ${limits.CLASS_MAX_PER_USER} kelas. Keluar dari salah satu dulu.`,
    );
}

async function assertOwnedQuota(tx: Tx, userId: string, limits: Limits, message: string): Promise<void> {
  const [row] = await tx
    .select({ n: count() })
    .from(classMembers)
    .where(and(eq(classMembers.userId, userId), eq(classMembers.role, 'kosma')));
  if ((row?.n ?? 0) >= limits.CLASS_MAX_OWNED) throw new AppError(409, 'CLASS_LIMIT', message);
}

function assertNim(user: User): void {
  const nim = 'Isi NIM dulu supaya kosma bisa mengenalimu.';
  if (!user.nim) throw new AppError(409, 'NIM_REQUIRED', nim, { nim });
}

// ---------- Bentuk respons ----------

const logoUrlOf = (id: string, updatedAt: Date | null) =>
  updatedAt ? `/api/classes/${id}/logo?v=${updatedAt.getTime()}` : null;

const classInfo = (c: Class) => ({
  id: c.id,
  name: c.name,
  university: c.university,
  faculty: c.faculty,
  studyProgram: c.studyProgram,
  term: c.term,
  description: c.description,
  semesterEndDate: c.semesterEndDate,
  totalMeetings: c.totalMeetings,
  currentMeeting: c.currentMeeting,
  logoUrl: logoUrlOf(c.id, c.logoUpdatedAt),
});

/** Teks ajakan siap tempel (SPRINT_KELAS §3.1); baris kosong dilewati. */
export function shareText(c: Class, link: string): string {
  const campus = [c.university, c.studyProgram, c.term].filter(Boolean).join(' · ');
  const head = [`Gabung kelas ${c.name} di CampusFlow`, campus, c.description].filter(Boolean).join('\n');
  return `${head}

Di sini kita bisa lihat tugas, jadwal, info dari PJ, dan kehadiran dosen dalam satu tempat.
Gabung: ${link}
Kode kelas: ${c.joinCode}`;
}

/** Detail kelas; kode, tautan, dan jumlah permintaan gabung untuk kosma dan wakosma. */
export async function classDetail({ cls, role }: ClassAccess, env: Env) {
  const admin = isClassAdmin(role);
  const detail = {
    ...classInfo(cls),
    role,
    isAdmin: admin,
    memberCount: await countMembers(getDb(), cls.id, 'active'),
    joinMode: cls.joinMode,
    joinOpen: cls.joinOpen,
  };
  if (!admin) return detail;
  const shareLink = `${env.APP_ORIGIN}/j/${cls.joinCode}`;
  return {
    ...detail,
    pendingCount: await countMembers(getDb(), cls.id, 'pending'),
    joinCode: cls.joinCode,
    shareLink,
    shareText: shareText(cls, shareLink),
  };
}

// ---------- Kelas ----------

export async function createClass(user: User, input: CreateClassInput, limits: Limits): Promise<ClassAccess> {
  assertNim(user);
  const cls = await withFreshCode((joinCode) =>
    getDb().transaction(async (tx) => {
      await lockUser(tx, user.id);
      await assertOwnedQuota(
        tx,
        user.id,
        limits,
        `Kamu sudah menjadi kosma di ${limits.CLASS_MAX_OWNED} kelas.`,
      );
      await assertClassQuota(tx, user.id, limits);
      const [row] = await tx
        .insert(classes)
        .values({ ...input, joinCode, createdBy: user.id, currentMeetingOn: localDateString(new Date()) })
        .returning(classSelect);
      if (!row) throw new Error('gagal membuat kelas');
      await tx.insert(classMembers).values({ classId: row.id, userId: user.id, role: 'kosma' });
      return row;
    }),
  );
  return { cls, role: 'kosma' };
}

export async function listClasses(userId: string) {
  const rows = await getDb()
    .select({
      id: classes.id,
      name: classes.name,
      university: classes.university,
      studyProgram: classes.studyProgram,
      term: classes.term,
      semesterEndDate: classes.semesterEndDate,
      totalMeetings: classes.totalMeetings,
      currentMeeting: classes.currentMeeting,
      logoUpdatedAt: classes.logoUpdatedAt,
      role: classMembers.role,
      status: classMembers.status,
      memberCount: memberCount('active'),
      pendingCount: memberCount('pending'),
    })
    .from(classMembers)
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .where(eq(classMembers.userId, userId))
    .orderBy(asc(classMembers.status), asc(classes.name), asc(classes.id));
  return rows.map(({ pendingCount, logoUpdatedAt, ...row }) => {
    const base = { ...row, logoUrl: logoUrlOf(row.id, logoUpdatedAt) };
    return isClassAdmin(row.role) ? { ...base, pendingCount } : base;
  });
}

export async function updateClass(cls: Class, patch: UpdateClassInput): Promise<Class> {
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  if (!Object.keys(set).length) return cls;
  const total = (set.totalMeetings as number | undefined) ?? cls.totalMeetings;
  const current = (set.currentMeeting as number | undefined) ?? cls.currentMeeting;
  if (current > total) {
    throw validationError(
      { currentMeeting: `Pertemuan berjalan tidak boleh melebihi total pertemuan (${total})` },
      'Checkpoint pertemuan melebihi total pertemuan.',
    );
  }
  // Tanggal checkpoint (WIB) dipakai prediksi Kalender untuk menghitung pertemuan sesudahnya (ADR-039).
  if (set.currentMeeting !== undefined) set.currentMeetingOn = localDateString(new Date());
  const [row] = await getDb().update(classes).set(set).where(eq(classes.id, cls.id)).returning(classSelect);
  return row ?? cls;
}

export async function setClassLogo(cls: Class, mime: string, content: Buffer): Promise<Class> {
  const [row] = await getDb()
    .update(classes)
    .set({ logoMime: mime, logoContent: content, logoUpdatedAt: new Date() })
    .where(eq(classes.id, cls.id))
    .returning(classSelect);
  return row ?? cls;
}

export async function clearClassLogo(cls: Class): Promise<void> {
  await getDb()
    .update(classes)
    .set({ logoMime: null, logoContent: null, logoUpdatedAt: null })
    .where(eq(classes.id, cls.id));
}

export async function getClassLogo(classId: string): Promise<{ mime: string; content: Buffer } | null> {
  const [row] = await getDb()
    .select({ mime: classes.logoMime, content: classes.logoContent })
    .from(classes)
    .where(eq(classes.id, classId))
    .limit(1);
  return row?.mime && row.content ? { mime: row.mime, content: row.content } : null;
}

/** Kode baru; kode dan tautan lama langsung mati. */
export async function regenerateCode(cls: Class): Promise<Class> {
  return withFreshCode(async (joinCode) => {
    const [row] = await getDb()
      .update(classes)
      .set({ joinCode })
      .where(eq(classes.id, cls.id))
      .returning(classSelect);
    return row ?? cls;
  });
}

async function removeClass(tx: Tx, classId: string): Promise<void> {
  await deleteAssignments(tx, eq(assignments.classId, classId));
  await tx.delete(classes).where(eq(classes.id, classId));
}

export async function deleteClass(cls: Class, confirmName: string): Promise<void> {
  if (confirmName !== cls.name) throw validationError({ confirmName: 'Nama kelas tidak sama' });
  await getDb().transaction((tx) => removeClass(tx, cls.id));
}

// ---------- Gabung ----------

/** Kelas dari kode, atau 404. Kode yang mustahil tidak sampai ke DB. */
export async function classByCode(rawCode: unknown, db: DbLike = getDb()): Promise<Class> {
  const code = normalizeCode(rawCode);
  const [cls] = code
    ? await db.select(classSelect).from(classes).where(eq(classes.joinCode, code)).limit(1)
    : [];
  if (!cls) throw notFound(CODE_NOT_FOUND);
  return cls;
}

/** Pratinjau publik: tanpa data anggota dan tanpa id. */
export async function previewClass(rawCode: unknown, limits: Limits) {
  const cls = await classByCode(rawCode);
  const members = await countMembers(getDb(), cls.id, 'active');
  return {
    name: cls.name,
    university: cls.university,
    faculty: cls.faculty,
    studyProgram: cls.studyProgram,
    term: cls.term,
    description: cls.description,
    memberCount: members,
    joinable: cls.joinOpen && members < limits.CLASS_MAX_MEMBERS,
    joinMode: cls.joinMode,
  };
}

const classFull = () =>
  new AppError(409, 'CLASS_FULL', 'Kelas ini sudah penuh. Hubungi kosma untuk mengatur anggota.');

export async function joinClass(
  user: User,
  rawCode: string,
  limits: Limits,
): Promise<{ status: ClassMember['status']; classId: string }> {
  const cls = await classByCode(rawCode);
  const result = await getDb().transaction(async (tx) => {
    await lockUser(tx, user.id);
    const [existing] = await tx
      .select()
      .from(classMembers)
      .where(and(eq(classMembers.classId, cls.id), eq(classMembers.userId, user.id)))
      .limit(1);
    if (existing) return { status: existing.status, notes: [] };
    assertNim(user);
    // Kunci kelas: batas anggota dan status pendaftaran dibaca dari baris terbaru.
    const [locked] = await tx
      .select({ joinOpen: classes.joinOpen, joinMode: classes.joinMode, joinCode: classes.joinCode })
      .from(classes)
      .where(eq(classes.id, cls.id))
      .for('update');
    if (!locked) throw notFound(CODE_NOT_FOUND);
    if (!locked.joinOpen || locked.joinCode !== cls.joinCode)
      throw new AppError(409, 'CLASS_CLOSED', 'Pendaftaran kelas ini sedang ditutup oleh kosma.');
    await assertClassQuota(tx, user.id, limits);
    const status: ClassMember['status'] = locked.joinMode === 'open' ? 'active' : 'pending';
    const active = await countMembers(tx, cls.id, 'active');
    if (active >= limits.CLASS_MAX_MEMBERS) throw classFull();
    // Antrean juga dibatasi supaya kode yang bocor tidak bisa membanjiri kosma.
    if (status === 'pending' && (await countMembers(tx, cls.id, 'pending')) >= limits.CLASS_MAX_MEMBERS)
      throw classFull();
    const joinedAt = new Date();
    await tx.insert(classMembers).values({ classId: cls.id, userId: user.id, status, joinedAt });
    if (status === 'active') return { status, notes: [] };
    const admins = await tx
      .select({ id: classMembers.userId })
      .from(classMembers)
      .where(
        and(
          eq(classMembers.classId, cls.id),
          eq(classMembers.status, 'active'),
          inArray(classMembers.role, ['kosma', 'wakosma']),
        ),
      );
    const notes = await insertNotifications(
      tx,
      admins.map((a) => ({
        userId: a.id,
        kind: 'class_join_request' as const,
        dedupeKey: `class_join:${cls.id.slice(0, 8)}:${user.id}:${a.id.slice(0, 8)}:${joinedAt.getTime()}`,
        title: `${user.name} ingin bergabung ke ${cls.name}`,
        body: 'Buka tab Anggota untuk menyetujui atau menolak.',
        url: `/#kelas-detail?id=${cls.id}&tab=anggota`,
      })),
    );
    return { status, notes };
  });
  void pushInBackground(result.notes);
  if (result.status === 'active') await syncClassAssignmentsSafely(user.id);
  return { status: result.status, classId: cls.id };
}

// ---------- Anggota ----------

export async function listMembers({ cls, role }: ClassAccess) {
  const admin = isClassAdmin(role);
  const [rows, pjs] = await Promise.all([
    getDb()
      .select({
        id: users.id,
        name: users.name,
        nim: users.nim,
        whatsapp: users.whatsapp,
        avatarUpdatedAt: users.avatarUpdatedAt,
        role: classMembers.role,
        status: classMembers.status,
        joinedAt: classMembers.joinedAt,
      })
      .from(classMembers)
      .innerJoin(users, eq(users.id, classMembers.userId))
      .where(eq(classMembers.classId, cls.id))
      .orderBy(
        desc(eq(classMembers.role, 'kosma')),
        desc(eq(classMembers.role, 'wakosma')),
        asc(users.name),
        asc(users.id),
      ),
    getDb()
      .select({ userId: coursePjs.userId, courseName: classCourses.name })
      .from(coursePjs)
      .innerJoin(classCourses, eq(classCourses.id, coursePjs.courseId))
      .where(eq(classCourses.classId, cls.id))
      .orderBy(asc(classCourses.name)),
  ]);
  const pjMap = new Map<string, string[]>();
  for (const p of pjs) {
    const list = pjMap.get(p.userId) ?? [];
    list.push(p.courseName);
    pjMap.set(p.userId, list);
  }
  const dto = ({ status: _status, nim, joinedAt, avatarUpdatedAt, ...m }: (typeof rows)[number]) => {
    const base = {
      ...m,
      avatarUrl: avatarUpdatedAt ? `/api/users/${m.id}/avatar?v=${avatarUpdatedAt.getTime()}` : null,
      pjCourses: pjMap.get(m.id) ?? [],
    };
    return admin ? { ...base, nim, joinedAt: joinedAt.toISOString() } : base;
  };
  return {
    members: rows.filter((m) => m.status === 'active').map(dto),
    ...(admin ? { pending: rows.filter((m) => m.status === 'pending').map(dto) } : {}),
  };
}

/** Hapus keanggotaan beserta tugas turunan kelas dan peran PJ-nya. Tugas pribadi tetap. */
async function dropMember(tx: Tx, classId: string, userId: string): Promise<void> {
  await removeClassTasks(tx, classId, userId);
  const courses = tx
    .select({ id: classCourses.id })
    .from(classCourses)
    .where(eq(classCourses.classId, classId));
  await tx.delete(coursePjs).where(and(eq(coursePjs.userId, userId), inArray(coursePjs.courseId, courses)));
  await tx
    .delete(classMembers)
    .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)));
}

async function getMember(db: DbLike, classId: string, rawUserId: unknown): Promise<ClassMember> {
  const userId = requireUuid(rawUserId, MEMBER_NOT_FOUND);
  const [row] = await db
    .select()
    .from(classMembers)
    .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)))
    .limit(1);
  if (!row) throw notFound(MEMBER_NOT_FOUND);
  return row;
}

/** Keluar dari kelas, atau batalkan permintaan gabung yang masih menunggu. */
export async function leaveClass(rawClassId: unknown, userId: string): Promise<void> {
  const classId = requireUuid(rawClassId, CLASS_NOT_FOUND);
  await getDb().transaction(async (tx) => {
    await lockClass(tx, classId);
    const [member] = await tx
      .select({ role: classMembers.role })
      .from(classMembers)
      .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)));
    if (!member) throw notFound(CLASS_NOT_FOUND);
    if (member.role === 'kosma')
      throw conflict('Pindahkan peran kosma ke anggota lain sebelum keluar dari kelas.');
    await dropMember(tx, classId, userId);
  });
}

/** Keluarkan anggota atau tolak permintaan gabung. Wakosma tidak bisa mengeluarkan kosma/wakosma. */
export async function removeMember({ cls, role }: ClassAccess, rawUserId: unknown): Promise<void> {
  await getDb().transaction(async (tx) => {
    await lockClass(tx, cls.id);
    const member = await getMember(tx, cls.id, rawUserId);
    if (member.role === 'kosma') throw conflict('Kosma tidak bisa dikeluarkan. Pindahkan perannya dulu.');
    if (role === 'wakosma' && member.role === 'wakosma')
      throw new AppError(403, 'FORBIDDEN', 'Hanya kosma yang bisa mengeluarkan wakosma.');
    await dropMember(tx, cls.id, member.userId);
  });
}

/** Angkat atau copot Wakil Kosma (khusus kosma). */
export async function setWakosma(
  { cls }: ClassAccess,
  rawUserId: unknown,
  makeWakosma: boolean,
): Promise<void> {
  await getDb().transaction(async (tx) => {
    await lockClass(tx, cls.id);
    const target = await getMember(tx, cls.id, rawUserId);
    if (target.role === 'kosma') throw conflict('Kosma tidak bisa diubah menjadi wakosma.');
    if (target.status !== 'active') throw conflict('Setujui dulu anggota ini sebelum mengubah perannya.');
    await tx
      .update(classMembers)
      .set({ role: makeWakosma ? 'wakosma' : 'member' })
      .where(and(eq(classMembers.classId, cls.id), eq(classMembers.userId, target.userId)));
  });
}

export async function approveMember({ cls }: ClassAccess, rawUserId: unknown, limits: Limits): Promise<void> {
  const userId = await getDb().transaction(async (tx) => {
    await lockClass(tx, cls.id);
    const member = await getMember(tx, cls.id, rawUserId);
    if (member.status === 'active') return null;
    if ((await countMembers(tx, cls.id, 'active')) >= limits.CLASS_MAX_MEMBERS) throw classFull();
    await tx
      .update(classMembers)
      .set({ status: 'active', joinedAt: new Date() })
      .where(and(eq(classMembers.classId, cls.id), eq(classMembers.userId, member.userId)));
    return member.userId;
  });
  if (userId) await syncClassAssignmentsSafely(userId);
}

/** Pindahkan peran kosma; kosma lama menjadi anggota biasa. */
export async function transferKosma(
  { cls }: ClassAccess,
  fromUserId: string,
  rawUserId: unknown,
  limits: Limits,
): Promise<void> {
  await getDb().transaction(async (tx) => {
    await lockClass(tx, cls.id);
    // Peran pemanggil dibaca ulang: bisa saja baru dipindahkan lewat permintaan lain.
    if ((await getMember(tx, cls.id, fromUserId)).role !== 'kosma')
      throw conflict('Peran kosma kelas ini sudah dipindahkan.');
    const target = await getMember(tx, cls.id, rawUserId);
    if (target.userId === fromUserId) return;
    if (target.status !== 'active') throw conflict('Setujui dulu anggota ini sebelum menjadikannya kosma.');
    await lockUser(tx, target.userId);
    await assertOwnedQuota(
      tx,
      target.userId,
      limits,
      `Anggota ini sudah menjadi kosma di ${limits.CLASS_MAX_OWNED} kelas.`,
    );
    const setRole = (userId: string, role: ClassMember['role']) =>
      tx
        .update(classMembers)
        .set({ role })
        .where(and(eq(classMembers.classId, cls.id), eq(classMembers.userId, userId)))
        .returning({ id: classMembers.userId });
    await setRole(fromUserId, 'member');
    // Akun target bisa terhapus sewaktu menunggu kunci: batalkan, jangan sampai kelas tanpa kosma.
    if (!(await setRole(target.userId, 'kosma')).length) throw notFound(MEMBER_NOT_FOUND);
  });
}

/**
 * Sebelum akun dihapus: kelas yang dikosmai user dan masih punya anggota lain harus dipindahkan dulu;
 * kelas tanpa anggota lain ikut dihapus supaya tidak ada kelas tanpa kosma.
 */
export async function releaseOwnedClasses(tx: Tx, userId: string): Promise<void> {
  await lockUser(tx, userId); // transferKosma mengunci baris yang sama: peran baru tidak menyelip di sini
  const owned = await tx
    .select({ id: classes.id, name: classes.name })
    .from(classMembers)
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .where(and(eq(classMembers.userId, userId), eq(classMembers.role, 'kosma')))
    .for('update');
  for (const cls of owned) {
    const [others] = await tx
      .select({ n: count() })
      .from(classMembers)
      .where(
        and(
          eq(classMembers.classId, cls.id),
          eq(classMembers.status, 'active'),
          ne(classMembers.userId, userId),
        ),
      );
    if (others?.n)
      throw conflict(`Kamu masih kosma di kelas ${cls.name}. Pindahkan perannya atau hapus kelasnya dulu.`);
    await removeClass(tx, cls.id);
  }
}
