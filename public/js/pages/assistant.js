import { $, $$, esc, fmt } from '../utils.js';
import { news, state } from '../legacy-store.js';
import { deadline } from '../tasks-ui.js';
import { showPage } from '../router.js';

function assistantReply(q) {
  const s = q.toLowerCase();
  if (s.includes('deadline') || s.includes('tugas')) {
    const a = state.tasks.filter((t) => t.status !== 'done').sort((x, y) => x.date.localeCompare(y.date));
    return a.length
      ? 'Berikut tugas aktifmu:<br>' +
          a
            .slice(0, 4)
            .map((t) => `• <b>${esc(t.title)}</b> — ${fmt(t.date)} (${deadline(t)[0]})`)
            .join('<br>')
      : 'Saat ini tidak ada tugas aktif. Kamu bisa menambahkan tugas melalui menu Tugas.';
  }
  if (s.includes('jadwal') || s.includes('kuliah'))
    return 'Jadwal kuliah contoh hari ini:<br>• 08.00–09.40 — Kecerdasan Buatan, Gedung A Ruang 204.<br>• 10.00–11.40 — Sistem Terdistribusi, Gedung B Ruang 301.<br><small>Periksa kembali jadwal resmi dari program studi.</small>';
  if (s.includes('pengumuman') || s.includes('ringkas') || s.includes('beasiswa'))
    return news
      .slice(0, 3)
      .map((n) => `<b>${esc(n.category)}: ${esc(n.title)}</b><br>${esc(n.desc)}`)
      .join('<br><br>');
  if (s.includes('halo') || s.includes('hai'))
    return 'Halo! Senang bisa membantu. Kamu bisa bertanya tentang deadline, jadwal kuliah, atau pengumuman kampus.';
  return 'Saya bisa membantu mencari ringkasan tugas, deadline terdekat, jadwal kuliah, dan pengumuman contoh yang tersedia di prototype ini. Coba tanyakan: “Apa deadline tugas terdekat saya?”';
}

function sendChat(q) {
  if (!q.trim()) return;
  const box = $('#chatMessages');
  box.insertAdjacentHTML(
    'beforeend',
    `<div class="message user-message"><div class="bubble">${esc(q)}<small> · sekarang</small></div></div>`,
  );
  $('#chatInput').value = '';
  box.scrollTop = box.scrollHeight;
  setTimeout(() => {
    box.insertAdjacentHTML(
      'beforeend',
      `<div class="message assistant-message"><div class="message-avatar">✦</div><div class="bubble">${assistantReply(q)}<small>Asisten · simulasi</small></div></div>`,
    );
    box.scrollTop = box.scrollHeight;
  }, 450);
}

export function initAssistant() {
  $('#chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    sendChat($('#chatInput').value);
  });
  $$('[data-prompt]').forEach((b) =>
    b.addEventListener('click', () => {
      showPage('assistant');
      sendChat(b.dataset.prompt);
    }),
  );
}
