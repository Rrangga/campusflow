// Skenario uji docs/TESTING.md (level API) terhadap instance yang berjalan.
// Pemakaian: node scripts/scenarios.mjs [BASE_URL]   (default http://localhost:3000)
// Butuh DEV_ENDPOINTS=true untuk T14–T18 (menjalankan job pengingat via /api/dev/run-reminders).
// Klien memakai header CF-Connecting-IP berbeda per user agar rate limit antar skenario tidak saling mengganggu.
const BASE = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
let failed = 0;
const results = [];
const ok = (id, cond, msg) => {
  console.log(cond ? '  ✔' : '  ✘', id, msg);
  if (!cond) failed++;
  results.push({ id, ok: !!cond, msg });
};
let ipSeq = Math.floor(Math.random() * 200);
function client() {
  const ip = `203.0.113.${(ipSeq++ % 250) + 1}`;
  let cookie = '';
  async function req(method, path, body) {
    const headers = { Origin: BASE, 'CF-Connecting-IP': ip };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const r = await fetch(BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = r.headers.getSetCookie();
    for (const c of set) {
      const [kv] = c.split(';');
      cookie = /=$/.test(kv) || /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c) ? '' : kv;
    }
    const text = await r.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not json */
    }
    return { status: r.status, json, text };
  }
  return {
    req,
    get cookie() {
      return cookie;
    },
  };
}
const uniq = () => String(Date.now()).slice(-8) + String(Math.floor(Math.random() * 900 + 100));
async function newUser(name = 'Uji S5-07') {
  const c = client();
  const n = uniq();
  const u = { name, nim: '7' + n, email: `s507-${n}@example.com`, password: 'kata-sandi-uji-' + n };
  const r = await c.req('POST', '/api/auth/register', u);
  return { c, u, r };
}
const iso = (msFromNow) => new Date(Date.now() + msFromNow).toISOString();
const H = 3600e3;

// T01 registrasi valid
const A = await newUser('Andi Uji');
ok(
  'T01',
  A.r.status === 201 && A.c.cookie.startsWith('cf_session='),
  `registrasi 201 + cookie sesi (${A.r.status})`,
);
ok(
  'T01',
  (await A.c.req('GET', '/api/auth/me')).json?.user?.email === A.u.email,
  'langsung masuk (me = user baru)',
);

// T02 duplikat email beda huruf besar
{
  const c = client();
  const r = await c.req('POST', '/api/auth/register', {
    ...A.u,
    nim: '8' + uniq(),
    email: A.u.email.toUpperCase(),
  });
  ok(
    'T02',
    r.status === 409 && r.json?.error?.message === 'Email atau NIM sudah terdaftar',
    `duplikat email (huruf besar) → ${r.status} "${r.json?.error?.message}"`,
  );
}

// T03 login NIM
{
  const c = client();
  const r = await c.req('POST', '/api/auth/login', { identifier: A.u.nim, password: A.u.password });
  ok('T03', r.status === 200 && r.json?.user?.nim === A.u.nim, `login via NIM → ${r.status}`);
}

// T04 6x password salah → ke-6 diblokir
{
  const c = client();
  const codes = [];
  for (let i = 0; i < 6; i++)
    codes.push(
      (await c.req('POST', '/api/auth/login', { identifier: A.u.email, password: 'salah-' + i })).status,
    );
  const last = await c.req('POST', '/api/auth/login', { identifier: A.u.email, password: A.u.password });
  ok(
    'T04',
    codes.slice(0, 5).every((s) => s === 401) && codes[5] === 429,
    `5x 401 lalu ke-6 429: [${codes.join(',')}]`,
  );
  ok(
    'T04',
    last.status === 429 && /Terlalu banyak/i.test(last.json?.error?.message ?? ''),
    `password benar pun ditahan sementara (${last.status}: ${last.json?.error?.message})`,
  );
}

// T05 tambah tugas valid
const t1 = await A.c.req('POST', '/api/tasks', {
  title: 'Laporan Praktikum',
  course: 'Basis Data',
  dueAt: iso(48 * H),
  priority: 'high',
});
ok('T05', t1.status === 201 && t1.json.task.status === 'todo', `tugas valid → 201`);
const list = await A.c.req('GET', '/api/tasks');
const sum = await A.c.req('GET', '/api/tasks/summary');
ok(
  'T05',
  list.json.tasks.some((t) => t.id === t1.json.task.id) &&
    sum.json.total === 1 &&
    sum.json.nextDeadline?.id === t1.json.task.id,
  'tampil di daftar & ringkasan Beranda',
);

// T06 tolak input tidak lengkap
{
  const r = await A.c.req('POST', '/api/tasks', { title: '', course: '', dueAt: '' });
  const f = r.json?.error?.fields ?? {};
  ok(
    'T06',
    r.status === 400 && f.title && f.course && f.dueAt,
    `400 dengan pesan per kolom: ${JSON.stringify(f)}`,
  );
  ok('T06', (await A.c.req('GET', '/api/tasks')).json.tasks.length === 1, 'tidak ada tugas tersimpan');
}

// T07 / T08 urutan
{
  const B = await newUser('Urut Uji');
  const year = new Date().getUTCFullYear() + 1;
  for (const d of [10, 5, 7])
    await B.c.req('POST', '/api/tasks', {
      title: `Des ${d}`,
      course: 'Urut',
      dueAt: `${year}-12-${String(d).padStart(2, '0')}T10:00:00+07:00`,
    });
  let ts = (await B.c.req('GET', '/api/tasks')).json.tasks.map((t) => t.title);
  ok('T07', ts.join('|') === 'Des 5|Des 7|Des 10', `urutan ${ts.join(', ')}`);
  await B.c.req('POST', '/api/tasks', {
    title: 'Rendah',
    course: 'Urut',
    priority: 'low',
    dueAt: `${year}-12-20T10:00:00+07:00`,
  });
  await B.c.req('POST', '/api/tasks', {
    title: 'Tinggi',
    course: 'Urut',
    priority: 'high',
    dueAt: `${year}-12-20T10:00:00+07:00`,
  });
  ts = (await B.c.req('GET', '/api/tasks')).json.tasks.map((t) => t.title);
  ok('T08', ts.indexOf('Tinggi') < ts.indexOf('Rendah'), `deadline sama: ${ts.slice(3).join(', ')}`);
}

// T09 ubah status sampai selesai
{
  const id = t1.json.task.id;
  const s1 = (await A.c.req('POST', `/api/tasks/${id}/cycle-status`)).json.task;
  const s2 = (await A.c.req('POST', `/api/tasks/${id}/cycle-status`)).json.task;
  const done = (await A.c.req('GET', '/api/tasks?status=done')).json.tasks;
  ok(
    'T09',
    s1.status === 'doing' && s2.status === 'done' && s2.completedAt && done.some((t) => t.id === id),
    `todo → ${s1.status} → ${s2.status}, ada di filter Selesai`,
  );
  await A.c.req('PATCH', `/api/tasks/${id}`, { status: 'todo' });
}

// T10 isolasi
{
  const B = await newUser('Budi Uji');
  const id = t1.json.task.id;
  const lst = (await B.c.req('GET', '/api/tasks')).json.tasks;
  const codes = [
    (await B.c.req('GET', `/api/tasks/${id}`)).status,
    (await B.c.req('PATCH', `/api/tasks/${id}`, { title: 'x' })).status,
    (await B.c.req('POST', `/api/tasks/${id}/cycle-status`)).status,
    (await B.c.req('DELETE', `/api/tasks/${id}`)).status,
  ];
  ok(
    'T10',
    lst.length === 0 && codes.every((c) => c === 404),
    `B tidak melihat tugas A; akses langsung → [${codes.join(',')}]`,
  );
}

// T11 jadwal hari ini (+1 jam)
{
  const fmt = (d) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(d);
  const now = new Date();
  const start = new Date(now.getTime() + H);
  // 1 = Senin … 7 = Minggu (hari WIB)
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', weekday: 'short' }).format(
    start,
  );
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(weekday) + 1;
  const sameDay =
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(start) ===
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(now);
  if (!sameDay || fmt(start) >= '22:59') {
    ok(
      'T11',
      true,
      `dilewati di run ini: +1 jam melewati tengah malam WIB (dicakup tests/schedule.test.ts dengan waktu di-mock)`,
    );
  } else {
    const end = fmt(new Date(start.getTime() + H));
    const r = await A.c.req('POST', '/api/schedule', {
      course: 'Kuliah T11',
      dayOfWeek: dow,
      startTime: fmt(start),
      endTime: end,
    });
    const today = (await A.c.req('GET', '/api/schedule/today')).json;
    const cls = (today.classes ?? []).find((c) => c.course === 'Kuliah T11');
    ok(
      'T11',
      r.status === 201 && cls?.state === 'next',
      `kelas ${fmt(start)}–${end} hari ini → state ${cls?.state}`,
    );
  }
}

// T12 kalender bulan berjalan
{
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()).slice(0, 7);
  const date = month + '-15';
  await A.c.req('POST', '/api/agendas', { title: 'UTS T12', type: 'exam', date, time: '09:00' });
  await A.c.req('POST', '/api/schedule', {
    course: 'Senin T12',
    dayOfWeek: 1,
    startTime: '07:00',
    endTime: '08:00',
  });
  await A.c.req('POST', '/api/tasks', {
    title: 'Deadline T12',
    course: 'Kal',
    dueAt: `${month}-20T23:59:00+07:00`,
  });
  const ev = (await A.c.req('GET', `/api/calendar?month=${month}`)).json.events;
  const mondays = ev.filter((e) => e.title.includes('Senin T12')).map((e) => e.date);
  const allMon = mondays.every((d) => new Date(d + 'T12:00:00Z').getUTCDay() === 1);
  ok(
    'T12',
    ev.some((e) => e.type === 'exam' && e.date === date && e.time === '09:00'),
    'agenda di tanggal benar',
  );
  ok(
    'T12',
    ev.some((e) => e.type === 'deadline' && e.date === `${month}-20` && e.time === '23:59'),
    'deadline 23:59 WIB tetap di tanggal 20 (bukan bergeser karena UTC)',
  );
  ok('T12', mondays.length >= 4 && allMon, `kelas Senin muncul di ${mondays.length} Senin`);
}

// T14–T18 pengingat (job dijalankan manual via /api/dev/run-reminders)
{
  const C = await newUser('Pengingat Uji');
  const run = async () => (await C.c.req('POST', '/api/dev/run-reminders')).json;
  const a = (await C.c.req('POST', '/api/tasks', { title: 'Tugas T14', course: 'PI', dueAt: iso(20 * H) }))
    .json.task;
  let r = await run();
  let n = (await C.c.req('GET', '/api/notifications')).json;
  ok(
    'T14',
    n.items.filter((x) => x.title === 'Deadline besok: Tugas T14').length === 1,
    `1 notifikasi "Deadline besok" (created=${r?.reminders?.created})`,
  );
  r = await run();
  n = (await C.c.req('GET', '/api/notifications')).json;
  ok(
    'T14',
    n.items.filter((x) => x.taskId === a.id || x.title.includes('T14')).length === 1,
    `job ulang tidak menggandakan (created=${r.reminders.created})`,
  );

  await C.c.req('POST', '/api/tasks', { title: 'Tugas T15', course: 'PI', dueAt: iso(2 * H) });
  await run();
  n = (await C.c.req('GET', '/api/notifications')).json;
  ok(
    'T15',
    n.items.filter((x) => x.title === '3 jam lagi: Tugas T15').length === 1 &&
      !n.items.some((x) => x.title === 'Deadline besok: Tugas T15'),
    '1 notifikasi "3 jam lagi"',
  );

  await C.c.req('PATCH', `/api/tasks/${a.id}`, { dueAt: iso(21 * H) });
  await run();
  n = (await C.c.req('GET', '/api/notifications')).json;
  ok(
    'T16',
    n.items.filter((x) => x.title === 'Deadline besok: Tugas T14').length === 2,
    'deadline diubah → pengingat baru',
  );

  const d = (
    await C.c.req('POST', '/api/tasks', {
      title: 'Tugas T17',
      course: 'PI',
      dueAt: iso(20 * H),
      status: 'done',
    })
  ).json.task;
  const e = (await C.c.req('POST', '/api/tasks', { title: 'Tugas T17b', course: 'PI', dueAt: iso(2 * H) }))
    .json.task;
  await C.c.req('POST', `/api/tasks/${e.id}/cycle-status`);
  await C.c.req('POST', `/api/tasks/${e.id}/cycle-status`);
  await run();
  n = (await C.c.req('GET', '/api/notifications')).json;
  ok('T17', d && !n.items.some((x) => x.title.includes('T17')), 'tugas selesai tidak diingatkan');

  const before = n.unreadCount;
  const first = n.items.find((x) => x.title.includes('T15'));
  await C.c.req('POST', `/api/notifications/${first.id}/read`);
  const after = (await C.c.req('GET', '/api/notifications')).json.unreadCount;
  ok(
    'T18',
    before === 3 && after === 2,
    `lonceng berisi T14 & T15, badge ${before} → ${after} setelah dibaca`,
  );
  await C.c.req('POST', '/api/notifications/read-all');
  ok('T18', (await C.c.req('GET', '/api/notifications')).json.unreadCount === 0, 'tandai semua dibaca → 0');
}

// T21 hapus akun
{
  const D = await newUser('Hapus Uji');
  await D.c.req('POST', '/api/tasks', { title: 'Akan hilang', course: 'X', dueAt: iso(5 * H) });
  const wrong = await D.c.req('DELETE', '/api/me', { password: 'bukan-password' });
  const del = await D.c.req('DELETE', '/api/me', { password: D.u.password });
  const me = await D.c.req('GET', '/api/auth/me');
  const login = await client().req('POST', '/api/auth/login', {
    identifier: D.u.email,
    password: D.u.password,
  });
  ok(
    'T21',
    wrong.status === 400 && del.status === 204 && me.status === 401 && login.status === 401,
    `password salah ${wrong.status}; hapus ${del.status}; sesi ${me.status}; login lagi ${login.status}`,
  );
}

// TK: kelas, penugasan, kehadiran (docs/TESTING.md bagian Sprint Kelas)
{
  const K = await newUser('Kosma Uji');
  const P = await newUser('PJ Uji');
  const M = await newUser('Anggota Uji');
  const L = await newUser('Orang Luar');
  const kelas = { name: 'IF-5A Uji', university: 'Uji', faculty: 'Uji', studyProgram: 'Uji' };
  const cls = (await K.c.req('POST', '/api/classes', kelas)).json.class;
  const url = `/api/classes/${cls.id}`;
  for (const x of [P, M]) await x.c.req('POST', '/api/classes/join', { code: cls.joinCode });
  const members = (await K.c.req('GET', `${url}/members`)).json.members;
  ok('TK05', members.length === 3, `${members.length} anggota setelah dua orang bergabung lewat kode`);
  ok('TK15', (await L.c.req('GET', url)).status === 404, 'bukan anggota → 404');
  const course = (
    await K.c.req('POST', `${url}/courses`, {
      name: 'Basis Data',
      meetings: [{ dayOfWeek: 1, startTime: '08:00', endTime: '09:40' }],
    })
  ).json.course;
  const cUrl = `${url}/courses/${course.id}`;
  await K.c.req('PUT', `${cUrl}/pjs`, { userIds: [P.r.json.user.id] });
  const schedule = async (u) => (await u.c.req('GET', '/api/schedule')).json.schedule.map((s) => s.source);
  ok(
    'TK05',
    (await schedule(M)).join() === 'class' && (await schedule(L)).length === 0,
    'jadwal kelas hanya muncul di anggota',
  );
  const post = { kind: 'assignment', title: 'ERD TK', body: 'Kerjakan', dueAt: iso(48 * H) };
  ok('TK08', (await M.c.req('POST', `${cUrl}/posts`, post)).status === 403, 'anggota biasa memposting → 403');
  const created = await P.c.req('POST', `${cUrl}/posts`, post);
  const task = (await M.c.req('GET', '/api/tasks')).json.tasks[0];
  ok('TK09', created.status === 201 && task?.title === 'ERD TK', 'penugasan PJ menjadi tugas anggota');
  const notes = (await M.c.req('GET', '/api/notifications')).json.items.filter((n) =>
    n.title.startsWith('Tugas baru · Basis Data'),
  );
  ok('TK09', notes.length === 1, 'tepat satu notifikasi tugas baru');
  await L.c.req('POST', '/api/classes/join', { code: cls.joinCode });
  ok(
    'TK10',
    (await L.c.req('GET', '/api/tasks')).json.tasks.length === 1,
    'anggota baru ikut menerima tugas',
  );
  const own = await M.c.req('PATCH', `/api/tasks/${task.id}`, { title: 'Diubah' });
  const st = await M.c.req('PATCH', `/api/tasks/${task.id}`, { status: 'doing' });
  ok('TK11', own.status === 403 && st.status === 200, `ubah isi ${own.status}, ubah status ${st.status}`);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const rep = (await M.c.req('POST', `${cUrl}/attendance`, { meetingDate: today, status: 'terlambat' })).json
    .report;
  ok('TK12', rep.verified === false, 'laporan anggota belum terverifikasi');
  const ver = (await P.c.req('POST', `${cUrl}/attendance/${rep.id}/verify`)).json.report;
  ok('TK13', ver.verified === true, 'PJ memverifikasi');
  await M.c.req('POST', `${url}/leave`);
  ok(
    'TK14',
    (await M.c.req('GET', '/api/tasks')).json.tasks.length === 0,
    'keluar kelas → tugas turunan hilang',
  );
  await K.c.req('DELETE', url, { confirmName: kelas.name });
  for (const x of [K, P, M, L]) await x.c.req('DELETE', '/api/me', { password: x.u.password });
}

console.log(failed ? `\n${failed} cek GAGAL` : `\nSemua ${results.length} cek lulus`);
process.exitCode = failed ? 1 : 0;
