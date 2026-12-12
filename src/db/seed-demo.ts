/**
 * Data demo: akun demo@campusflow.local (NIM 1200000001) + tugas, jadwal, agenda contoh, lalu kelas
 * IF-5A yang diurus kosma@campusflow.local dengan mata kuliah, PJ, posting, dan kehadiran dosen.
 * Idempoten: hanya akun dan kelas demo yang dihapus lalu dibuat ulang (cascade ke datanya).
 * Jalankan: npm run db:seed:demo (dev) atau `node dist/db/seed-demo.js` di container.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq, inArray, or } from 'drizzle-orm';
import { loadDotEnv } from '../config/env.js';
import { addDays, isoWeekday, localDateString, parseDateString, zonedTimeToUtc } from '../lib/time.js';
import { hashPassword } from '../modules/auth/password.js';
import { requireCourse } from '../modules/classes/access.js';
import { confirmAttendance, reportAttendance } from '../modules/classes/attendance.js';
import { createCourse, setPjs } from '../modules/classes/courses.js';
import { createPost } from '../modules/classes/posts.js';
import { createClassSchema } from '../modules/classes/schemas.js';
import { createClass, joinClass } from '../modules/classes/service.js';
import { closeDb, getDb, initDb, type Tx } from './client.js';
import { DEFAULT_CONSENT_TEXT } from '../modules/surveys/schemas.js';
import {
  agendas,
  classes,
  classMembers,
  classSchedules,
  surveys,
  tasks,
  users,
  type SurveyQuestion,
  type User,
} from './schema.js';

export const DEMO_EMAIL = 'demo@campusflow.local';
export const DEMO_NIM = '1200000001';
export const DEMO_ADMIN_EMAIL = 'admin@campusflow.local';
export const DEMO_ADMIN_NIM = '1200000000';
export const DEMO_CLASS = 'IF-5A';
export const DEMO_KOSMA_EMAIL = 'kosma@campusflow.local';
/** Kosma lalu tiga anggota; akun demo utama ikut bergabung dan menjadi PJ. */
const DEMO_CLASSMATES = [
  { name: 'Rani Pratiwi', nim: '1200000002', email: DEMO_KOSMA_EMAIL },
  { name: 'Budi Santoso', nim: '1200000003', email: 'budi@campusflow.local' },
  { name: 'Cici Permata', nim: '1200000004', email: 'cici@campusflow.local' },
  { name: 'Dodi Firmansyah', nim: '1200000005', email: 'dodi@campusflow.local' },
];
export const DEMO_SURVEY_TITLE = 'Survei Pengelolaan Waktu Belajar Mahasiswa';

/** Pertanyaan contoh dari variabel proposal Bab 2.1 (SPRINT_ADMIN §8). */
export const DEMO_SURVEY_QUESTIONS: SurveyQuestion[] = [
  {
    id: 'q1_catat',
    type: 'single',
    label: 'Di mana kamu biasanya mencatat tugas kuliah?',
    required: true,
    options: [
      'Buku/kertas',
      'Aplikasi catatan HP',
      'Grup WhatsApp/chat',
      'Kalender digital',
      'Tidak dicatat, hanya diingat',
    ],
  },
  {
    id: 'q2_terlambat',
    type: 'scale',
    label: 'Seberapa sering kamu hampir atau benar-benar terlambat mengumpulkan tugas?',
    required: true,
    scaleMin: 1,
    scaleMax: 5,
    minLabel: 'Tidak pernah',
    maxLabel: 'Sangat sering',
  },
  {
    id: 'q3_kendala',
    type: 'multiple',
    label: 'Kendala apa yang paling sering kamu alami saat mengatur waktu belajar?',
    required: true,
    options: [
      'Tugas menumpuk di waktu berdekatan',
      'Sulit menentukan prioritas',
      'Menunda-nunda',
      'Jadwal sering berubah',
      'Lupa tenggat',
      'Lainnya',
    ],
  },
  {
    id: 'q4_membantu',
    type: 'scale',
    label: 'Seberapa membantu CampusFlow dalam mengatur tugasmu?',
    required: true,
    scaleMin: 1,
    scaleMax: 5,
    minLabel: 'Tidak membantu',
    maxLabel: 'Sangat membantu',
  },
  {
    id: 'q5_saran',
    type: 'long_text',
    label: 'Fitur apa yang paling kamu butuhkan atau saran untuk CampusFlow?',
    required: false,
  },
];
const TZ = 'Asia/Jakarta';
const HOUR = 3_600_000;

/** Waktu lokal WIB → Date (UTC). */
function wib(dateStr: string, time: string): Date {
  const p = parseDateString(dateStr)!;
  const [h, m] = time.split(':').map(Number) as [number, number];
  return zonedTimeToUtc(p.year, p.month, p.day, h, m, 0, TZ);
}

type NewUser = typeof users.$inferInsert;

/** Hapus lalu buat ulang akun demo; menolak bila NIM-nya dipakai akun sungguhan. */
async function recreateUser(
  tx: Tx,
  input: Pick<NewUser, 'name' | 'nim' | 'email' | 'passwordHash'> & Partial<NewUser>,
): Promise<User> {
  const nim = input.nim as string;
  const existing = await tx
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(or(eq(users.email, input.email), eq(users.nim, nim)));
  const foreign = existing.find((u) => u.email !== input.email);
  if (foreign)
    throw new Error(`NIM ${nim} sudah dipakai akun lain (${foreign.email}); seed demo dibatalkan.`);
  if (existing.length) await tx.delete(users).where(eq(users.email, input.email));
  const [user] = await tx
    .insert(users)
    .values({
      studyProgram: 'Teknik Informatika',
      faculty: 'Fakultas Sains dan Teknologi',
      university: 'Universitas Contoh',
      timezone: TZ,
      onboardedAt: new Date(),
      ...input,
    })
    .returning();
  return user!;
}

export async function seedDemo(password: string, now = new Date()): Promise<{ userId: string }> {
  if (password.length < 8) throw new Error('DEMO_PASSWORD minimal 8 karakter.');
  const db = getDb();
  const passwordHash = await hashPassword(password);

  return db.transaction(async (tx) => {
    const user = await recreateUser(tx, {
      name: 'Mahasiswa Demo',
      nim: DEMO_NIM,
      email: DEMO_EMAIL,
      passwordHash,
      semester: 5,
    });
    const userId = user.id;

    const today = localDateString(now, TZ);
    const day = (n: number) => addDays(today, n);
    const ago = (h: number) => new Date(now.getTime() - h * HOUR);

    await tx.insert(tasks).values([
      {
        userId,
        title: 'Laporan Praktikum Jaringan',
        course: 'Jaringan Komputer',
        description: 'Analisis paket Wireshark dan konfigurasi routing statis.',
        dueAt: wib(day(-1), '23:59'),
        priority: 'high',
        status: 'todo',
      },
      {
        userId,
        title: 'Kuis Online Basis Data',
        course: 'Basis Data',
        description: 'Kuis normalisasi (1NF–BCNF) di LMS.',
        dueAt: wib(today, '23:59'),
        priority: 'medium',
        status: 'doing',
      },
      {
        userId,
        title: 'Desain ERD Sistem Perpustakaan',
        course: 'Basis Data',
        dueAt: wib(day(1), '10:00'),
        priority: 'high',
        status: 'doing',
      },
      {
        userId,
        title: 'Resume Jurnal Etika AI',
        course: 'Etika Profesi',
        description: 'Ringkasan 2 halaman + 3 pertanyaan diskusi.',
        dueAt: wib(day(1), '23:59'),
        priority: 'medium',
        status: 'todo',
      },
      {
        userId,
        title: 'Proyek Akhir Web Semantik',
        course: 'Web Semantik',
        description: 'Prototipe knowledge graph dan laporan proyek.',
        dueAt: wib(day(7), '23:59'),
        priority: 'high',
        status: 'doing',
      },
      {
        userId,
        title: 'Presentasi Kelompok Sistem Terdistribusi',
        course: 'Sistem Terdistribusi',
        dueAt: wib(day(9), '13:00'),
        priority: 'medium',
        status: 'todo',
      },
      {
        userId,
        title: 'Analisis Kompleksitas Algoritma',
        course: 'Algoritma & Pemrograman',
        description: 'Dynamic programming dan greedy.',
        dueAt: wib(day(-2), '23:59'),
        priority: 'medium',
        status: 'done',
        completedAt: ago(72),
      },
      {
        userId,
        title: 'Esai Pendidikan Kewarganegaraan',
        course: 'Kewarganegaraan',
        dueAt: wib(day(2), '23:59'),
        priority: 'low',
        status: 'done',
        completedAt: ago(20),
      },
    ]);

    // Mata kuliah kelas muncul otomatis; jadwal pribadi hanya yang di luar kelas.
    await tx.insert(classSchedules).values({
      userId,
      course: 'Etika Profesi',
      dayOfWeek: 5,
      startTime: '09:00',
      endTime: '10:40',
      room: 'Gedung A 101',
      lecturer: 'Dosen Etika Profesi',
      color: '#a86a12',
    });

    await tx.insert(agendas).values([
      {
        userId,
        title: 'UTS Basis Data',
        type: 'exam',
        date: day(5),
        time: '08:00',
        notes: 'Materi pertemuan 1–7. Bawa kartu ujian.',
      },
      {
        userId,
        title: 'Seminar Proposal Kelompok',
        type: 'presentation',
        date: day(12),
        notes: 'Ruang sidang lantai 3.',
      },
    ]);

    return { userId };
  });
}

/** Pertemuan terakhir pada hari itu (paling lama 6 hari lalu, masih dalam rentang lapor). */
const lastOn = (today: string, dayOfWeek: number) =>
  addDays(today, -((isoWeekday(today) - dayOfWeek + 7) % 7));

/** Kelas IF-5A lewat service yang sama dengan API, dijalankan setelah seedDemo(). */
export async function seedClassDemo(password: string, now = new Date()): Promise<{ classId: string }> {
  const passwordHash = await hashPassword(password);
  const db = getDb();
  const [demo] = await db.select().from(users).where(eq(users.email, DEMO_EMAIL)).limit(1);
  if (!demo) throw new Error('Akun demo belum ada; jalankan seedDemo() lebih dulu.');

  const [kosma, budi, cici, dodi] = (await db.transaction(async (tx) => {
    // Kelas tidak ikut terhapus bersama akun kosma, jadi buang dulu kelas demo yang lama.
    const owned = await tx
      .select({ id: classMembers.classId })
      .from(classMembers)
      .innerJoin(users, eq(users.id, classMembers.userId))
      .where(and(eq(users.email, DEMO_KOSMA_EMAIL), eq(classMembers.role, 'kosma')));
    if (owned.length)
      await tx.delete(classes).where(
        inArray(
          classes.id,
          owned.map((o) => o.id),
        ),
      );
    const created: User[] = [];
    for (const mate of DEMO_CLASSMATES) created.push(await recreateUser(tx, { ...mate, passwordHash }));
    return created;
  })) as [User, User, User, User];

  const limits = { CLASS_MAX_PER_USER: 5, CLASS_MAX_OWNED: 3, CLASS_MAX_MEMBERS: 200 };
  const { cls } = await createClass(
    kosma,
    createClassSchema.parse({
      name: DEMO_CLASS,
      university: 'Universitas Contoh',
      faculty: 'Fakultas Sains dan Teknologi',
      studyProgram: 'Teknik Informatika',
      term: 'Semester 5',
      description: 'Kelas contoh. Info resmi dari PJ ada di tiap mata kuliah.',
    }),
    limits,
  );
  for (const member of [demo, budi, cici, dodi]) await joinClass(member, cls.joinCode, limits);

  const course = (
    name: string,
    code: string,
    lecturer: string,
    dayOfWeek: number,
    start: string,
    end: string,
    room: string,
    color: string,
  ) =>
    createCourse(cls.id, {
      name,
      code,
      lecturer,
      color,
      meetings: [{ dayOfWeek, startTime: start, endTime: end, room }],
    });
  const basdat = await course(
    'Basis Data',
    'IF301',
    'Dosen Basis Data',
    1,
    '08:00',
    '09:40',
    'Gedung A 204',
    '#3a5a78',
  );
  const jarkom = await course(
    'Jaringan Komputer',
    'IF302',
    'Dosen Jaringan',
    2,
    '10:00',
    '11:40',
    'Lab Jaringan',
    '#3f6b4a',
  );
  await course('Web Semantik', 'IF303', 'Dosen Web Semantik', 3, '13:00', '14:40', 'Gedung B 301', '#8a4f6b');
  await course(
    'Sistem Terdistribusi',
    'IF304',
    'Dosen Sistem Terdistribusi',
    4,
    '08:00',
    '09:40',
    'Gedung B 302',
    '#a86a12',
  );
  await setPjs(basdat, [demo.id]);
  await setPjs(jarkom, [budi.id]);

  const at = (user: User, courseId: string) => requireCourse(user.id, cls.id, courseId);
  const today = localDateString(now, TZ);
  await createPost(await at(demo, basdat.id), demo.id, {
    kind: 'info',
    title: 'Format laporan praktikum',
    body: 'Laporan memakai template jurusan: cover, tujuan, langkah kerja, hasil, dan kesimpulan.\nKumpulkan dalam satu PDF.',
    links: [],
    pinned: true,
  });
  await createPost(await at(budi, jarkom.id), budi.id, {
    kind: 'info',
    title: 'Praktikum pindah ke Lab 2',
    body: 'Mulai minggu ini praktikum di Lab 2 lantai 3. Bawa kabel LAN sendiri bila ada.',
    links: [],
    pinned: false,
  });
  await createPost(await at(demo, basdat.id), demo.id, {
    kind: 'assignment',
    title: 'Normalisasi tabel peminjaman',
    body: 'Normalisasikan tabel peminjaman perpustakaan dari bentuk tidak normal sampai 3NF. Tuliskan ketergantungan fungsional di setiap langkah.',
    links: [],
    pinned: false,
    dueAt: wib(addDays(today, 4), '23:59'),
    priority: 'high',
  });

  // Laporan PJ langsung terverifikasi; laporan anggota menunggu PJ dan sudah dikonfirmasi satu orang.
  await reportAttendance(await at(budi, jarkom.id), budi, {
    meetingDate: lastOn(today, 2),
    status: 'hadir',
    note: null,
  });
  const { report } = await reportAttendance(await at(cici, basdat.id), cici, {
    meetingDate: lastOn(today, 1),
    status: 'terlambat',
    note: 'Kuliah mulai 08.30',
  });
  await confirmAttendance(await at(dodi, basdat.id), dodi.id, report.id);
  return { classId: cls.id };
}

/**
 * Akun peneliti demo + 1 formulir contoh NONAKTIF. Idempoten: akunnya dibuat ulang; formulir contoh hanya dibuat bila belum ada formulir dengan judul yang sama (jawabannya tidak disentuh).
 */
export async function seedAdminDemo(password: string): Promise<{ adminId: string; surveyId: string }> {
  if (password.length < 8) throw new Error('DEMO_PASSWORD minimal 8 karakter.');
  const db = getDb();
  const passwordHash = await hashPassword(password);
  const adminId = await db.transaction(async (tx) => {
    const admin = await recreateUser(tx, {
      name: 'Peneliti Demo',
      nim: DEMO_ADMIN_NIM,
      email: DEMO_ADMIN_EMAIL,
      passwordHash,
      role: 'admin',
    });
    return admin.id;
  });

  const [found] = await db
    .select({ id: surveys.id })
    .from(surveys)
    .where(eq(surveys.title, DEMO_SURVEY_TITLE))
    .limit(1);
  const surveyId =
    found?.id ??
    (
      await db
        .insert(surveys)
        .values({
          title: DEMO_SURVEY_TITLE,
          description:
            'Formulir contoh untuk penelitian proyek Computational Thinking. Aktifkan dari Panel peneliti.',
          consentText: DEFAULT_CONSENT_TEXT,
          delaySeconds: 60,
          questions: DEMO_SURVEY_QUESTIONS,
          isActive: false,
          createdBy: adminId,
        })
        .returning({ id: surveys.id })
    )[0]!.id;
  return { adminId, surveyId };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  loadDotEnv();
  const url = process.env.DATABASE_URL;
  const password = process.env.DEMO_PASSWORD;
  if (!url || !password) {
    console.error('[seed-demo] DATABASE_URL dan DEMO_PASSWORD wajib diisi.');
    process.exit(1);
  }
  initDb(url);
  try {
    await seedDemo(password);
    console.log(`[seed-demo] akun demo siap: ${DEMO_EMAIL} / NIM ${DEMO_NIM} (password dari DEMO_PASSWORD)`);
    await seedClassDemo(password);
    console.log(
      `[seed-demo] kelas ${DEMO_CLASS} siap: kosma ${DEMO_KOSMA_EMAIL}, akun demo menjadi PJ Basis Data`,
    );
    await seedAdminDemo(password);
    console.log(
      `[seed-demo] peneliti demo siap: ${DEMO_ADMIN_EMAIL} / NIM ${DEMO_ADMIN_NIM}; formulir contoh nonaktif.`,
    );
  } catch (err) {
    console.error('[seed-demo] gagal:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}
