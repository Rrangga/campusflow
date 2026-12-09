import { $, $$, initials, toast } from '../utils.js';
import { saveUser, state } from '../state.js';

export function setUserUI() {
  const { user } = state;
  const first = user.name.split(' ')[0];
  $('#welcomeName').textContent = first;
  $('#sideName').textContent = user.name;
  $('#topName').textContent = first;
  $('#profileNameHeading').textContent = user.name;
  $('#profileNimText').textContent = user.nim;
  $$('.avatar').forEach((a) => (a.textContent = initials(user.name)));
  $('.profile-avatar').textContent = initials(user.name);
  $('#profileName').value = user.name;
  $('#profileNim').value = user.nim;
}

export function initProfile() {
  $('#profileForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.user = { name: $('#profileName').value.trim(), nim: $('#profileNim').value.trim() };
    saveUser();
    setUserUI();
    toast('Profil berhasil disimpan.');
  });
}
