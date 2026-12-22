import { eq } from 'drizzle-orm';
import type { Express } from 'express';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '../src/db/client.js';
import { classes } from '../src/db/schema.js';
import {
  createClassWith,
  createCourseIn,
  createTestApp,
  joinAs,
  resetDb,
  type TestClass,
} from './helpers.js';

// AR-03 / ADR-039: nomor pertemuan dihitung maju dari tanggal checkpoint, jadi tidak mundur
// walau kosma lupa menekan "+1 Pertemuan".
const SUN_13_DEC = new Date('2026-12-13T05:00:00Z'); // Minggu 13 Des 2026, 12.00 WIB
const SUN_10_JAN = new Date('2027-01-10T05:00:00Z'); // empat minggu kemudian

let app: Express;
beforeAll(() => {
  app = createTestApp();
});
beforeEach(resetDb);
afterEach(() => {
  vi.useRealTimers();
});

/** Kelas 16 pertemuan, checkpoint P1, satu mata kuliah tiap Senin. */
async function setup() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SUN_13_DEC);
  const cls = await createClassWith(app);
  await cls.kosma.agent.patch(`/api/classes/${cls.id}`).send({ totalMeetings: 16, currentMeeting: 1 });
  const course = await createCourseIn(cls, {
    name: 'Basis Data',
    meetings: [{ dayOfWeek: 1, startTime: '08:00', endTime: '09:40', room: 'Lab 1' }],
  });
  const ovUrl = `/api/classes/${cls.id}/courses/${course.id}/calendar-overrides`;
  return { cls, course, ovUrl };
}

const lastDate = async (cls: TestClass, ovUrl: string): Promise<string | null> =>
  (await cls.kosma.agent.get(ovUrl)).body.predictedLastDate;

describe('checkpoint pertemuan (current_meeting_on)', () => {
  it('prediksi akhir tetap sama walau dilihat 4 minggu kemudian tanpa menekan +1', async () => {
    const { cls, course, ovUrl } = await setup();
    const member = await joinAs(app, cls, 'Mahasiswa');
    expect(await lastDate(cls, ovUrl)).toBe('2027-03-22');

    vi.setSystemTime(SUN_10_JAN);
    expect(await lastDate(cls, ovUrl)).toBe('2027-03-22');
    // Senin 11 Jan adalah P6 (14, 21, 28 Des dan 4 Jan sudah lewat), bukan P2.
    const jan = await member.agent.get('/api/calendar?month=2027-01');
    const next = jan.body.events.find(
      (e: { courseId?: string; date: string }) => e.courseId === course.id && e.date === '2027-01-11',
    );
    expect(next).toMatchObject({ meetingNumber: 6, totalMeetings: 16 });
  });

  it('libur sebelum dan sesudah hari ini tetap menggeser pertemuan', async () => {
    const { cls, ovUrl } = await setup();
    expect((await cls.kosma.agent.put(ovUrl).send({ date: '2026-12-28', kind: 'holiday' })).status).toBe(200);
    expect(await lastDate(cls, ovUrl)).toBe('2027-03-29');

    vi.setSystemTime(SUN_10_JAN);
    expect(await lastDate(cls, ovUrl)).toBe('2027-03-29'); // libur 28 Des tidak dihitung sebagai pertemuan
    expect((await cls.kosma.agent.put(ovUrl).send({ date: '2027-02-01', kind: 'holiday' })).status).toBe(200);
    expect(await lastDate(cls, ovUrl)).toBe('2027-04-05');
  });

  it('menyetel checkpoint mencatat tanggalnya; kelas lama (null) memakai perilaku lama', async () => {
    const { cls, ovUrl } = await setup();
    const [row] = await getDb()
      .select({ on: classes.currentMeetingOn })
      .from(classes)
      .where(eq(classes.id, cls.id));
    expect(row?.on).toBe('2026-12-13');

    await getDb().update(classes).set({ currentMeetingOn: null }).where(eq(classes.id, cls.id));
    vi.setSystemTime(SUN_10_JAN);
    // Tanpa tanggal checkpoint, P2 jatuh pada Senin terdekat (11 Jan) dan prediksi akhir bergeser.
    expect(await lastDate(cls, ovUrl)).toBe('2027-04-19');

    // Begitu kosma menyetel checkpoint sekali, hitungan maju mulai berlaku.
    await cls.kosma.agent.patch(`/api/classes/${cls.id}`).send({ currentMeeting: 5 });
    vi.setSystemTime(new Date('2027-02-07T05:00:00Z')); // 4 minggu lagi
    expect(await lastDate(cls, ovUrl)).toBe('2027-03-22');
  });
});
