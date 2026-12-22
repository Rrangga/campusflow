import type { Express } from 'express';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createClassWith,
  createCourseIn,
  createTestApp,
  joinAs,
  resetDb,
  type LoggedInUser,
} from './helpers.js';

const FAKE_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'latin1');

async function setup(app: Express) {
  const cls = await createClassWith(app);
  const course = await createCourseIn(cls);
  const pj = await joinAs(app, cls, 'PJ Jaringan');
  const student = await joinAs(app, cls, 'Budi');
  const base = `/api/classes/${cls.id}/courses/${course.id}`;
  await cls.kosma.agent.put(`${base}/pjs`).send({ userIds: [pj.user.id] });
  return { cls, pj, student, base, att: `${base}/student-attendance` };
}
const titles = async (u: LoggedInUser): Promise<string[]> =>
  (await u.agent.get('/api/notifications')).body.items.map((n: { title: string }) => n.title);

describe('presensi, izin, dan pemberitahuan kelas', () => {
  let app: Express;
  beforeAll(() => {
    app = createTestApp();
  });
  beforeEach(resetDb);

  it('izin baru dihitung setelah disetujui; yang ditolak menjadi alpha dan memakai kuota', async () => {
    const { pj, student, att } = await setup(app);
    const req = await student.agent
      .post(`${att}/leave`)
      .send({ meetingNumber: 2, status: 'izin', reason: 'Acara' });
    expect(req.status).toBe(201);
    expect((await student.agent.get(att)).body.mine).toMatchObject({ izin: 0, pending: 1 });

    const verify = `${att}/${req.body.record.id}/verify`;
    expect((await pj.agent.patch(verify).send({ decision: 'rejected' })).status).toBe(200);
    expect((await student.agent.get(att)).body.mine).toMatchObject({
      izin: 0,
      alpha: 1,
      pending: 0,
      absencesUsed: 1,
      absencesRemaining: 2,
    });
    // Keputusan kedua dari halaman yang basi tidak membalik keputusan pertama.
    expect((await pj.agent.patch(verify).send({ decision: 'approved' })).status).toBe(409);
    // Ajukan ulang setelah ditolak tetap boleh.
    expect(
      (await student.agent.post(`${att}/leave`).send({ meetingNumber: 2, status: 'sakit', reason: 'Surat' }))
        .status,
    ).toBe(201);
  });

  it('pengajuan yang disetujui beserta suratnya dan presensi hadir tidak bisa ditimpa mahasiswa', async () => {
    const { pj, student, att } = await setup(app);
    const leave = { meetingNumber: 3, status: 'sakit', reason: 'Demam' };
    const { record } = (await student.agent.post(`${att}/leave`).send(leave)).body;
    await student.agent
      .put(`${att}/${record.id}/proof`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'surat.pdf')
      .send(FAKE_PDF);
    await pj.agent.patch(`${att}/${record.id}/verify`).send({ decision: 'approved' });
    expect((await student.agent.post(`${att}/leave`).send({ ...leave, reason: 'Lain' })).status).toBe(409);
    expect((await pj.agent.get(`${att}/${record.id}/proof`)).status).toBe(200);

    await pj.agent.put(att).send({ meetingNumber: 4, userId: student.user.id, status: 'hadir' });
    expect((await student.agent.post(`${att}/leave`).send({ ...leave, meetingNumber: 4 })).status).toBe(409);
  });

  it('NIM di roster hanya untuk kosma dan wakosma', async () => {
    const { cls, pj, student, att } = await setup(app);
    expect((await pj.agent.get(att)).text).not.toContain(student.input.nim);
    expect((await cls.kosma.agent.get(att)).text).toContain(student.input.nim);
  });

  it('ujian, libur, dan pengajuan izin memberi tahu orang yang tepat', async () => {
    const { cls, pj, student, base, att } = await setup(app);
    const exam = { kind: 'uts', title: 'UTS Teori', examAt: '2099-01-05T01:00:00.000Z', location: 'R301' };
    const { id } = (await pj.agent.post(`${base}/exams`).send(exam)).body.exam;
    expect((await titles(student)).filter((t) => t.includes('UTS Teori'))).toHaveLength(1);
    expect((await titles(pj)).filter((t) => t.includes('UTS Teori'))).toHaveLength(0);
    await pj.agent.patch(`${base}/exams/${id}`).send({ notes: 'Open book' }); // catatan saja: tidak berisik
    expect((await titles(student)).filter((t) => t.includes('UTS Teori'))).toHaveLength(1);
    await pj.agent.patch(`${base}/exams/${id}`).send({ location: 'R302' });
    expect((await titles(student)).filter((t) => t.startsWith('Perubahan UTS'))).toHaveLength(1);

    await pj.agent
      .put(`${base}/calendar-overrides`)
      .send({ date: '2099-01-12', kind: 'holiday', note: 'Dinas' });
    expect((await titles(student)).some((t) => t.startsWith('Libur'))).toBe(true);

    const req = await student.agent
      .post(`${att}/leave`)
      .send({ meetingNumber: 5, status: 'izin', reason: 'x' });
    for (const u of [pj, cls.kosma])
      expect((await titles(u)).some((t) => t.includes('mengajukan izin'))).toBe(true);
    await pj.agent.patch(`${att}/${req.body.record.id}/verify`).send({ decision: 'approved' });
    expect((await titles(student)).some((t) => t.endsWith('disetujui'))).toBe(true);
  });

  it('total berkas per kelas dibatasi CLASS_STORAGE_MAX_MB', async () => {
    const small = createTestApp({ CLASS_STORAGE_MAX_MB: '10' });
    const { pj, base } = await setup(small);
    const upload = () =>
      pj.agent
        .post(`${base}/materials/file?meetingNumber=1`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', 'materi.pdf')
        .send(Buffer.concat([FAKE_PDF, Buffer.alloc(4 * 1024 * 1024, 32)]));
    expect((await upload()).status).toBe(201);
    expect((await upload()).status).toBe(201);
    const res = await upload();
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CLASS_STORAGE');
  });
});
