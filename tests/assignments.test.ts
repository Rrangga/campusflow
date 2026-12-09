import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '../src/db/client.js';
import { notifications, tasks, users } from '../src/db/schema.js';
import { syncAssignmentsForUser } from '../src/modules/assignments/service.js';
import { createTestApp, createUser, resetDb, type Agent, type LoggedInUser } from './helpers.js';

const sendNotification = vi.hoisted(() => vi.fn());
vi.mock('web-push', () => ({ sendNotification }));

const ADMIN_EMAIL = 'admin-penugasan@campusflow.test';
const app = createTestApp({ ADMIN_EMAILS: ADMIN_EMAIL });
const HOUR = 3_600_000;
const inHours = (h: number) => new Date(Date.now() + h * HOUR).toISOString();

let admin: LoggedInUser;

async function assign(agent: Agent, target: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const res = await agent.post('/api/admin/assignments').send({
    title: 'Laporan Praktikum 3',
    course: 'Basis Data',
    description: 'Kumpulkan PDF',
    dueAt: inHours(48),
    priority: 'high',
    target,
    ...extra,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { assignment: { id: string }; recipients: number };
}

const tasksOf = (userId: string) => getDb().select().from(tasks).where(eq(tasks.userId, userId));
const notesOf = (userId: string) =>
  getDb().select().from(notifications).where(eq(notifications.userId, userId));

beforeEach(async () => {
  await resetDb();
  sendNotification.mockReset();
  sendNotification.mockResolvedValue({ statusCode: 201 });
  admin = await createUser(app, { email: ADMIN_EMAIL, name: 'Bu Rina', classGroup: 'IF-5A' });
});

describe('ADM-03 target penugasan', () => {
  it('kelas IF-5A: hanya mahasiswa aktif IF-5A (admin & akun nonaktif tidak termasuk) + notifikasi', async () => {
    const a1 = await createUser(app, { classGroup: 'IF-5A' });
    const a2 = await createUser(app, { classGroup: 'if-5a' });
    const b = await createUser(app, { classGroup: 'IF-5B' });
    const off = await createUser(app, { classGroup: 'IF-5A' });
    await getDb().update(users).set({ isActive: false }).where(eq(users.id, off.user.id));

    const preview = await admin.agent
      .post('/api/admin/assignments/preview')
      .send({ target: { type: 'class_group', value: 'if-5a' } });
    expect(preview.body).toEqual({ recipients: 2 });

    const { recipients } = await assign(admin.agent, { type: 'class_group', value: 'if-5a' });
    expect(recipients).toBe(2);
    for (const u of [a1, a2]) {
      const [t] = await tasksOf(u.user.id);
      expect(t).toMatchObject({
        title: 'Laporan Praktikum 3',
        course: 'Basis Data',
        priority: 'high',
        status: 'todo',
      });
      const notes = await notesOf(u.user.id);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({
        kind: 'assignment_new',
        title: 'Tugas baru dari Admin: Laporan Praktikum 3',
        dedupeKey: `assignment_new:${t!.id}`,
        url: `/#tasks?focus=${t!.id}`,
      });
    }
    for (const u of [b, off, admin]) expect(await tasksOf(u.user.id)).toHaveLength(0);
  });

  it('semua / program studi (tanpa beda huruf besar) / mahasiswa terpilih', async () => {
    const ti = await createUser(app, { studyProgram: 'Teknik Informatika' });
    const si = await createUser(app, { studyProgram: 'Sistem Informasi' });
    const none = await createUser(app);

    expect((await assign(admin.agent, { type: 'all' })).recipients).toBe(3);
    expect(
      (await assign(admin.agent, { type: 'study_program', value: ' teknik informatika ' })).recipients,
    ).toBe(1);
    const picked = await assign(admin.agent, {
      type: 'users',
      userIds: [si.user.id, none.user.id, admin.user.id],
    });
    expect(picked.recipients).toBe(2);
    expect((await tasksOf(ti.user.id)).length).toBe(2);
    expect((await tasksOf(si.user.id)).length).toBe(2);
    expect((await tasksOf(none.user.id)).length).toBe(2);
    expect(await tasksOf(admin.user.id)).toHaveLength(0);
    const preview = await admin.agent
      .post('/api/admin/assignments/preview')
      .send({ target: { type: 'users', userIds: [si.user.id, admin.user.id] } });
    expect(preview.body.recipients).toBe(1);
  });

  it('push dikirim ke perangkat penerima (setelah commit)', async () => {
    const s = await createUser(app, { classGroup: 'IF-5A' });
    await s.agent.post('/api/push/subscriptions').send({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      keys: {
        p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u',
        auth: 'tBHItJI5svbpez7KI4CCXg',
      },
    });
    await assign(admin.agent, { type: 'class_group', value: 'IF-5A' });
    await vi.waitFor(() => expect(sendNotification).toHaveBeenCalledTimes(1));
    const payload = JSON.parse(sendNotification.mock.calls[0]![1] as string);
    expect(payload.title).toBe('Tugas baru dari Admin: Laporan Praktikum 3');
  });

  it('validasi: deadline lewat, target asing, daftar mahasiswa kosong → 400', async () => {
    const past = await admin.agent
      .post('/api/admin/assignments')
      .send({ title: 'X', course: 'Y', dueAt: inHours(-1), target: { type: 'all' } });
    expect(past.status).toBe(400);
    expect(past.body.error.fields.dueAt).toBe('Deadline harus di masa depan');
    const bad = await admin.agent
      .post('/api/admin/assignments')
      .send({ title: 'X', course: 'Y', dueAt: inHours(5), target: { type: 'fakultas' } });
    expect(bad.status).toBe(400);
    const empty = await admin.agent
      .post('/api/admin/assignments')
      .send({ title: 'X', course: 'Y', dueAt: inHours(5), target: { type: 'users', userIds: [] } });
    expect(empty.body.error.fields['target.userIds']).toBe('Pilih minimal satu mahasiswa');
    const noClass = await admin.agent
      .post('/api/admin/assignments')
      .send({ title: 'X', course: 'Y', dueAt: inHours(5), target: { type: 'class_group', value: '' } });
    expect(noClass.status).toBe(400);
  });
});

describe('ADM-03 mahasiswa baru & pindah kelas', () => {
  it('mendaftar setelah penugasan dibuat → ikut menerima; deadline lewat → tidak; tanpa notifikasi ganda', async () => {
    await assign(admin.agent, { type: 'class_group', value: 'IF-5A' });
    const late = await createUser(app, { classGroup: 'IF-5A' });
    expect(await tasksOf(late.user.id)).toHaveLength(1);
    expect(await notesOf(late.user.id)).toHaveLength(1);
    // sync ulang tidak menggandakan
    expect((await syncAssignmentsForUser(late.user.id)).added).toBe(0);
    expect(await notesOf(late.user.id)).toHaveLength(1);
    // setelah deadline lewat, pendaftar baru tidak menerima
    const future = new Date(Date.now() + 49 * HOUR);
    const other = await createUser(app, { classGroup: 'IF-5B' });
    await getDb().update(users).set({ classGroup: 'IF-5A' }).where(eq(users.id, other.user.id));
    expect((await syncAssignmentsForUser(other.user.id, future)).added).toBe(0);
  });

  it('ubah kelas/prodi di profil → menerima penugasan yang cocok; tugas lama tetap', async () => {
    await assign(admin.agent, { type: 'class_group', value: 'IF-5A' }, { title: 'Tugas 5A' });
    await assign(admin.agent, { type: 'study_program', value: 'Sistem Informasi' }, { title: 'Tugas SI' });
    const s = await createUser(app, { classGroup: 'IF-5B' });
    expect(await tasksOf(s.user.id)).toHaveLength(0);
    await s.agent.patch('/api/me').send({ classGroup: 'IF-5A' });
    expect((await tasksOf(s.user.id)).map((t) => t.title)).toEqual(['Tugas 5A']);
    await s.agent.patch('/api/me').send({ classGroup: 'IF-5C', studyProgram: 'sistem informasi' });
    expect((await tasksOf(s.user.id)).map((t) => t.title).sort()).toEqual(['Tugas 5A', 'Tugas SI']);
    // tidak ada perubahan kelas/prodi → tidak memicu sync (tetap 2)
    await s.agent.patch('/api/me').send({ name: 'Nama Baru' });
    expect(await tasksOf(s.user.id)).toHaveLength(2);
  });

  it('admin diturunkan jadi student → ikut menerima penugasan yang cocok', async () => {
    const admin2 = await createUser(app, { classGroup: 'IF-5A' });
    await getDb().update(users).set({ role: 'admin' }).where(eq(users.id, admin2.user.id));
    await assign(admin.agent, { type: 'class_group', value: 'IF-5A' });
    expect(await tasksOf(admin2.user.id)).toHaveLength(0);
    await admin.agent.patch(`/api/admin/users/${admin2.user.id}`).send({ role: 'student' });
    expect(await tasksOf(admin2.user.id)).toHaveLength(1);
  });
});

describe('ADM-03 kelola penugasan', () => {
  it('daftar + rekap progres; detail penerima; edit menyalin konten tanpa mengubah status', async () => {
    const s1 = await createUser(app, { classGroup: 'IF-5A', name: 'Andi' });
    const s2 = await createUser(app, { classGroup: 'IF-5A', name: 'Budi' });
    const { assignment } = await assign(admin.agent, { type: 'class_group', value: 'IF-5A' });
    const [t1] = await tasksOf(s1.user.id);
    await s1.agent.post(`/api/tasks/${t1!.id}/cycle-status`);
    await s1.agent.post(`/api/tasks/${t1!.id}/cycle-status`);

    const list = await admin.agent.get('/api/admin/assignments');
    expect(list.body.items[0]).toMatchObject({
      id: assignment.id,
      createdByName: 'Bu Rina',
      target: { type: 'class_group', value: 'IF-5A' },
      progress: { total: 2, todo: 1, doing: 0, done: 1, percentDone: 50 },
    });
    const detail = await admin.agent.get(`/api/admin/assignments/${assignment.id}`);
    expect(detail.body.recipients.map((r: { name: string; status: string }) => [r.name, r.status])).toEqual([
      ['Andi', 'done'],
      ['Budi', 'todo'],
    ]);
    expect(detail.body.recipients[0].completedAt).toBeTruthy();

    const newDue = inHours(72);
    const edit = await admin.agent
      .patch(`/api/admin/assignments/${assignment.id}`)
      .send({ title: 'Laporan Praktikum 3 (revisi)', dueAt: newDue, priority: 'low' });
    expect(edit.status).toBe(200);
    expect(edit.body.assignment.title).toBe('Laporan Praktikum 3 (revisi)');
    const [after1] = await tasksOf(s1.user.id);
    const [after2] = await tasksOf(s2.user.id);
    expect(after1).toMatchObject({ title: 'Laporan Praktikum 3 (revisi)', priority: 'low', status: 'done' });
    expect(after1!.dueAt.toISOString()).toBe(new Date(newDue).toISOString());
    expect(after2).toMatchObject({ title: 'Laporan Praktikum 3 (revisi)', status: 'todo' });
    expect(
      (await admin.agent.patch(`/api/admin/assignments/${assignment.id}`).send({ target: { type: 'all' } }))
        .status,
    ).toBe(400);
  });

  it('hapus → tugas turunan & notifikasinya ikut terhapus; 404 setelahnya', async () => {
    const s = await createUser(app, { classGroup: 'IF-5A' });
    const own = await s.agent.post('/api/tasks').send({ title: 'Pribadi', course: 'X', dueAt: inHours(10) });
    const { assignment } = await assign(admin.agent, { type: 'class_group', value: 'IF-5A' });
    expect(await tasksOf(s.user.id)).toHaveLength(2);
    expect((await admin.agent.delete(`/api/admin/assignments/${assignment.id}`)).status).toBe(204);
    expect((await tasksOf(s.user.id)).map((t) => t.id)).toEqual([own.body.task.id]);
    expect(await notesOf(s.user.id)).toHaveLength(0);
    expect((await admin.agent.get(`/api/admin/assignments/${assignment.id}`)).status).toBe(404);
    expect((await admin.agent.delete(`/api/admin/assignments/${assignment.id}`)).status).toBe(404);
  });

  it('ekspor CSV rekap: BOM, header, status Indonesia, anti CSV-injection', async () => {
    await createUser(app, { classGroup: 'IF-5A', name: '=HYPERLINK("x")' });
    const { assignment } = await assign(
      admin.agent,
      { type: 'class_group', value: 'IF-5A' },
      { title: 'Kuis #1: Basis Data' },
    );
    const res = await admin.agent.get(`/api/admin/assignments/${assignment.id}/export.csv`).buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="penugasan-kuis-1-basis-data-\d{8}\.csv"/,
    );
    const text = res.text;
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).split('\r\n');
    expect(lines[0]).toBe('"name","nim","email","class_group","study_program","status","completed_at"');
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(lines[1]).toContain('"Belum dikerjakan"');
  });

  it('privasi: admin tidak punya endpoint untuk tugas pribadi mahasiswa', async () => {
    const s = await createUser(app);
    const own = await s.agent.post('/api/tasks').send({ title: 'Rahasia', course: 'X', dueAt: inHours(10) });
    expect((await admin.agent.get(`/api/tasks/${own.body.task.id}`)).status).toBe(404);
    expect((await admin.agent.get('/api/tasks')).body.tasks).toHaveLength(0);
  });
});

describe('ADM-04 tugas dari admin read-only', () => {
  it('PATCH konten & DELETE → 403 ASSIGNED_TASK_READONLY; PATCH status & cycle → 200; label pembuat', async () => {
    const s = await createUser(app, { classGroup: 'IF-5A' });
    await assign(admin.agent, { type: 'class_group', value: 'IF-5A' });
    const list = await s.agent.get('/api/tasks');
    const task = list.body.tasks[0];
    expect(task.assignment).toEqual({ id: expect.any(String), createdByName: 'Bu Rina' });

    for (const body of [{ title: 'Ganti' }, { dueAt: inHours(100) }, { status: 'done', priority: 'low' }]) {
      const res = await s.agent.patch(`/api/tasks/${task.id}`).send(body);
      expect(res.status, JSON.stringify(body)).toBe(403);
      expect(res.body.error).toEqual({
        code: 'ASSIGNED_TASK_READONLY',
        message: 'Tugas dari admin tidak bisa diubah atau dihapus',
      });
    }
    const del = await s.agent.delete(`/api/tasks/${task.id}`);
    expect(del.status).toBe(403);
    expect(del.body.error.code).toBe('ASSIGNED_TASK_READONLY');

    const st = await s.agent.patch(`/api/tasks/${task.id}`).send({ status: 'doing' });
    expect(st.status).toBe(200);
    expect(st.body.task).toMatchObject({ status: 'doing', assignment: { createdByName: 'Bu Rina' } });
    const cyc = await s.agent.post(`/api/tasks/${task.id}/cycle-status`);
    expect(cyc.body.task.status).toBe('done');
    expect(cyc.body.task.completedAt).toBeTruthy();

    // tugas pribadi tetap bisa diedit & dihapus; assignment = null
    const own = await s.agent.post('/api/tasks').send({ title: 'Pribadi', course: 'X', dueAt: inHours(10) });
    expect(own.body.task.assignment).toBeNull();
    expect((await s.agent.patch(`/api/tasks/${own.body.task.id}`).send({ title: 'Y' })).status).toBe(200);
    expect((await s.agent.delete(`/api/tasks/${own.body.task.id}`)).status).toBe(204);

    // ringkasan Beranda juga membawa info penugasan
    const sum = await s.agent.get('/api/tasks/summary');
    expect(sum.body.total).toBe(1);
  });

  it('nama pembuat null bila akun admin pembuat sudah dihapus; tugas tetap ada', async () => {
    const s = await createUser(app, { classGroup: 'IF-5A' });
    const tmpAdmin = await createUser(app);
    await getDb().update(users).set({ role: 'admin' }).where(eq(users.id, tmpAdmin.user.id));
    await assign(tmpAdmin.agent, { type: 'class_group', value: 'IF-5A' });
    await getDb().delete(users).where(eq(users.id, tmpAdmin.user.id));
    const list = await s.agent.get('/api/tasks');
    expect(list.body.tasks[0].assignment).toEqual({ id: expect.any(String), createdByName: null });
  });
});
