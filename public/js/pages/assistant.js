import { post } from '../api.js';
import { navigate } from '../router.js';
import { $, $$ } from '../utils.js';

/** Buat elemen dengan teks (selalu textContent: tidak ada HTML dari server/user). */
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

/** Satu kartu tanya-jawab; jawaban diisi setelah respons datang. */
function addEntry(question) {
  const card = el('article', 'card stack-sm qa');
  const answer = el('div', 'stack-sm');
  answer.append(el('p', 'text-2', 'Mencari jawaban…'));
  card.append(el('h3', null, question), answer);
  $('#chatMessages').prepend(card);
  return answer;
}

function renderReply(box, reply) {
  box.replaceChildren(el('p', null, reply.text));
  if (!reply.items?.length) return;
  const list = el('ul', 'qa-items');
  for (const item of reply.items) {
    const li = el('li');
    if (item.link) {
      const a = el('a', 'link', item.title);
      a.href = item.link;
      li.append(a);
    } else if (!item.detail && !item.badge) {
      // item tanpa detail = contoh pertanyaan → bisa diklik
      const b = el('button', 'link', item.title);
      b.type = 'button';
      b.dataset.ask = item.title;
      li.append(b);
    } else li.append(el('b', null, item.title));
    if (item.badge) li.append(el('span', 'pill t-info', item.badge));
    if (item.detail) li.append(el('small', null, item.detail));
    list.append(li);
  }
  box.append(list);
}

let busy = false;

async function ask(raw) {
  const q = raw.trim();
  if (!q || busy) return;
  busy = true;
  const input = $('#chatInput');
  input.value = '';
  const box = addEntry(q);
  try {
    const { reply } = await post('/assistant', { message: q.slice(0, 300) });
    renderReply(box, reply);
  } catch (err) {
    box.replaceChildren(
      el('p', 'field-error', err.message || 'Asisten sedang tidak bisa dihubungi. Coba lagi.'),
    );
  } finally {
    busy = false;
    input.focus();
  }
}

export function initAssistant() {
  $('#chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    ask($('#chatInput').value);
  });
  $$('[data-prompt]').forEach((b) =>
    b.addEventListener('click', () => {
      navigate('assistant');
      ask(b.dataset.prompt);
    }),
  );
  $('#chatMessages').addEventListener('click', (e) => {
    const q = e.target.closest('[data-ask]');
    if (q) ask(q.dataset.ask);
  });
}
