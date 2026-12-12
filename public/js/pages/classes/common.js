/** Potongan yang dipakai bersama halaman Kelas, Mata kuliah, dan Gabung. */
import { post } from '../../api.js';
import { fieldValue, showErrors } from '../../forms.js';
import { state } from '../../state.js';
import { field } from '../../ui/sheet.js';
import { formatClock } from '../../utils.js';

export const DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

/** Status kehadiran dosen: [label, nada pill]. */
export const ATTENDANCE = {
  hadir: ['Hadir', 't-safe'],
  terlambat: ['Terlambat', 't-soon'],
  tidak_hadir: ['Tidak hadir', 't-late'],
  online: ['Mengajar daring', 't-info'],
  diganti_tugas: ['Mengganti kuliah dengan tugas', 't-accent'],
};

export const campusLine = (c) => [c.university, c.studyProgram, c.term].filter(Boolean).join(' · ');
export const meetingText = (m) =>
  `${DAYS[m.dayOfWeek - 1]} ${formatClock(m.startTime)}–${formatClock(m.endTime)}${m.room ? ` · ${m.room}` : ''}`;

export const classUrl = (id, tab) => `#kelas-detail?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ''}`;
export const courseUrl = (classId, id) =>
  `#matkul?kelas=${encodeURIComponent(classId)}&id=${encodeURIComponent(id)}`;

/** Isian NIM, hanya bila akun belum punya (wajib untuk membuat atau bergabung ke kelas). */
export const nimField = () =>
  state.user.nim
    ? ''
    : field({ name: 'nim', text: 'NIM', max: 20, placeholder: '1217050001', attrs: 'inputmode="numeric"' });

/** Simpan NIM (dan tandai onboarding selesai) sebelum aksi kelas. false = isian belum benar. */
export async function saveNim(form) {
  const nim = state.user.nim ? '' : fieldValue(form, 'nim');
  if (!state.user.nim && !/^\d{6,20}$/.test(nim)) {
    showErrors(form, { nim: 'NIM harus berupa 6–20 digit angka' });
    return false;
  }
  if (nim || !state.user.onboarded) state.user = (await post('/me/onboarding', nim ? { nim } : {})).user;
  return true;
}

/** Salin teks; mengembalikan false bila browser menolak. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
