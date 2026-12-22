/**
 * Panel akademik di halaman Mata kuliah (Sprint Kelas v2):
 * - Mode Online/Offline & tautan Google Meet + Silabus PDF & Bobot Penilaian (REV-03, REV-05)
 * - Arsip materi per pertemuan 1..totalMeetings (REV-03)
 * - Pengumuman evaluasi UTS/UAS/Quiz (REV-05)
 * - Rekap presensi mahasiswa & pengajuan izin/sakit dengan bukti surat (REV-06)
 */
import { get, patch, post, put, putFile, remove, uploadFile } from '../../api.js';
import { fieldValue } from '../../forms.js';
import { confirmDialog } from '../../ui/confirm.js';
import { icon } from '../../ui/icon.js';
import { field, openSheet, segField } from '../../ui/sheet.js';
import { dateKey, esc, formatDateTime, shortDateKey, timeKey, toast, zonedToIso } from '../../utils.js';

const enc = encodeURIComponent;
const EXAM_LABEL = { uts: 'UTS', uas: 'UAS', quiz: 'Quiz' };
const OV_LABEL = { holiday: 'Libur', uts: 'UTS', uas: 'UAS', quiz: 'Quiz', reschedule: 'Pengganti' };
const OV_TONE = {
  holiday: 't-done',
  uts: 't-accent',
  uas: 't-accent',
  quiz: 't-today',
  reschedule: 't-info',
};
const ATT_LABEL = { hadir: 'Hadir', izin: 'Izin', sakit: 'Sakit', alpha: 'Alpha' };
const ATT_TONE = { hadir: 't-safe', izin: 't-info', sakit: 't-today', alpha: 't-over' };
const REQ_LABEL = {
  pending: 'Menunggu verifikasi PJ',
  approved: 'Disetujui PJ',
  rejected: 'Ditolak (Alpha)',
};

/** Form pengaturan cepat mata kuliah (Mode, Google Meet, Maks Absen, Bobot Nilai total 100%). */
export function openCourseSettingsForm(basePath, course, done) {
  const w = course.weights ?? { uts: '', uas: '', individual: '', group: '' };
  openSheet({
    title: 'Mode, GMeet & Bobot Nilai',
    submit: 'Simpan',
    body: `${segField({
      name: 'mode',
      text: 'Mode pelaksanaan kelas',
      value: course.mode ?? 'offline',
      options: [
        ['offline', 'Offline (Tatap muka)'],
        ['online', 'Online (Daring)'],
      ],
    })}
${field({ name: 'meetUrl', text: 'Tautan Google Meet', value: course.meetUrl ?? '', max: 500, opt: true, placeholder: 'https://meet.google.com/xxx-yyyy-zzz' })}
${field({ name: 'maxAbsences', text: 'Maksimal ketidakhadiran (absen)', value: String(course.maxAbsences ?? 3), type: 'number', attrs: 'min="0" max="16"' })}
<p class="small text-2">Bobot penilaian (opsional; jika diisi, total keempatnya harus 100%):</p>
<div class="form-row">${field({ name: 'weightUts', text: 'UTS (%)', value: String(w.uts), type: 'number', opt: true, attrs: 'min="0" max="100"' })}${field({ name: 'weightUas', text: 'UAS (%)', value: String(w.uas), type: 'number', opt: true, attrs: 'min="0" max="100"' })}</div>
<div class="form-row">${field({ name: 'weightIndividual', text: 'Tugas Mandiri (%)', value: String(w.individual), type: 'number', opt: true, attrs: 'min="0" max="100"' })}${field({ name: 'weightGroup', text: 'Tugas Kelompok (%)', value: String(w.group), type: 'number', opt: true, attrs: 'min="0" max="100"' })}</div>`,
    async onSubmit(form) {
      const num = (k) => {
        const v = fieldValue(form, k);
        return v === '' ? null : Number(v);
      };
      await patch(`${basePath}/settings`, {
        mode: form.querySelector('[name=mode]:checked').value,
        meetUrl: fieldValue(form, 'meetUrl') || null,
        maxAbsences: Number(fieldValue(form, 'maxAbsences') || 0),
        weightUts: num('weightUts'),
        weightUas: num('weightUas'),
        weightIndividual: num('weightIndividual'),
        weightGroup: num('weightGroup'),
      });
      toast('Pengaturan mata kuliah diperbarui.');
      done();
    },
  });
}

/** Form tambah tautan materi untuk pertemuan 1..checkpoint/total. */
export function openMaterialLinkForm(basePath, cls, done) {
  openSheet({
    title: 'Tambah tautan materi',
    submit: 'Simpan',
    body: `${field({ name: 'meetingNumber', text: `Pertemuan ke- (1–${cls.totalMeetings})`, value: String(cls.currentMeeting ?? 1), type: 'number', attrs: `min="1" max="${cls.totalMeetings}"` })}
${field({ name: 'title', text: 'Judul materi', max: 140, placeholder: 'Slide Normalisasi Basis Data' })}
${field({ name: 'url', text: 'Tautan (https://)', max: 500, placeholder: 'https://drive.google.com/...' })}`,
    async onSubmit(form) {
      await post(`${basePath}/materials`, {
        meetingNumber: Number(fieldValue(form, 'meetingNumber') || 1),
        title: fieldValue(form, 'title'),
        url: fieldValue(form, 'url'),
      });
      toast('Materi ditambahkan.');
      done();
    },
  });
}

/** Form ubah jadwal satu tanggal di kalender (Libur, UTS, UAS, Quiz, atau Pengganti) oleh PJ. */
export function openCalendarOverrideForm(basePath, init, done) {
  const delBtn = init?.overrideId
    ? `<div class="doc-panel"><button type="button" class="btn ghost sm" data-ov-clear="${esc(init.overrideId)}">${icon('trash-2', 'i-sm')}Kembalikan ke jadwal normal</button></div>`
    : '';
  openSheet({
    title: 'Ubah jadwal di kalender',
    submit: 'Simpan',
    body: `${field({ name: 'date', text: 'Tanggal', value: init?.date ?? '', type: 'date' })}
${segField({
  name: 'kind',
  text: 'Status tanggal ini',
  value: init?.kind ?? 'holiday',
  options: [
    ['holiday', 'Libur'],
    ['uts', 'UTS'],
    ['uas', 'UAS'],
    ['quiz', 'Quiz'],
    ['reschedule', 'Pengganti'],
  ],
})}
${field({ name: 'meetingNumber', text: 'Pertemuan ke- (opsional)', value: init?.meetingNumber ? String(init.meetingNumber) : '', type: 'number', opt: true, attrs: 'min="1" max="32"' })}
${field({ name: 'note', text: 'Catatan (mis. Libur tanggal merah / Ruang UAS)', value: init?.note ?? '', max: 200, opt: true })}${delBtn}`,
    setup(form) {
      form.querySelector('[data-ov-clear]')?.addEventListener('click', async (ev) => {
        const id = ev.currentTarget.dataset.ovClear;
        try {
          await remove(`${basePath}/calendar-overrides/${enc(id)}`);
          toast('Jadwal dikembalikan normal.');
          form.closest('.modal')?.querySelector('[data-close-modal]')?.click();
          done();
        } catch (err) {
          toast(err.message, 5000);
        }
      });
    },
    async onSubmit(form) {
      const m = fieldValue(form, 'meetingNumber');
      await put(`${basePath}/calendar-overrides`, {
        date: fieldValue(form, 'date'),
        kind: form.querySelector('[name=kind]:checked').value,
        meetingNumber: m ? Number(m) : null,
        note: fieldValue(form, 'note') || null,
      });
      toast('Kalender mata kuliah diperbarui.');
      done();
    },
  });
}

/** Form tambah/ubah pengumuman evaluasi (UTS, UAS, Quiz) dengan konversi zona waktu lokal user. */
export function openExamForm(basePath, exam, tz, done) {
  const zone = tz || 'Asia/Jakarta';
  const localVal = exam?.examAt ? `${dateKey(exam.examAt, zone)}T${timeKey(exam.examAt, zone)}` : '';
  openSheet({
    title: exam ? 'Ubah info evaluasi' : 'Tambah info UTS / UAS / Quiz',
    submit: 'Simpan',
    body: `${segField({
      name: 'kind',
      text: 'Jenis evaluasi',
      value: exam?.kind ?? 'uts',
      options: [
        ['uts', 'UTS'],
        ['uas', 'UAS'],
        ['quiz', 'Quiz'],
      ],
    })}
${field({ name: 'title', text: 'Judul', value: exam?.title ?? '', max: 120, placeholder: 'UTS Teori Pertemuan 1–7' })}
<div class="form-row">${field({ name: 'examAt', text: 'Jadwal (opsional, tampil di kalender)', value: localVal, type: 'datetime-local', opt: true })}${field({ name: 'meetingNumber', text: 'Pertemuan ke- (opsional)', value: exam?.meetingNumber ? String(exam.meetingNumber) : '', type: 'number', opt: true, attrs: 'min="1" max="32"' })}</div>
${field({ name: 'location', text: 'Ruang / platform', value: exam?.location ?? '', max: 120, opt: true, placeholder: 'Lab 2 / E-Learning' })}
${field({ name: 'notes', text: 'Teknis & kisi-kisi', value: exam?.notes ?? '', max: 2000, rows: 4, opt: true, placeholder: 'Open book / materi bab 1–4' })}`,
    async onSubmit(form) {
      const at = fieldValue(form, 'examAt');
      const m = fieldValue(form, 'meetingNumber');
      const [dPart, tPart] = at ? at.split('T') : ['', ''];
      const body = {
        kind: form.querySelector('[name=kind]:checked').value,
        title: fieldValue(form, 'title'),
        meetingNumber: m ? Number(m) : null,
        examAt: dPart && tPart ? zonedToIso(dPart, tPart, zone) : null,
        location: fieldValue(form, 'location') || null,
        notes: fieldValue(form, 'notes') || null,
      };
      if (exam) await patch(`${basePath}/exams/${enc(exam.id)}`, body);
      else await post(`${basePath}/exams`, body);
      toast(exam ? 'Info evaluasi diperbarui.' : 'Info evaluasi ditambahkan.');
      done();
    },
  });
}

/** Form pengajuan izin / sakit mahasiswa dengan lampiran surat opsional (PDF/JPG/PNG). */
export function openLeaveForm(basePath, cls, done) {
  openSheet({
    title: 'Ajukan izin / sakit',
    submit: 'Kirim pengajuan',
    body: `${field({ name: 'meetingNumber', text: `Pertemuan ke- (1–${cls.totalMeetings})`, value: String(cls.currentMeeting ?? 1), type: 'number', attrs: `min="1" max="${cls.totalMeetings}"` })}
${segField({
  name: 'status',
  text: 'Jenis ketidakhadiran',
  value: 'izin',
  options: [
    ['izin', 'Izin'],
    ['sakit', 'Sakit'],
  ],
})}
${field({ name: 'reason', text: 'Alasan tertulis', max: 500, rows: 3, placeholder: 'Jelaskan alasan tidak dapat hadir' })}
<div class="field"><label for="leaveProofFile">Surat sakit / bukti izin <span class="opt">(opsional, PDF/JPG/PNG maks 5 MB)</span></label><input id="leaveProofFile" name="proof" type="file" accept=".pdf,image/jpeg,image/png,image/webp"></div>`,
    async onSubmit(form) {
      const res = await post(`${basePath}/student-attendance/leave`, {
        meetingNumber: Number(fieldValue(form, 'meetingNumber') || 1),
        status: form.querySelector('[name=status]:checked').value,
        reason: fieldValue(form, 'reason'),
      });
      const file = form.querySelector('#leaveProofFile')?.files?.[0];
      if (file && res?.record?.id) {
        await putFile(`${basePath}/student-attendance/${enc(res.record.id)}/proof`, file);
      }
      toast('Pengajuan izin/sakit dikirim ke PJ untuk diverifikasi.');
      done();
    },
  });
}

/** Pasang seluruh panel akademik (Silabus/Bobot, Ujian, Materi Pertemuan, Presensi & Izin) ke `container`. */
export function mountCourseAcademics(container, { basePath, cls, course, tz, onCourseChanged }) {
  let materials = [];
  let exams = [];
  let att = null;
  let calOverrides = [];
  let predictedLastDate = null;
  let selectedMeeting = cls.currentMeeting ?? 1;
  let uploadMeeting = cls.currentMeeting ?? 1;
  let loading = true;

  async function load() {
    loading = !att; // muat ulang setelah aksi tidak mengosongkan layar
    if (loading) draw();
    try {
      const [mRes, eRes, aRes, cRes] = await Promise.all([
        get(`${basePath}/materials`),
        get(`${basePath}/exams`),
        get(`${basePath}/student-attendance?meetingNumber=${selectedMeeting}`),
        get(`${basePath}/calendar-overrides`),
      ]);
      materials = mRes.materials ?? [];
      exams = eRes.exams ?? [];
      att = aRes;
      calOverrides = cRes.overrides ?? [];
      predictedLastDate = cRes.predictedLastDate ?? null;
    } catch (err) {
      toast(err.message, 5000);
    } finally {
      loading = false;
      draw();
    }
  }

  function syllabusHTML() {
    const can = course.canManage;
    const pdf = course.syllabus
      ? `<div class="row wrap"><a class="btn secondary sm" href="/api${basePath}/syllabus" download>${icon('file-down', 'i-sm')}${esc(course.syllabus.fileName)}</a>${can ? '<button type="button" class="btn ghost sm" data-syl-del>Hapus PDF</button>' : ''}</div>`
      : `<p class="small text-2">Belum ada PDF silabus yang diunggah.</p>`;
    const upBtn = can
      ? `<label class="btn secondary sm doc-pick">${icon('plus', 'i-sm')}<span>${course.syllabus ? 'Ganti PDF silabus' : 'Unggah PDF silabus'}</span><input type="file" accept=".pdf,application/pdf" data-syl-input></label>`
      : '';
    const w = course.weights;
    const weightsHTML = w
      ? `<div class="weights-grid"><div><b>${w.uts}%</b><small>UTS</small></div><div><b>${w.uas}%</b><small>UAS</small></div><div><b>${w.individual}%</b><small>Mandiri</small></div><div><b>${w.group}%</b><small>Kelompok</small></div></div>`
      : `<p class="small text-2">Bobot penilaian belum diatur.</p>`;
    return `<section class="card stack-sm"><div class="row wrap"><h3 class="grow">Silabus & Bobot Penilaian</h3>${can ? '<button type="button" class="btn ghost sm" data-course-cfg>Atur</button>' : ''}</div>${pdf}${upBtn}${weightsHTML}</section>`;
  }

  function examsHTML() {
    const can = course.canManage;
    const list = exams.length
      ? exams
          .map(
            (e) =>
              `<div class="doc-item stack-xs"><div class="row wrap"><span class="pill t-accent">${EXAM_LABEL[e.kind]}</span>${e.meetingNumber ? `<span class="pill t-info">P${e.meetingNumber}</span>` : ''}<b class="grow">${esc(e.title)}</b>${can ? `<button type="button" class="icon-btn" data-exam-edit="${esc(e.id)}" aria-label="Ubah evaluasi">${icon('pencil', 'i-sm')}</button><button type="button" class="icon-btn" data-exam-del="${esc(e.id)}" aria-label="Hapus evaluasi">${icon('trash-2', 'i-sm')}</button>` : ''}</div>${e.examAt || e.location ? `<p class="small text-2">${esc([e.examAt && formatDateTime(e.examAt, tz), e.location].filter(Boolean).join(' · '))}</p>` : ''}${e.notes ? `<p class="small pre">${esc(e.notes)}</p>` : ''}</div>`,
          )
          .join('')
      : '<p class="small text-2">Belum ada info UTS, UAS, atau Quiz dari PJ.</p>';
    return `<section class="card stack-sm"><div class="row wrap"><h3 class="grow">Info UTS, UAS & Quiz</h3>${can ? `<button type="button" class="btn secondary sm" data-exam-add>${icon('plus', 'i-sm')}Tambah info</button>` : ''}</div>${list}</section>`;
  }

  function materialsHTML() {
    const can = course.canManage;
    const opts = Array.from({ length: cls.totalMeetings ?? 16 }, (_, i) => i + 1)
      .map(
        (n) =>
          `<option value="${n}"${n === uploadMeeting ? ' selected' : ''}>Pertemuan ${n}${n === cls.currentMeeting ? ' (sekarang)' : ''}</option>`,
      )
      .join('');
    const groups = new Map();
    for (const m of materials) {
      const arr = groups.get(m.meetingNumber) ?? [];
      arr.push(m);
      groups.set(m.meetingNumber, arr);
    }
    const list = groups.size
      ? [...groups.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(
            ([num, items]) =>
              `<div class="stack-xs"><p class="small text-2"><b>Pertemuan ${num}</b></p><ul class="doc-list">${items
                .map(
                  (m) =>
                    `<li class="doc-item row"><a class="grow doc-link" href="${m.url ? esc(m.url) : `/api${basePath}/materials/${enc(m.id)}`}" ${m.url ? 'target="_blank" rel="noopener noreferrer"' : 'download'}>${icon(m.url ? 'link' : 'file-down', 'i-sm')}<span class="doc-name">${esc(m.title)}</span></a>${can ? `<button type="button" class="icon-btn" data-mat-del="${esc(m.id)}" aria-label="Hapus materi">${icon('trash-2', 'i-sm')}</button>` : ''}</li>`,
                )
                .join('')}</ul></div>`,
          )
          .join('')
      : '<p class="small text-2">Belum ada arsip materi pertemuan.</p>';
    const controls = can
      ? `<div class="row wrap"><select class="mat-select" data-mat-meeting aria-label="Pilih pertemuan untuk unggah">${opts}</select><label class="btn secondary sm doc-pick">${icon('plus', 'i-sm')}<span>Unggah berkas</span><input type="file" data-mat-file></label><button type="button" class="btn ghost sm" data-mat-link>${icon('link', 'i-sm')}Tautan</button></div>`
      : '';
    return `<section class="card stack-sm"><div class="row wrap"><h3 class="grow">Materi Pertemuan (1–${cls.currentMeeting ?? 1})</h3></div>${controls}${list}</section>`;
  }

  function attendanceHTML() {
    if (!att) return '';
    const mine = att.mine;
    const can = course.canManage;
    const myBar = `<div class="row wrap small"><span class="pill t-safe">Hadir ${mine.hadir}</span><span class="pill t-info">Izin ${mine.izin}</span><span class="pill t-today">Sakit ${mine.sakit}</span><span class="pill t-over">Alpha ${mine.alpha}</span>${mine.pending ? `<span class="pill t-done">Menunggu ${mine.pending}</span>` : ''}<span class="text-2">Sisa kuota absen: <b>${mine.absencesRemaining}</b>/${mine.maxAbsences}</span></div>`;
    const myRows = mine.records.length
      ? `<div class="stack-xs">${mine.records
          .map(
            (r) =>
              `<div class="doc-item row wrap small"><b>P${r.meetingNumber}</b><span class="pill ${ATT_TONE[r.status]}">${ATT_LABEL[r.status]}</span>${r.requestStatus ? `<span class="text-2">${REQ_LABEL[r.requestStatus]}</span>` : ''}${r.reason ? `<span class="grow text-2">${esc(r.reason)}</span>` : ''}${r.proofFileName ? `<a class="link small" href="/api${basePath}/student-attendance/${enc(r.id)}/proof" download>Lihat surat</a>` : ''}</div>`,
          )
          .join('')}</div>`
      : '';

    let pjSection = '';
    if (can && att.roster) {
      const pendingHTML = att.pendingRequests?.length
        ? `<div class="stack-xs"><p class="small"><b>Pengajuan izin/sakit menunggu verifikasi (${att.pendingRequests.length})</b></p>${att.pendingRequests
            .map(
              (r) =>
                `<div class="doc-item stack-xs"><div class="row wrap"><b>${esc(r.studentName)}</b><span class="pill ${ATT_TONE[r.status]}">P${r.meetingNumber} · ${ATT_LABEL[r.status]}</span>${r.proofFileName ? `<a class="link small" href="/api${basePath}/student-attendance/${enc(r.id)}/proof" download>Lihat surat</a>` : ''}</div>${r.reason ? `<p class="small text-2">${esc(r.reason)}</p>` : ''}<div class="row wrap"><button type="button" class="btn primary sm" data-leave-dec="approved" data-leave-id="${esc(r.id)}">Setujui</button><button type="button" class="btn ghost sm" data-leave-dec="rejected" data-leave-id="${esc(r.id)}">Tolak</button></div></div>`,
            )
            .join('')}</div>`
        : '';
      const mOpts = Array.from({ length: cls.totalMeetings ?? 16 }, (_, i) => i + 1)
        .map((n) => `<option value="${n}"${n === selectedMeeting ? ' selected' : ''}>Pertemuan ${n}</option>`)
        .join('');
      const rosterRows = att.roster
        .map((r) => {
          const cur = r.currentRecord?.status ?? '';
          const btns = ['hadir', 'izin', 'sakit', 'alpha']
            .map(
              (st) =>
                `<button type="button" class="att-btn" aria-pressed="${cur === st}" aria-label="${esc(`${ATT_LABEL[st]}: ${r.name}`)}" data-att-set="${st}" data-att-user="${esc(r.userId)}">${st[0].toUpperCase()}</button>`,
            )
            .join('');
          return `<div class="doc-item row wrap"><div class="grow att-who"><b>${esc(r.name)}</b><p class="small text-2">H:${r.hadir} I:${r.izin} S:${r.sakit} A:${r.alpha} · Sisa absen: <b>${r.absencesRemaining}</b></p></div><div class="row">${btns}</div></div>`;
        })
        .join('');
      pjSection = `<div class="stack-sm doc-panel">${pendingHTML}<div class="row wrap"><b class="grow small">Rekap & input presensi anggota</b><select class="mat-select" data-att-meeting aria-label="Pilih pertemuan presensi">${mOpts}</select></div><div class="stack-xs">${rosterRows}</div></div>`;
    }

    return `<section class="card stack-sm"><div class="row wrap"><h3 class="grow">Presensi & Pengajuan Izin</h3><button type="button" class="btn secondary sm" data-leave-open>Ajukan izin / sakit</button></div>${myBar}${myRows}${pjSection}</section>`;
  }

  function calendarCardHTML() {
    const can = course.canManage;
    const predText =
      cls.currentMeeting >= cls.totalMeetings
        ? 'Semua pertemuan semester ini sudah selesai (checkpoint mencapai total pertemuan).'
        : predictedLastDate
          ? `Prediksi pertemuan terakhir (P${cls.totalMeetings}): ${shortDateKey(predictedLastDate)}`
          : 'Jadwal mingguan belum diatur, sehingga pertemuan terakhir belum bisa diprediksi.';
    const list = calOverrides.length
      ? `<div class="stack-xs">${calOverrides
          .map(
            (o) =>
              `<div class="doc-item row wrap small"><b>${esc(shortDateKey(o.date))}</b><span class="pill ${OV_TONE[o.kind]}">${OV_LABEL[o.kind]}</span>${o.meetingNumber ? `<span class="text-2">P${o.meetingNumber}</span>` : ''}${o.note ? `<span class="grow text-2">${esc(o.note)}</span>` : '<span class="grow"></span>'}${can ? `<button type="button" class="icon-btn" data-ov-del="${esc(o.id)}" aria-label="Hapus perubahan">${icon('trash-2', 'i-sm')}</button>` : ''}</div>`,
          )
          .join('')}</div>`
      : '<p class="small text-2">Belum ada tanggal libur atau penyesuaian jadwal.</p>';
    return `<section class="card stack-sm"><div class="row wrap"><h3 class="grow">Kalender & Prediksi Pertemuan</h3>${can ? `<button type="button" class="btn secondary sm" data-ov-add>${icon('calendar', 'i-sm')}Atur libur / ujian</button>` : ''}</div><p class="small text-2">${esc(predText)}</p>${list}</section>`;
  }

  function draw() {
    if (loading) {
      container.innerHTML = '<p class="small text-2">Memuat silabus, materi, ujian, dan presensi…</p>';
      return;
    }
    container.innerHTML = `<div class="stack">${calendarCardHTML()}${syllabusHTML()}${examsHTML()}${materialsHTML()}${attendanceHTML()}</div>`;
  }

  container.addEventListener('change', async (e) => {
    const syl = e.target.closest('[data-syl-input]');
    if (syl && syl.files?.[0]) {
      const file = syl.files[0];
      syl.value = '';
      try {
        await putFile(`${basePath}/syllabus`, file);
        toast('PDF silabus diunggah.');
        onCourseChanged();
      } catch (err) {
        toast(err.message, 5000);
      }
      return;
    }
    const mm = e.target.closest('[data-mat-meeting]');
    if (mm) {
      uploadMeeting = Number(mm.value);
      return;
    }
    const mf = e.target.closest('[data-mat-file]');
    if (mf && mf.files?.[0]) {
      const file = mf.files[0];
      mf.value = '';
      try {
        await uploadFile(`${basePath}/materials/file?meetingNumber=${uploadMeeting}`, file);
        toast(`Materi pertemuan ${uploadMeeting} diunggah.`);
        await load();
      } catch (err) {
        toast(err.message, 5000);
      }
      return;
    }
    const am = e.target.closest('[data-att-meeting]');
    if (am) {
      selectedMeeting = Number(am.value);
      await load();
    }
  });

  container.addEventListener('click', async (e) => {
    const on = (a) => e.target.closest(`[data-${a}]`);
    if (on('course-cfg')) return openCourseSettingsForm(basePath, course, onCourseChanged);
    if (on('ov-add')) return openCalendarOverrideForm(basePath, null, load);
    const ovDel = on('ov-del');
    if (ovDel) {
      try {
        await remove(`${basePath}/calendar-overrides/${enc(ovDel.dataset.ovDel)}`);
        toast('Perubahan kalender dihapus.');
        await load();
      } catch (err) {
        toast(err.message, 5000);
      }
      return;
    }
    if (on('syl-del')) {
      try {
        await remove(`${basePath}/syllabus`);
        toast('PDF silabus dihapus.');
        onCourseChanged();
      } catch (err) {
        toast(err.message, 5000);
      }
      return;
    }
    if (on('exam-add')) return openExamForm(basePath, null, tz, load);
    const ee = on('exam-edit');
    if (ee) {
      const ex = exams.find((x) => x.id === ee.dataset.examEdit);
      if (ex) openExamForm(basePath, ex, tz, load);
      return;
    }
    const ed = on('exam-del');
    if (ed) {
      if (
        !(await confirmDialog({
          title: 'Hapus info evaluasi ini?',
          message: 'Data akan dihapus untuk semua anggota.',
        }))
      )
        return;
      try {
        await remove(`${basePath}/exams/${enc(ed.dataset.examDel)}`);
        toast('Info evaluasi dihapus.');
        await load();
      } catch (err) {
        toast(err.message, 5000);
      }
      return;
    }
    if (on('mat-link')) return openMaterialLinkForm(basePath, cls, load);
    const md = on('mat-del');
    if (md) {
      if (
        !(await confirmDialog({
          title: 'Hapus materi ini?',
          message: 'Berkas/tautan akan dihapus dari arsip.',
        }))
      )
        return;
      try {
        await remove(`${basePath}/materials/${enc(md.dataset.matDel)}`);
        toast('Materi dihapus.');
        await load();
      } catch (err) {
        toast(err.message, 5000);
      }
      return;
    }
    if (on('leave-open')) return openLeaveForm(basePath, cls, load);
    const ld = on('leave-dec');
    if (ld) {
      try {
        await patch(`${basePath}/student-attendance/${enc(ld.dataset.leaveId)}/verify`, {
          decision: ld.dataset.leaveDec,
        });
        toast(ld.dataset.leaveDec === 'approved' ? 'Izin/sakit disetujui.' : 'Pengajuan ditolak (Alpha).');
        await load();
      } catch (err) {
        toast(err.message, 5000);
      }
      return;
    }
    const as = on('att-set');
    if (as) {
      try {
        await put(`${basePath}/student-attendance`, {
          meetingNumber: selectedMeeting,
          userId: as.dataset.attUser,
          status: as.dataset.attSet,
        });
        await load();
      } catch (err) {
        toast(err.message, 5000);
      }
    }
  });

  load();
}
