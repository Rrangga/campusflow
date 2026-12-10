/**
 * Data demo: akun demo@campusflow.local (NIM 1200000001) + tugas, jadwal, agenda contoh.
 * Idempoten: hanya akun demo yang dihapus lalu dibuat ulang (cascade ke datanya).
 * Jalankan: npm run db:seed:demo (dev) atau `node dist/db/seed-demo.js` di container.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, or } from 'drizzle-orm';
import { loadDotEnv } from '../config/env.js';
import { addDays, localDateString, parseDateString, zonedTimeToUtc } from '../lib/time.js';
import { hashPassword } from '../modules/auth/password.js';
import { closeDb, getDb, initDb } from './client.js';
import { createAssignment } from '../modules/assignments/service.js';
import { DEFAULT_CONSENT_TEXT } from '../modules/surveys/schemas.js';
import {
  agendas,
  assignments,
  classSchedules,
  surveys,
  tasks,
  users,
  type SurveyQuestion,
} from './schema.js';

export const DEMO_EMAIL = 'demo@campusflow.local';
export const DEMO_NIM = '1200000001';
export const DEMO_ADMIN_EMAIL = 'admin@campusflow.local';
export const DEMO_ADMIN_NIM = '1200000000';
export const DEMO_CLASS = 'IF-5A';
export const DEMO_ASSIGNMENT_TITLE = 'Laporan Praktikum 1 (contoh dari Admin)';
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

export async function seedDemo(password: string, now = new Date()): Promise<{ userId: string }> {
  if (password.length < 8) throw new Error('DEMO_PASSWORD minimal 8 karakter.');
  const db = getDb();
  const passwordHash = await hashPassword(password);

  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: users.id, email: users.email, nim: users.nim })
      .from(users)
      .where(or(eq(users.email, DEMO_EMAIL), eq(users.nim, DEMO_NIM)));
    const foreign = existing.find((u) => u.email !== DEMO_EMAIL);
    if (foreign) {
      throw new Error(`NIM ${DEMO_NIM} sudah dipakai akun lain (${foreign.email}); seed demo dibatalkan.`);
    }
    if (existing.length) await tx.delete(users).where(eq(users.email, DEMO_EMAIL));

    const [user] = await tx
      .insert(users)
      .values({
        name: 'Mahasiswa Demo',
        nim: DEMO_NIM,
        email: DEMO_EMAIL,
        passwordHash,
        studyProgram: 'Teknik Informatika',
        classGroup: DEMO_CLASS,
        faculty: 'Fakultas Sains dan Teknologi',
        university: 'Universitas Contoh',
        semester: 5,
        timezone: TZ,
      })
      .returning({ id: users.id });
    const userId = user!.id;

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

    await tx.insert(classSchedules).values([
      {
        userId,
        course: 'Basis Data',
        dayOfWeek: 1,
        startTime: '08:00',
        endTime: '09:40',
        room: 'Gedung A 204',
        lecturer: 'Dosen Basis Data',
        className: 'IF-5A',
        color: '#4b83ff',
      },
      {
        userId,
        course: 'Jaringan Komputer',
        dayOfWeek: 2,
        startTime: '10:00',
        endTime: '11:40',
        room: 'Lab Jaringan',
        lecturer: 'Dosen Jaringan',
        className: 'IF-5A',
        color: '#3fb8c9',
      },
      {
        userId,
        course: 'Web Semantik',
        dayOfWeek: 3,
        startTime: '13:00',
        endTime: '14:40',
        room: 'Gedung B 301',
        lecturer: 'Dosen Web Semantik',
        className: 'IF-5A',
        color: '#8d75ed',
      },
      {
        userId,
        course: 'Sistem Terdistribusi',
        dayOfWeek: 4,
        startTime: '08:00',
        endTime: '09:40',
        room: 'Gedung B 302',
        lecturer: 'Dosen Sistem Terdistribusi',
        className: 'IF-5A',
        color: '#f2a04d',
      },
      {
        userId,
        course: 'Etika Profesi',
        dayOfWeek: 5,
        startTime: '09:00',
        endTime: '10:40',
        room: 'Gedung A 101',
        lecturer: 'Dosen Etika Profesi',
        className: 'IF-5A',
        color: '#39b98a',
      },
    ]);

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

/**
 * Akun admin demo + 1 penugasan contoh ke kelas IF-5A + 1 formulir contoh NONAKTIF.
 * Idempoten: admin demo dibuat ulang (penugasan buatannya ikut dihapus lalu dibuat lagi);
 * formulir contoh hanya dibuat bila belum ada formulir dengan judul yang sama (jawabannya tidak disentuh).
 */
export async function seedAdminDemo(
  password: string,
  now = new Date(),
): Promise<{ adminId: string; assignmentId: string; recipients: number; surveyId: string }> {
  if (password.length < 8) throw new Error('DEMO_PASSWORD minimal 8 karakter.');
  const db = getDb();
  const passwordHash = await hashPassword(password);
  const adminId = await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(or(eq(users.email, DEMO_ADMIN_EMAIL), eq(users.nim, DEMO_ADMIN_NIM)));
    const foreign = existing.find((u) => u.email !== DEMO_ADMIN_EMAIL);
    if (foreign) {
      throw new Error(
        `NIM ${DEMO_ADMIN_NIM} sudah dipakai akun lain (${foreign.email}); seed admin dibatalkan.`,
      );
    }
    for (const u of existing) {
      await tx.delete(assignments).where(eq(assignments.createdBy, u.id));
      await tx.delete(users).where(eq(users.id, u.id));
    }
    const [admin] = await tx
      .insert(users)
      .values({
        name: 'Admin Demo',
        nim: DEMO_ADMIN_NIM,
        email: DEMO_ADMIN_EMAIL,
        passwordHash,
        role: 'admin',
        studyProgram: 'Teknik Informatika',
        university: 'Universitas Contoh',
        timezone: TZ,
      })
      .returning({ id: users.id });
    return admin!.id;
  });

  const due = wib(addDays(localDateString(now, TZ), 5), '23:59');
  const { assignment, recipients, delivery } = await createAssignment(adminId, {
    title: DEMO_ASSIGNMENT_TITLE,
    course: 'Jaringan Komputer',
    description: 'Contoh penugasan dari admin: unggah laporan praktikum dalam format PDF ke LMS.',
    dueAt: due,
    priority: 'high',
    target: { type: 'class_group', value: DEMO_CLASS },
  });
  await delivery.catch(() => 0);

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
            'Formulir contoh untuk penelitian proyek Computational Thinking. Aktifkan dari Dashboard Admin → Formulir.',
          consentText: DEFAULT_CONSENT_TEXT,
          delaySeconds: 60,
          questions: DEMO_SURVEY_QUESTIONS,
          isActive: false,
          createdBy: adminId,
        })
        .returning({ id: surveys.id })
    )[0]!.id;
  return { adminId, assignmentId: assignment.id, recipients, surveyId };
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
    const r = await seedAdminDemo(password);
    console.log(
      `[seed-demo] admin demo siap: ${DEMO_ADMIN_EMAIL} / NIM ${DEMO_ADMIN_NIM}; penugasan contoh ke ${DEMO_CLASS} (${r.recipients} penerima); formulir contoh nonaktif.`,
    );
  } catch (err) {
    console.error('[seed-demo] gagal:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}
