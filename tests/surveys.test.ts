import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '../src/db/client.js';
import { surveyPrompts, surveys } from '../src/db/schema.js';
import { DEFAULT_CONSENT_TEXT } from '../src/modules/surveys/schemas.js';
import { createTestApp, createUser, resetDb, type Agent, type LoggedInUser } from './helpers.js';

const ADMIN_EMAIL = 'admin-formulir@campusflow.test';
const app = createTestApp({ ADMIN_EMAILS: ADMIN_EMAIL });
const HOUR = 3_600_000;

const QUESTIONS = [
  {
    id: 'catat',
    type: 'single',
    label: 'Di mana kamu mencatat tugas?',
    required: true,
    options: ['Buku', 'Aplikasi HP', 'Tidak dicatat'],
  },
  {
    id: 'telat',
    type: 'scale',
    label: 'Seberapa sering terlambat?',
    required: true,
    minLabel: 'Tidak pernah',
    maxLabel: 'Sangat sering',
  },
  {
    id: 'kendala',
    type: 'multiple',
    label: 'Kendala?',
    required: true,
    options: ['Menunda', 'Lupa tenggat', 'Lainnya'],
  },
  { id: 'nama_app', type: 'short_text', label: 'Aplikasi favorit?', required: false },
  { id: 'saran', type: 'long_text', label: 'Saran?', required: false },
];
const VALID = { catat: 'Buku', telat: 4, kendala: ['Lupa tenggat', 'Menunda'], saran: 'Tambah mode gelap' };

let admin: LoggedInUser;
let student: LoggedInUser;

async function makeSurvey(agent: Agent, extra: Record<string, unknown> = {}) {
  const res = await agent
    .post('/api/admin/surveys')
    .send({ title: 'Survei Waktu Belajar', questions: QUESTIONS, ...extra });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.survey as {
    id: string;
    isActive: boolean;
    questions: { id: string }[];
    consentText: string;
    delaySeconds: number;
  };
}
async function activeSurvey(agent: Agent = admin.agent, extra: Record<string, unknown> = {}) {
  const s = await makeSurvey(agent, extra);
  const res = await agent.post(`/api/admin/surveys/${s.id}/activate`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return s;
}
const answer = (
  agent: Agent,
  id: string,
  answers: Record<string, unknown> = VALID,
  extra: Record<string, unknown> = {},
) =>
  agent.post(`/api/survey/${id}/responses`).send({ consent: true, answers, durationSeconds: 75, ...extra });

beforeEach(async () => {
  await resetDb();
  admin = await createUser(app, { email: ADMIN_EMAIL, name: 'Bu Rina' });
  student = await createUser(app, { name: 'Andi Pratama', classGroup: 'IF-5A', studyProgram: 'Informatika' });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('ADM-08 admin: CRUD formulir', () => {
  it('buat: nonaktif, teks persetujuan & jeda default, ID pertanyaan dipertahankan/dibuat', async () => {
    const s = await makeSurvey(admin.agent, {
      questions: [...QUESTIONS, { type: 'short_text', label: 'Tanpa ID' }],
    });
    expect(s.isActive).toBe(false);
    expect(s.consentText).toBe(DEFAULT_CONSENT_TEXT);
    expect(s.delaySeconds).toBe(60);
    expect(s.questions.slice(0, 5).map((q) => q.id)).toEqual(QUESTIONS.map((q) => q.id));
    expect(s.questions[5]!.id).toMatch(/^q_[0-9a-f]{8}$/);
  });

  it('validasi pertanyaan: opsi < 2, tipe tak dikenal, ID kembar, > 40 pertanyaan, jeda di luar rentang', async () => {
    const bad = async (body: Record<string, unknown>) => {
      const res = await admin.agent.post('/api/admin/surveys').send({ title: 'X', ...body });
      expect(res.status).toBe(400);
      return res.body.error.fields as Record<string, string>;
    };
    expect(await bad({ questions: [{ type: 'single', label: 'A', options: ['satu'] }] })).toHaveProperty(
      'questions.0.options',
      'Pilihan harus 2–10 opsi',
    );
    expect(await bad({ questions: [{ type: 'dropdown', label: 'A' }] })).toHaveProperty('questions.0.type');
    expect(
      await bad({
        questions: [
          { id: 'a', type: 'short_text', label: 'A' },
          { id: 'a', type: 'short_text', label: 'B' },
        ],
      }),
    ).toHaveProperty('questions.1.id', 'ID pertanyaan kembar');
    const many = Array.from({ length: 41 }, (_, i) => ({ type: 'short_text', label: `Q${i}` }));
    expect(await bad({ questions: many })).toHaveProperty('questions', 'Maksimal 40 pertanyaan');
    expect(await bad({ delaySeconds: 5 })).toHaveProperty('delaySeconds', 'Jeda minimal 10 detik');
    expect(await bad({ title: '' })).toHaveProperty('title');
  });

  it('mahasiswa → 403 di semua endpoint admin formulir', async () => {
    const s = await makeSurvey(admin.agent);
    for (const [m, p] of [
      ['get', '/api/admin/surveys'],
      ['post', '/api/admin/surveys'],
      ['get', `/api/admin/surveys/${s.id}`],
      ['patch', `/api/admin/surveys/${s.id}`],
      ['delete', `/api/admin/surveys/${s.id}`],
      ['post', `/api/admin/surveys/${s.id}/activate`],
      ['get', `/api/admin/surveys/${s.id}/summary`],
      ['get', `/api/admin/surveys/${s.id}/responses`],
      ['get', `/api/admin/surveys/${s.id}/export.csv`],
    ] as const) {
      const res = await student.agent[m](p).send({});
      expect(res.status, `${m} ${p}`).toBe(403);
    }
  });

  it('aktifkan B menonaktifkan A; formulir tanpa pertanyaan tidak bisa diaktifkan', async () => {
    const a = await activeSurvey();
    const b = await makeSurvey(admin.agent, { title: 'Survei B' });
    const res = await admin.agent.post(`/api/admin/surveys/${b.id}/activate`);
    expect(res.body.survey.isActive).toBe(true);
    const rows = await getDb().select({ id: surveys.id, active: surveys.isActive }).from(surveys);
    expect(rows.find((r) => r.id === a.id)!.active).toBe(false);
    expect(rows.filter((r) => r.active).map((r) => r.id)).toEqual([b.id]);

    const empty = await makeSurvey(admin.agent, { questions: [] });
    const r2 = await admin.agent.post(`/api/admin/surveys/${empty.id}/activate`);
    expect(r2.status).toBe(400);
    expect(r2.body.error.fields.questions).toMatch(/minimal satu pertanyaan/);

    const off = await admin.agent.post(`/api/admin/surveys/${b.id}/deactivate`);
    expect(off.body.survey.isActive).toBe(false);
    expect((await student.agent.get('/api/survey/active')).body).toEqual({ survey: null, prompt: null });
  });

  it('pertanyaan terkunci setelah ada jawaban (409 SURVEY_LOCKED); judul tetap bisa diubah; duplikat', async () => {
    const s = await activeSurvey();
    const before = await admin.agent
      .patch(`/api/admin/surveys/${s.id}`)
      .send({ questions: QUESTIONS.slice(0, 3) });
    expect(before.status).toBe(200);
    expect(before.body.survey.questions).toHaveLength(3);
    expect(before.body.survey.locked).toBe(false);
    expect(
      (await answer(student.agent, s.id, { catat: 'Buku', telat: 2, kendala: ['Menunda'] })).status,
    ).toBe(201);

    const locked = await admin.agent.patch(`/api/admin/surveys/${s.id}`).send({ questions: QUESTIONS });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('SURVEY_LOCKED');
    // Mengirim pertanyaan yang sama persis (mis. dari editor) tetap boleh.
    const same = await admin.agent
      .patch(`/api/admin/surveys/${s.id}`)
      .send({ title: 'Judul baru', questions: before.body.survey.questions });
    expect(same.status).toBe(200);
    expect(same.body.survey).toMatchObject({ title: 'Judul baru', locked: true });

    const dup = await admin.agent.post(`/api/admin/surveys/${s.id}/duplicate`);
    expect(dup.status).toBe(201);
    expect(dup.body.survey).toMatchObject({ title: 'Judul baru (salinan)', isActive: false, locked: false });
    expect(dup.body.survey.questions).toEqual(before.body.survey.questions);
    const edit = await admin.agent
      .patch(`/api/admin/surveys/${dup.body.survey.id}`)
      .send({ questions: QUESTIONS });
    expect(edit.status).toBe(200);
  });

  it('hapus formulir berisi jawaban butuh ?confirm=true', async () => {
    const s = await activeSurvey();
    await answer(student.agent, s.id);
    const res = await admin.agent.delete(`/api/admin/surveys/${s.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFIRM_REQUIRED');
    expect((await admin.agent.delete(`/api/admin/surveys/${s.id}?confirm=true`)).status).toBe(204);
    expect((await admin.agent.get(`/api/admin/surveys/${s.id}`)).status).toBe(404);
    const empty = await makeSurvey(admin.agent);
    expect((await admin.agent.delete(`/api/admin/surveys/${empty.id}`)).status).toBe(204);
  });
});

describe('ADM-08 mahasiswa: popup & jawaban', () => {
  it('survey/active: data publik + eligible; admin tidak eligible', async () => {
    const s = await activeSurvey(admin.agent, { delaySeconds: 45 });
    const res = await student.agent.get('/api/survey/active');
    expect(res.status).toBe(200);
    expect(res.body.survey).toMatchObject({
      id: s.id,
      title: 'Survei Waktu Belajar',
      consentText: DEFAULT_CONSENT_TEXT,
    });
    expect(res.body.survey).not.toHaveProperty('createdBy');
    expect(res.body.prompt).toEqual({
      eligible: true,
      canRespond: true,
      delaySeconds: 45,
      status: null,
      snoozeUntil: null,
    });

    const adm = await admin.agent.get('/api/survey/active');
    expect(adm.body.prompt).toMatchObject({ eligible: false, canRespond: false });
    expect((await admin.agent.post(`/api/survey/${s.id}/prompt`).send({ action: 'shown' })).status).toBe(403);
    expect((await answer(admin.agent, s.id)).status).toBe(403);
  });

  it('nanti saja → tidak eligible sampai 24 jam (waktu di-mock)', async () => {
    const s = await activeSurvey();
    vi.useFakeTimers({ toFake: ['Date'] });
    const t0 = new Date('2026-12-10T03:00:00Z');
    vi.setSystemTime(t0);
    expect(
      (await student.agent.post(`/api/survey/${s.id}/prompt`).send({ action: 'shown' })).body.prompt.status,
    ).toBe('shown');
    const snooze = await student.agent.post(`/api/survey/${s.id}/prompt`).send({ action: 'snooze' });
    expect(snooze.body.prompt).toMatchObject({
      eligible: false,
      status: 'snoozed',
      snoozeUntil: '2026-12-11T03:00:00.000Z',
    });

    vi.setSystemTime(new Date(t0.getTime() + 23 * HOUR));
    const mid = await student.agent.get('/api/survey/active');
    expect(mid.body.prompt).toMatchObject({ eligible: false, canRespond: true, status: 'snoozed' });

    vi.setSystemTime(new Date(t0.getTime() + 24 * HOUR + 1000));
    const after = await student.agent.get('/api/survey/active');
    expect(after.body.prompt).toMatchObject({ eligible: true, status: 'snoozed', snoozeUntil: null });

    const [p] = await getDb().select().from(surveyPrompts).where(eq(surveyPrompts.userId, student.user.id));
    expect(p!.shownCount).toBe(1);
  });

  it('jangan tampilkan lagi → tidak eligible, tetap bisa mengisi dari Profil', async () => {
    const s = await activeSurvey();
    const res = await student.agent.post(`/api/survey/${s.id}/prompt`).send({ action: 'dismiss' });
    expect(res.body.prompt).toMatchObject({ eligible: false, canRespond: true, status: 'dismissed' });
    // Membuka dari Profil mencatat "shown" tapi tidak membatalkan "dismissed".
    const shown = await student.agent.post(`/api/survey/${s.id}/prompt`).send({ action: 'shown' });
    expect(shown.body.prompt).toMatchObject({ eligible: false, status: 'dismissed' });
    expect((await answer(student.agent, s.id)).status).toBe(201);
    const after = await student.agent.get('/api/survey/active');
    expect(after.body.prompt).toMatchObject({ eligible: false, canRespond: false, status: 'completed' });
    const bad = await student.agent.post(`/api/survey/${s.id}/prompt`).send({ action: 'meledak' });
    expect(bad.status).toBe(400);
  });

  it('validasi jawaban: persetujuan wajib, wajib kosong → 400, opsi tak dikenal → 400, skala di luar rentang, teks terlalu panjang', async () => {
    const s = await activeSurvey();
    const noConsent = await answer(student.agent, s.id, VALID, { consent: false });
    expect(noConsent.status).toBe(400);
    expect(noConsent.body.error.fields.consent).toBe('Centang persetujuan terlebih dahulu');

    const empty = await answer(student.agent, s.id, { catat: '', telat: 3, kendala: [] });
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields).toEqual({
      'answers.catat': 'Wajib diisi',
      'answers.kendala': 'Wajib diisi',
    });

    const unknown = await answer(student.agent, s.id, {
      ...VALID,
      catat: 'Papan tulis',
      kendala: ['Menunda', 'Hacker'],
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.fields).toEqual({
      'answers.catat': 'Pilih salah satu opsi yang tersedia',
      'answers.kendala': 'Pilihan tidak dikenal',
    });

    const scale = await answer(student.agent, s.id, { ...VALID, telat: 6 });
    expect(scale.body.error.fields['answers.telat']).toBe('Pilih angka 1–5');
    const frac = await answer(student.agent, s.id, { ...VALID, telat: 2.5 });
    expect(frac.status).toBe(400);
    const long = await answer(student.agent, s.id, {
      ...VALID,
      nama_app: 'x'.repeat(301),
      saran: 'y'.repeat(3001),
    });
    expect(long.body.error.fields).toEqual({
      'answers.nama_app': 'Maksimal 300 karakter',
      'answers.saran': 'Maksimal 3000 karakter',
    });
  });

  it('kirim → 201 tersimpan bersih; kedua kali → 409 ALREADY_RESPONDED; formulir nonaktif → 404', async () => {
    const s = await activeSurvey();
    const res = await answer(student.agent, s.id, {
      ...VALID,
      telat: '4',
      saran: '  Tambah mode gelap  ',
      liar: 'abaikan',
    });
    expect(res.status).toBe(201);
    const again = await answer(student.agent, s.id);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_RESPONDED');

    const list = await admin.agent.get(`/api/admin/surveys/${s.id}/responses`);
    expect(list.body.total).toBe(1);
    expect(list.body.items[0]).toMatchObject({
      user: { name: 'Andi Pratama', classGroup: 'IF-5A', studyProgram: 'Informatika' },
      durationSeconds: 75,
      // multiple diurutkan sesuai urutan opsi; skala jadi angka; teks di-trim; kunci liar dibuang
      answers: { catat: 'Buku', telat: 4, kendala: ['Menunda', 'Lupa tenggat'], saran: 'Tambah mode gelap' },
    });

    const other = await makeSurvey(admin.agent, { title: 'Nonaktif' });
    expect((await answer(student.agent, other.id)).status).toBe(404);
    expect(
      (await student.agent.post(`/api/survey/${other.id}/prompt`).send({ action: 'shown' })).status,
    ).toBe(404);
    expect((await answer(student.agent, 'bukan-uuid')).status).toBe(404);
  });
});

describe('ADM-08 hasil: ringkasan, daftar jawaban, CSV', () => {
  it('summary per pertanyaan + statistik', async () => {
    const s = await activeSurvey();
    const b = await createUser(app, { name: 'Budi' });
    const c = await createUser(app, { name: 'Citra' });
    const d = await createUser(app, { name: 'Dewi' });
    await student.agent.post(`/api/survey/${s.id}/prompt`).send({ action: 'shown' });
    await answer(
      student.agent,
      s.id,
      { catat: 'Buku', telat: 4, kendala: ['Menunda', 'Lupa tenggat'], saran: 'Satu' },
      { durationSeconds: 60 },
    );
    await answer(
      b.agent,
      s.id,
      { catat: 'Aplikasi HP', telat: 2, kendala: ['Menunda'] },
      { durationSeconds: 90 },
    );
    await c.agent.post(`/api/survey/${s.id}/prompt`).send({ action: 'shown' });
    await c.agent.post(`/api/survey/${s.id}/prompt`).send({ action: 'dismiss' });
    await d.agent.post(`/api/survey/${s.id}/prompt`).send({ action: 'snooze' });

    const res = await admin.agent.get(`/api/admin/surveys/${s.id}/summary`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      shown: 4,
      completed: 2,
      dismissed: 1,
      snoozed: 1,
      responseRate: 50,
      avgDurationSeconds: 75,
    });
    const [catat, telat, kendala, namaApp, saran] = res.body.questions;
    expect(catat).toMatchObject({
      answered: 2,
      counts: { Buku: 1, 'Aplikasi HP': 1, 'Tidak dicatat': 0 },
      percentages: { Buku: 50 },
    });
    expect(telat).toMatchObject({
      answered: 2,
      average: 3,
      distribution: { 1: 0, 2: 1, 3: 0, 4: 1, 5: 0 },
      maxLabel: 'Sangat sering',
    });
    expect(kendala).toMatchObject({
      answered: 2,
      counts: { Menunda: 2, 'Lupa tenggat': 1, Lainnya: 0 },
      percentages: { Menunda: 100 },
    });
    expect(namaApp).toMatchObject({ answered: 0, samples: [] });
    expect(saran).toMatchObject({ answered: 1, samples: ['Satu'] });

    const list = await admin.agent.get(`/api/admin/surveys`);
    expect(list.body.items[0]).toMatchObject({
      id: s.id,
      locked: true,
      counts: { completed: 2, dismissed: 1 },
    });
  });

  it('daftar jawaban: cari, detail, hapus (user bisa mengisi lagi)', async () => {
    const s = await activeSurvey();
    const b = await createUser(app, { name: 'Budi Santoso' });
    await answer(student.agent, s.id);
    await answer(b.agent, s.id);
    const q = await admin.agent.get(`/api/admin/surveys/${s.id}/responses?q=budi`);
    expect(q.body.total).toBe(1);
    const rid = q.body.items[0].id as string;
    expect(
      (await admin.agent.get(`/api/admin/surveys/${s.id}/responses/${rid}`)).body.response.user.name,
    ).toBe('Budi Santoso');
    expect((await admin.agent.delete(`/api/admin/surveys/${s.id}/responses/${rid}`)).status).toBe(204);
    expect((await admin.agent.get(`/api/admin/surveys/${s.id}/responses/${rid}`)).status).toBe(404);
    expect((await b.agent.get('/api/survey/active')).body.prompt).toMatchObject({
      eligible: true,
      status: null,
    });
    expect((await answer(b.agent, s.id)).status).toBe(201);
  });

  it('ekspor CSV: BOM, header, pilihan ganda "; ", nama file, cegah injection', async () => {
    const s = await activeSurvey();
    await answer(student.agent, s.id, { ...VALID, nama_app: '=1+1' });
    const res = await admin.agent
      .get(`/api/admin/surveys/${s.id}/export.csv`)
      .buffer(true)
      .parse((r, cb) => {
        let d = '';
        r.setEncoding('utf8');
        r.on('data', (c: string) => (d += c));
        r.on('end', () => cb(null, d));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="formulir-survei-waktu-belajar-\d{8}\.csv"$/,
    );
    const text = res.body as string;
    expect(text.startsWith('﻿')).toBe(true);
    const [header, row] = text.slice(1).split('\r\n');
    expect(header).toBe(
      '"response_id","submitted_at","duration_seconds","name","nim","email","class_group","study_program","semester","Q1. Di mana kamu mencatat tugas?","Q2. Seberapa sering terlambat?","Q3. Kendala?","Q4. Aplikasi favorit?","Q5. Saran?"',
    );
    expect(row).toContain('"Andi Pratama"');
    expect(row).toContain('"Menunda; Lupa tenggat"');
    expect(row).toContain(`"'=1+1"`);
    expect(row).toMatch(/"\d{4}-\d{2}-\d{2} \d{2}:\d{2}","75"/);

    const anon = await admin.agent
      .get(`/api/admin/surveys/${s.id}/export.csv?anonymous=true`)
      .buffer(true)
      .parse((r, cb) => {
        let d = '';
        r.setEncoding('utf8');
        r.on('data', (c: string) => (d += c));
        r.on('end', () => cb(null, d));
      });
    const [aHeader, aRow] = (anon.body as string).slice(1).split('\r\n');
    expect(aHeader).toMatch(
      /^"response_id","submitted_at","duration_seconds","class_group","study_program","semester","Q1\./,
    );
    expect(aRow!.startsWith('"R001",')).toBe(true);
    expect(anon.body).not.toContain('Andi Pratama');
    expect(anon.body).not.toContain(student.user.email);
    expect(anon.body).not.toContain(student.user.nim);
  });
});

describe('ADM-09 frontend', () => {
  it('teks persetujuan default di editor sama dengan server', async () => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../public/js/survey-form.js', import.meta.url), 'utf8');
    expect(src).toContain(DEFAULT_CONSENT_TEXT);
  });
});

describe('TA12 hapus akun mahasiswa', () => {
  it('jawaban formulir dan tugas dari admin ikut terhapus', async () => {
    const s = await activeSurvey();
    expect((await answer(student.agent, s.id)).status).toBe(201);
    const asg = await admin.agent.post('/api/admin/assignments').send({
      title: 'Tugas kelas',
      course: 'Uji',
      dueAt: new Date(Date.now() + 48 * HOUR).toISOString(),
      target: { type: 'class_group', value: 'IF-5A' },
    });
    expect(asg.body.recipients).toBe(1);
    expect((await student.agent.delete('/api/me').send({ password: student.input.password })).status).toBe(
      204,
    );
    expect((await admin.agent.get(`/api/admin/surveys/${s.id}/responses`)).body.total).toBe(0);
    const detail = await admin.agent.get(`/api/admin/assignments/${asg.body.assignment.id}`);
    expect(detail.body.recipients).toEqual([]);
  });
});
