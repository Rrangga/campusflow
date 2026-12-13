import { $, $$, initials } from './utils.js';

/** Tampilkan data user di seluruh UI (selalu lewat textContent / DOM aman). */
export function renderUser(user) {
  if (!user) return;
  const first = user.name.split(/\s+/)[0] || user.name;
  $$('[data-user-initials]').forEach((el) => {
    if (user.avatarUrl) {
      const img = document.createElement('img');
      img.src = user.avatarUrl;
      img.alt = '';
      img.className = 'avatar-img';
      el.replaceChildren(img);
    } else {
      el.textContent = initials(user.name);
    }
  });
  $$('[data-user-first]').forEach((el) => (el.textContent = first));
  const welcome = $('#welcomeName');
  if (welcome) welcome.textContent = first;
  $('#sideName').textContent = user.name;
  $('#profileName').textContent = user.name;
  $('#profileSub').textContent = [
    user.email,
    user.nim && `NIM ${user.nim}`,
    user.classGroup,
    user.whatsapp && `WA +${user.whatsapp}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const researcher = user.role === 'admin';
  $('#sideRole').textContent = researcher ? 'Peneliti' : 'Mahasiswa';
  $('#profileRole').textContent = researcher ? 'Peneliti' : 'Mahasiswa';
  $$('.admin-only').forEach((el) => (el.hidden = !researcher));
  const delAvatar = $('#deleteAvatarBtn');
  if (delAvatar) delAvatar.hidden = !user.avatarUrl;
}
