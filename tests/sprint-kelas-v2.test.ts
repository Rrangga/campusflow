import type { Express } from 'express';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { redactIdentity } from '../src/modules/ai/context.js';
import {
  createClassWith,
  createCourseIn,
  createTestApp,
  createUser,
  joinAs,
  resetDb,
  type LoggedInUser,
} from './helpers.js';

const PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);
const FAKE_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'latin1');

const putBin = (u: LoggedInUser, url: string, name: string, buf: Buffer) =>
  u.agent
    .put(url)
    .set('Content-Type', 'application/octet-stream')
    .set('X-File-Name', encodeURIComponent(name))
    .send(buf);

const postBin = (u: LoggedInUser, url: string, name: string, buf: Buffer) =>
  u.agent
    .post(url)
    .set('Content-Type', 'application/octet-stream')
    .set('X-File-Name', encodeURIComponent(name))
    .send(buf);

let app: Express;

beforeAll(() => {
  app = createTestApp();
});
beforeEach(resetDb);
afterEach(() => {
  vi.useRealTimers();
});

describe('Sprint Kelas v2 (REV-01..07)', () => {
  it('REV-01: kosma angkat/copot wakosma, hak akses wakosma vs anggota, dan badge PJ di daftar anggota', async () => {
    const cls = await createClassWith(app);
    const course = await createCourseIn(cls);
    const wakosma = await joinAs(app, cls, 'Wakil Kosma');
    const pj = await joinAs(app, cls, 'PJ Basdat');
    const member = await joinAs(app, cls, 'Anggota Biasa');
    const outsider = await createUser(app);

    // Anggota biasa tidak boleh angkat wakosma (403); orang luar 404.
    expect(
      (
        await member.agent
          .patch(`/api/classes/${cls.id}/members/${pj.user.id}`)
          .send({ action: 'make_wakosma' })
      ).status,
    ).toBe(403);
    expect(
      (
        await outsider.agent
          .patch(`/api/classes/${cls.id}/members/${pj.user.id}`)
          .send({ action: 'make_wakosma' })
      ).status,
    ).toBe(404);

    // Kosma mengangkat wakosma.
    const mk = await cls.kosma.agent
      .patch(`/api/classes/${cls.id}/members/${wakosma.user.id}`)
      .send({ action: 'make_wakosma' });
    expect(mk.status).toBe(200);
    expect(mk.body.members.find((m: { id: string }) => m.id === wakosma.user.id).role).toBe('wakosma');

    // Wakosma bisa mengatur PJ dan mengubah checkpoint semester, tetapi TIDAK bisa menghapus kelas (403).
    expect(
      (
        await wakosma.agent
          .put(`/api/classes/${cls.id}/courses/${course.id}/pjs`)
          .send({ userIds: [pj.user.id] })
      ).status,
    ).toBe(200);
    expect(
      (
        await wakosma.agent
          .patch(`/api/classes/${cls.id}`)
          .send({ semesterEndDate: '2027-01-20', totalMeetings: 14, currentMeeting: 5 })
      ).status,
    ).toBe(200);
    expect((await wakosma.agent.delete(`/api/classes/${cls.id}`).send({ confirmName: 'IF-5A' })).status).toBe(
      403,
    );

    // Daftar anggota menampilkan badge PJ & peran wakosma.
    const mems = await member.agent.get(`/api/classes/${cls.id}/members`);
    expect(mems.status).toBe(200);
    const pjRow = mems.body.members.find((m: { id: string }) => m.id === pj.user.id);
    expect(pjRow.pjCourses).toEqual(['Basis Data']);

    // Kosma mencopot wakosma.
    const rm = await cls.kosma.agent
      .patch(`/api/classes/${cls.id}/members/${wakosma.user.id}`)
      .send({ action: 'remove_wakosma' });
    expect(rm.status).toBe(200);
    expect(rm.body.members.find((m: { id: string }) => m.id === wakosma.user.id).role).toBe('member');
  });

  it('REV-02 & REV-07: avatar profil, normalisasi WhatsApp (dan privasi AI), serta logo kelas', async () => {
    const cls = await createClassWith(app);
    const member = await joinAs(app, cls, 'Siti');

    // Update nomor WA (08... -> 628...) dan tolak format tidak valid.
    const okWa = await member.agent.patch('/api/me').send({ whatsapp: '0812-3456-7890' });
    expect(okWa.status).toBe(200);
    expect(okWa.body.user.whatsapp).toBe('6281234567890');
    expect((await member.agent.patch('/api/me').send({ whatsapp: '123' })).status).toBe(400);

    // Privasi AI: nomor WA ikut disamarkan oleh redactIdentity.
    expect(
      redactIdentity(
        { name: 'Siti', nim: '123456', email: 'siti@x.com', whatsapp: '6281234567890' },
        'Hubungi 6281234567890',
      ),
    ).toBe('Hubungi [telepon]');

    // Avatar profil: tolak bukan gambar (415), terima PNG (200), teman sekelas & pemilik bisa baca, orang luar -> 404.
    const outsider = await createUser(app);
    expect((await putBin(member, '/api/me/avatar', 'bukan.png', Buffer.from('halo'))).status).toBe(415);
    const upAv = await putBin(member, '/api/me/avatar', 'foto.png', PNG_1X1);
    expect(upAv.status).toBe(200);
    expect(upAv.body.user.avatarUrl).toMatch(/^\/api\/users\/.+\/avatar\?v=/);
    expect((await member.agent.get(`/api/users/${member.user.id}/avatar`)).status).toBe(200);
    const getAv = await cls.kosma.agent.get(`/api/users/${member.user.id}/avatar`);
    expect(getAv.status).toBe(200);
    expect(getAv.headers['content-type']).toBe('image/png');
    expect((await outsider.agent.get(`/api/users/${member.user.id}/avatar`)).status).toBe(404);
    expect((await member.agent.delete('/api/me/avatar')).status).toBe(204);
    expect((await cls.kosma.agent.get(`/api/users/${member.user.id}/avatar`)).status).toBe(404);

    // Logo kelas: anggota biasa ditolak (403), kosma berhasil unggah & anggota bisa membaca.
    expect((await putBin(member, `/api/classes/${cls.id}/logo`, 'logo.png', PNG_1X1)).status).toBe(403);
    const upLogo = await putBin(cls.kosma, `/api/classes/${cls.id}/logo`, 'logo.png', PNG_1X1);
    expect(upLogo.status).toBe(200);
    expect(upLogo.body.class.logoUrl).toMatch(/^\/api\/classes\/.+\/logo\?v=/);
    expect((await member.agent.get(`/api/classes/${cls.id}/logo`)).status).toBe(200);
    expect((await cls.kosma.agent.delete(`/api/classes/${cls.id}/logo`)).status).toBe(204);
  });

  it('REV-03, REV-04, REV-05: mode Online/GMeet, checkpoint semester, materi pertemuan, silabus PDF, bobot 100%, ujian', async () => {
    const cls = await createClassWith(app);
    const course = await createCourseIn(cls);
    const pj = await joinAs(app, cls, 'PJ Algo');
    const member = await joinAs(app, cls, 'Mahasiswa');
    await cls.kosma.agent
      .put(`/api/classes/${cls.id}/courses/${course.id}/pjs`)
      .send({ userIds: [pj.user.id] });

    const base = `/api/classes/${cls.id}/courses/${course.id}`;

    // Validasi createCourse dengan bobot tidak 100% ditolak (400).
    expect(
      (
        await cls.kosma.agent.post(`/api/classes/${cls.id}/courses`).send({
          name: 'Bobot Salah',
          weightUts: 50,
          weightUas: 20,
          weightIndividual: 10,
          weightGroup: 10,
        })
      ).status,
    ).toBe(400);

    // Validasi checkpoint > totalMeetings ditolak (400).
    expect(
      (await cls.kosma.agent.patch(`/api/classes/${cls.id}`).send({ totalMeetings: 14, currentMeeting: 15 }))
        .status,
    ).toBe(400);

    // Mode Online + Google Meet + Bobot 100% (validasi jika bukan 100% -> 400).
    expect(
      (
        await pj.agent.patch(`${base}/settings`).send({
          weightUts: 30,
          weightUas: 30,
          weightIndividual: 20,
          weightGroup: 10, // total 90% -> 400
        })
      ).status,
    ).toBe(400);
    expect((await member.agent.patch(`${base}/settings`).send({ mode: 'online' })).status).toBe(403);

    const cfg = await pj.agent.patch(`${base}/settings`).send({
      mode: 'online',
      meetUrl: 'https://meet.google.com/abc-defg-hij',
      maxAbsences: 4,
      weightUts: 30,
      weightUas: 35,
      weightIndividual: 20,
      weightGroup: 15,
    });
    expect(cfg.status).toBe(200);
    expect(cfg.body.course).toMatchObject({
      mode: 'online',
      meetUrl: 'https://meet.google.com/abc-defg-hij',
      maxAbsences: 4,
      weights: { uts: 30, uas: 35, individual: 20, group: 15 },
    });

    // Silabus PDF: tolak bukan PDF (415), terima PDF, anggota bisa unduh.
    expect((await putBin(pj, `${base}/syllabus`, 'silabus.pdf', PNG_1X1)).status).toBe(415);
    expect((await putBin(member, `${base}/syllabus`, 'silabus.pdf', FAKE_PDF)).status).toBe(403);
    expect((await putBin(pj, `${base}/syllabus`, 'silabus.pdf', FAKE_PDF)).status).toBe(200);
    const dlSyl = await member.agent.get(`${base}/syllabus`);
    expect(dlSyl.status).toBe(200);
    expect(dlSyl.headers['content-type']).toBe('application/pdf');

    // Materi per pertemuan (tautan & berkas).
    const mLink = await pj.agent
      .post(`${base}/materials`)
      .send({ meetingNumber: 1, title: 'Slide Pertemuan 1', url: 'https://example.com/p1' });
    expect(mLink.status).toBe(201);
    const mFile = await postBin(pj, `${base}/materials/file?meetingNumber=2`, 'modul-2.pdf', FAKE_PDF);
    expect(mFile.status).toBe(201);
    expect((await member.agent.get(`${base}/materials`)).body.materials).toHaveLength(2);
    expect((await member.agent.get(`${base}/materials/${mFile.body.material.id}`)).status).toBe(200);
    expect((await member.agent.delete(`${base}/materials/${mLink.body.material.id}`)).status).toBe(403);
    expect((await pj.agent.delete(`${base}/materials/${mLink.body.material.id}`)).status).toBe(204);

    // Evaluasi UTS/UAS/Quiz.
    expect((await member.agent.post(`${base}/exams`).send({ kind: 'uts', title: 'UTS' })).status).toBe(403);
    const ex = await pj.agent.post(`${base}/exams`).send({
      kind: 'uts',
      title: 'UTS Basis Data',
      location: 'Lab 2',
      notes: 'Open book, materi pertemuan 1-7',
    });
    expect(ex.status).toBe(201);
    expect((await member.agent.get(`${base}/exams`)).body.exams).toHaveLength(1);
    expect((await pj.agent.delete(`${base}/exams/${ex.body.exam.id}`)).status).toBe(204);
  });

  it('REV-06: rekap presensi, kuota absen, pengajuan izin/sakit + surat bukti, dan verifikasi PJ', async () => {
    const cls = await createClassWith(app);
    const course = await createCourseIn(cls);
    const pj = await joinAs(app, cls, 'PJ Jaringan');
    const student = await joinAs(app, cls, 'Budi');
    const other = await joinAs(app, cls, 'Andi');
    await cls.kosma.agent
      .put(`/api/classes/${cls.id}/courses/${course.id}/pjs`)
      .send({ userIds: [pj.user.id] });

    const base = `/api/classes/${cls.id}/courses/${course.id}/student-attendance`;

    // PJ mencatat hadir pertemuan 1.
    const rec = await pj.agent.put(base).send({ meetingNumber: 1, userId: student.user.id, status: 'hadir' });
    expect(rec.status).toBe(200);

    // Mahasiswa mengajukan sakit pertemuan 2 + unggah surat PDF.
    const leave = await student.agent
      .post(`${base}/leave`)
      .send({ meetingNumber: 2, status: 'sakit', reason: 'Demam, ada surat dokter' });
    expect(leave.status).toBe(201);
    const recId = leave.body.record.id as string;
    expect(leave.body.record.requestStatus).toBe('pending');

    expect((await putBin(student, `${base}/${recId}/proof`, 'surat-dokter.pdf', FAKE_PDF)).status).toBe(200);
    // Mahasiswa lain tidak bisa mengunduh surat milik Budi (404), tapi Budi & PJ bisa (200).
    expect((await other.agent.get(`${base}/${recId}/proof`)).status).toBe(404);
    expect((await student.agent.get(`${base}/${recId}/proof`)).status).toBe(200);
    expect((await pj.agent.get(`${base}/${recId}/proof`)).status).toBe(200);

    // Mahasiswa tidak boleh memverifikasi sendiri (403); PJ menyetujui (200).
    expect((await student.agent.patch(`${base}/${recId}/verify`).send({ decision: 'approved' })).status).toBe(
      403,
    );
    const ver = await pj.agent.patch(`${base}/${recId}/verify`).send({ decision: 'approved' });
    expect(ver.status).toBe(200);
    expect(ver.body.record.requestStatus).toBe('approved');
    // Setelah diverifikasi, mahasiswa tidak boleh menimpa surat bukti secara diam-diam (409).
    expect((await putBin(student, `${base}/${recId}/proof`, 'baru.pdf', FAKE_PDF)).status).toBe(409);

    // Cek rekap & sisa kuota absen (default maxAbsences = 3; 1 sakit -> sisa 2).
    const stuSum = await student.agent.get(`${base}?meetingNumber=2`);
    expect(stuSum.status).toBe(200);
    expect(stuSum.body.mine).toMatchObject({ hadir: 1, sakit: 1, absencesUsed: 1, absencesRemaining: 2 });
    expect(stuSum.body.roster).toBeUndefined(); // anggota biasa tidak melihat roster seluruh kelas

    const pjSum = await pj.agent.get(`${base}?meetingNumber=2`);
    expect(pjSum.status).toBe(200);
    expect(pjSum.body.roster.find((r: { userId: string }) => r.userId === student.user.id)).toMatchObject({
      hadir: 1,
      sakit: 1,
      absencesRemaining: 2,
    });
  });

  it('Kalender cerdas: prediksi pertemuan terakhir berhenti sesuai checkpoint, libur menggeser pertemuan, PJ set UAS', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-13T05:00:00Z')); // Minggu 13 Des 2026 WIB

    const cls = await createClassWith(app);
    await cls.kosma.agent.patch(`/api/classes/${cls.id}`).send({ totalMeetings: 16, currentMeeting: 15 });
    const course = await createCourseIn(cls, {
      name: 'Basis Data',
      meetings: [{ dayOfWeek: 1, startTime: '08:00', endTime: '09:40', room: 'Lab 1' }], // Senin
    });
    const pj = await joinAs(app, cls, 'PJ Basdat');
    const member = await joinAs(app, cls, 'Mahasiswa');
    await cls.kosma.agent
      .put(`/api/classes/${cls.id}/courses/${course.id}/pjs`)
      .send({ userIds: [pj.user.id] });

    // Sisa 1 pertemuan (P16): Senin 14 Des muncul sebagai P16/16; Senin 21 & 28 Des dan Jan 2027 TIDAK muncul.
    const dec1 = await member.agent.get('/api/calendar?month=2026-12');
    const decClass = dec1.body.events.filter((e: { courseId?: string }) => e.courseId === course.id);
    expect(decClass.filter((e: { date: string }) => e.date >= '2026-12-13')).toMatchObject([
      { date: '2026-12-14', title: 'Basis Data', meetingNumber: 16, totalMeetings: 16 },
    ]);
    const jan1 = await member.agent.get('/api/calendar?month=2027-01');
    expect(jan1.body.events.filter((e: { courseId?: string }) => e.courseId === course.id)).toEqual([]);

    // Anggota biasa tidak boleh mengubah kalender (403).
    const ovUrl = `/api/classes/${cls.id}/courses/${course.id}/calendar-overrides`;
    expect((await member.agent.put(ovUrl).send({ date: '2026-12-14', kind: 'holiday' })).status).toBe(403);

    // PJ menandai Senin 14 Des = Libur -> 14 Des tampil Libur, dan P16 bergeser ke Senin 21 Des!
    expect(
      (await pj.agent.put(ovUrl).send({ date: '2026-12-14', kind: 'holiday', note: 'Tanggal merah' })).status,
    ).toBe(200);
    const dec2 = await member.agent.get('/api/calendar?month=2026-12');
    const decClass2 = dec2.body.events.filter(
      (e: { courseId?: string; date: string }) => e.courseId === course.id && e.date >= '2026-12-13',
    );
    expect(decClass2).toMatchObject([
      { date: '2026-12-14', status: 'holiday', title: 'Basis Data · Libur' },
      { date: '2026-12-21', title: 'Basis Data', meetingNumber: 16, totalMeetings: 16 },
    ]);

    // PJ menandai Senin 21 Des = UAS (Pertemuan 16) -> tampil sebagai evaluasi UAS di kalender.
    expect(
      (
        await pj.agent
          .put(ovUrl)
          .send({ date: '2026-12-21', kind: 'uas', meetingNumber: 16, note: 'Ruang 301' })
      ).status,
    ).toBe(200);
    const dec3 = await member.agent.get('/api/calendar?month=2026-12');
    const uasEv = dec3.body.events.find(
      (e: { courseId?: string; date: string }) => e.courseId === course.id && e.date === '2026-12-21',
    );
    expect(uasEv).toMatchObject({
      type: 'exam',
      title: 'UAS · Basis Data',
      meetingNumber: 16,
      room: 'Ruang 301',
    });
    // Nomor pertemuan hanya dari meetingNumber (klien menulis "P16/16"), tidak diulang di `course`.
    expect(uasEv.course).toBeUndefined();
  });
});
