/** Form kelas, mata kuliah, dan PJ (semuanya lewat #sheet). */
import { patch, post, put, remove } from '../../api.js';
import { fieldValue, showErrors } from '../../forms.js';
import { state } from '../../state.js';
import { icon } from '../../ui/icon.js';
import { errorSlot, field, openSheet, segField } from '../../ui/sheet.js';
import { $$, emit, esc, toast } from '../../utils.js';
import { applyColors } from '../dashboard.js';
import { parseClassCode } from '../onboarding.js';
import { DAYS, nimField, saveNim } from './common.js';

const path = (...parts) => `/${parts.map(encodeURIComponent).join('/')}`;

/** Warna yang sama dengan form jadwal pribadi. */
const SWATCHES = [
  ['#5a1c27', 'Merah anggur'],
  ['#3a5a78', 'Biru'],
  ['#3f6b4a', 'Hijau'],
  ['#a86a12', 'Kuning tua'],
  ['#71645d', 'Abu-abu'],
  ['#8a4f6b', 'Ungu'],
];

/** @param {any} cls kelas yang diubah, atau null untuk kelas baru */
export function openClassForm(cls, done) {
  const u = state.user;
  const v = cls ?? {
    name: u.classGroup,
    university: u.university,
    faculty: u.faculty,
    studyProgram: u.studyProgram,
    joinMode: 'open',
    semesterEndDate: '',
    totalMeetings: 16,
    currentMeeting: 1,
  };
  openSheet({
    title: cls ? 'Ubah kelas' : 'Buat kelas',
    submit: cls ? 'Simpan' : 'Buat kelas',
    body: `${cls ? '' : nimField()}${field({ name: 'name', text: 'Nama kelas', value: v.name, max: 60, placeholder: 'IF-5A' })}
${field({ name: 'university', text: 'Universitas', value: v.university, max: 150 })}
<div class="form-row">${field({ name: 'faculty', text: 'Fakultas', value: v.faculty, max: 100 })}${field({ name: 'studyProgram', text: 'Program studi', value: v.studyProgram, max: 100 })}</div>
<div class="form-row">${field({ name: 'term', text: 'Semester/tahun ajaran', value: v.term, max: 30, opt: true, placeholder: 'Semester 5' })}${field({ name: 'semesterEndDate', text: 'Akhir semester', value: v.semesterEndDate ?? '', type: 'date', opt: true })}</div>
<div class="form-row">${field({ name: 'totalMeetings', text: 'Total pertemuan', value: String(v.totalMeetings ?? 16), type: 'number', attrs: 'min="1" max="32"' })}${field({ name: 'currentMeeting', text: 'Checkpoint pertemuan', value: String(v.currentMeeting ?? 1), type: 'number', attrs: 'min="1" max="32"' })}</div>
${field({ name: 'description', text: 'Deskripsi', value: v.description, max: 500, opt: true, rows: 3, placeholder: 'Ikut tampil di teks ajakan' })}
${segField({
  name: 'joinMode',
  text: 'Cara bergabung',
  value: v.joinMode,
  options: [
    ['open', 'Langsung masuk'],
    ['approval', 'Perlu disetujui'],
  ],
})}`,
    async onSubmit(form) {
      if (!cls && !(await saveNim(form))) return false;
      const body = {
        ...Object.fromEntries(
          ['name', 'university', 'faculty', 'studyProgram', 'term', 'description'].map((k) => [
            k,
            fieldValue(form, k),
          ]),
        ),
        semesterEndDate: fieldValue(form, 'semesterEndDate') || null,
        totalMeetings: Number(fieldValue(form, 'totalMeetings') || 16),
        currentMeeting: Number(fieldValue(form, 'currentMeeting') || 1),
        joinMode: form.querySelector('[name=joinMode]:checked').value,
      };
      const res = cls ? await patch(path('classes', cls.id), body) : await post('/classes', body);
      toast(cls ? 'Kelas diperbarui.' : 'Kelas dibuat. Bagikan tautannya ke teman sekelas.');
      done(res.class);
    },
  });
}

export function openCodeForm(done) {
  openSheet({
    title: 'Gabung kelas',
    submit: 'Lihat kelas',
    body: field({
      name: 'code',
      text: 'Kode atau tautan kelas',
      max: 200,
      placeholder: 'ABCD2345',
      attrs: 'autocapitalize="characters" spellcheck="false"',
    }),
    async onSubmit(form) {
      const code = parseClassCode(fieldValue(form, 'code'));
      if (!code) {
        showErrors(form, { code: 'Kode kelas terdiri dari 8 huruf atau angka' });
        return false;
      }
      done(code);
    },
  });
}

/** Hapus kelas: ketik nama persis sebagai konfirmasi. */
export function openDeleteClass(cls, done) {
  openSheet({
    title: 'Hapus kelas?',
    submit: 'Hapus kelas',
    danger: true,
    body: `<p class="text-2">Semua mata kuliah, posting, laporan kehadiran, dan tugas dari kelas ini ikut terhapus untuk semua anggota. Tindakan ini tidak bisa dibatalkan.</p>${field({ name: 'confirmName', text: `Ketik "${cls.name}" untuk konfirmasi`, max: 60 })}`,
    async onSubmit(form) {
      await remove(path('classes', cls.id), { confirmName: fieldValue(form, 'confirmName') });
      toast('Kelas dihapus.');
      emit('tasks:changed');
      emit('schedule:changed');
      done();
    },
  });
}

// ---------- Mata kuliah ----------

const swatches = (value) =>
  `<fieldset class="field"><legend class="label">Warna</legend><div class="swatches">${SWATCHES.map(
    ([c, name]) =>
      `<label class="swatch" data-color="${c}"><input type="radio" name="color" value="${c}"${c === value ? ' checked' : ''}><span class="sr-only">${name}</span></label>`,
  ).join('')}</div>${errorSlot('color')}</fieldset>`;

const meetingRow = (m, i) => `<div class="card stack-sm meeting" data-meeting>
<div class="row"><b class="grow small">Pertemuan ${i + 1}</b><button type="button" class="icon-btn" data-meeting-remove="${i}" aria-label="Hapus pertemuan ${i + 1}">${icon('trash-2')}</button></div>
<div class="form-row">${field({ name: `meetings.${i}.dayOfWeek`, text: 'Hari', value: m.dayOfWeek, options: DAYS.map((d, n) => [String(n + 1), d]) })}${field({ name: `meetings.${i}.room`, text: 'Ruang', value: m.room, max: 60, opt: true })}</div>
<div class="form-row">${field({ name: `meetings.${i}.startTime`, text: 'Mulai', value: m.startTime, type: 'time' })}${field({ name: `meetings.${i}.endTime`, text: 'Selesai', value: m.endTime, type: 'time' })}</div></div>`;

const readMeetings = (form) =>
  $$('[data-meeting]', form).map((_, i) => {
    const get = (k) => fieldValue(form, `meetings.${i}.${k}`);
    return {
      dayOfWeek: Number(get('dayOfWeek')),
      startTime: get('startTime'),
      endTime: get('endTime'),
      room: get('room') || null,
    };
  });

/** @param {any} course mata kuliah yang diubah, atau null */
export function openCourseForm(classId, course, done) {
  const meetings = course?.meetings ?? [{ dayOfWeek: 1, startTime: '08:00', endTime: '09:40', room: '' }];
  const color = SWATCHES.some(([c]) => c === course?.color) ? course.color : SWATCHES[0][0];
  openSheet({
    title: course ? 'Ubah mata kuliah' : 'Tambah mata kuliah',
    body: `${field({ name: 'name', text: 'Nama mata kuliah', value: course?.name, max: 80, placeholder: 'Basis Data' })}
<div class="form-row">${field({ name: 'code', text: 'Kode', value: course?.code, max: 20, opt: true, placeholder: 'IF301' })}${field({ name: 'lecturer', text: 'Dosen', value: course?.lecturer, max: 100, opt: true })}</div>
${swatches(color)}
<div class="stack-sm"><div class="sec-head"><h3>Jadwal pertemuan</h3><button type="button" class="btn ghost sm" data-meeting-add>${icon('plus', 'i-sm')}Tambah</button></div><div class="stack-sm" data-meetings></div>${errorSlot('meetings')}</div>`,
    onReady(form) {
      applyColors(form);
      const box = form.querySelector('[data-meetings]');
      const draw = (list) => {
        box.innerHTML = list.length
          ? list.map(meetingRow).join('')
          : '<p class="small text-2">Belum ada jadwal. Mata kuliah tanpa jadwal tidak muncul di kalender.</p>';
        form.querySelector('[data-meeting-add]').disabled = list.length >= 7;
      };
      draw(meetings);
      form.addEventListener('click', (e) => {
        const rm = e.target.closest('[data-meeting-remove]');
        if (rm) draw(readMeetings(form).filter((_, i) => i !== Number(rm.dataset.meetingRemove)));
        else if (e.target.closest('[data-meeting-add]')) {
          const list = readMeetings(form);
          draw([...list, { ...(list.at(-1) ?? meetings[0] ?? { startTime: '08:00', endTime: '09:40' }) }]);
        }
      });
    },
    async onSubmit(form) {
      const body = {
        name: fieldValue(form, 'name'),
        code: fieldValue(form, 'code'),
        lecturer: fieldValue(form, 'lecturer'),
        color: form.querySelector('[name=color]:checked').value,
        meetings: readMeetings(form),
      };
      if (course) await patch(path('classes', classId, 'courses', course.id), body);
      else await post(path('classes', classId, 'courses'), body);
      toast(course ? 'Mata kuliah diperbarui.' : 'Mata kuliah ditambahkan.');
      emit('schedule:changed');
      done();
    },
  });
}

export function openPjForm(classId, course, members, done) {
  const current = new Set(course.pjs.map((p) => p.id));
  openSheet({
    title: 'Atur PJ',
    body: `<p class="text-2 small">PJ ${esc(course.name)} bisa memposting info dan penugasan serta memverifikasi kehadiran dosen. Maksimal 5 orang.</p><fieldset class="stack-sm"><legend class="sr-only">Pilih PJ</legend>${members
      .map(
        (m) =>
          `<label class="choice"><input type="checkbox" name="pj" value="${esc(m.id)}"${current.has(m.id) ? ' checked' : ''}><span class="grow">${esc(m.name)}</span>${m.nim ? `<span class="small text-2">${esc(m.nim)}</span>` : ''}</label>`,
      )
      .join('')}${errorSlot('userIds')}</fieldset>`,
    async onSubmit(form) {
      const userIds = $$('[name=pj]:checked', form).map((el) => el.value);
      await put(path('classes', classId, 'courses', course.id, 'pjs'), { userIds });
      toast(userIds.length ? 'PJ disimpan.' : 'Mata kuliah ini belum punya PJ.');
      done();
    },
  });
}
