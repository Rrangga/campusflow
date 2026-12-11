import { $, $$, initials } from './utils.js';

const dash = (v) => (v === null || v === undefined || v === '' ? '—' : String(v));

/** Tampilkan data user di seluruh UI (selalu lewat textContent). */
export function renderUser(user) {
  if (!user) return;
  const first = user.name.split(/\s+/)[0] || user.name;
  $$('[data-user-initials]').forEach((el) => (el.textContent = initials(user.name)));
  $$('[data-user-first]').forEach((el) => (el.textContent = first));
  const welcome = $('#welcomeName');
  if (welcome) welcome.textContent = first;
  $('#sideName').textContent = user.name;
  $('#profileNameHeading').textContent = user.name;
  $('#profileSubtitle').textContent = user.studyProgram ? `Mahasiswa ${user.studyProgram}` : 'Mahasiswa';
  $('#profileNimText').textContent = dash(user.nim);
  $('#profileStudyText').textContent = dash(user.studyProgram);
  $('#profileFacultyText').textContent = dash(user.faculty);
  $('#profileUniversityText').textContent = dash(user.university);
  $('#profileSemesterText').textContent = user.semester ? `Semester ${user.semester}` : '—';
  $('#profileClassText').textContent = dash(user.classGroup);
  const admin = user.role === 'admin';
  $('#sideRole').textContent = admin ? 'Admin' : 'Mahasiswa';
  $('#profileRoleTag').textContent = admin ? 'Admin' : 'Mahasiswa Aktif';
  $$('.admin-only').forEach((el) => (el.hidden = !admin));
  $('#profileEmailText').textContent = dash(user.email);
}
