import { post } from '../api.js';
import { showPage } from '../router.js';
import { $, $$ } from '../utils.js';

/** Buat elemen dengan teks (selalu textContent — tidak ada HTML dari server/user). */
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

function nowLabel() {
  return new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function scrollDown() {
  const box = $('#chatMessages');
  box.scrollTop = box.scrollHeight;
}

function addUserMessage(text) {
  const msg = el('div', 'message user-message');
  const bubble = el('div', 'bubble');
  bubble.append(el('span', null, text), el('small', null, ` · ${nowLabel()}`));
  msg.append(bubble);
  $('#chatMessages').append(msg);
  scrollDown();
}

/** Bubble asisten; kembalikan elemen bubble agar bisa diisi setelah respons datang. */
function addAssistantBubble() {
  const msg = el('div', 'message assistant-message');
  const avatar = el('div', 'message-avatar', '✦');
  avatar.setAttribute('aria-hidden', 'true');
  const bubble = el('div', 'bubble');
  bubble.append(el('span', 'typing', 'Sedang mencari…'));
  msg.append(avatar, bubble);
  $('#chatMessages').append(msg);
  scrollDown();
  return bubble;
}

function renderReply(bubble, reply) {
  bubble.replaceChildren(el('p', 'reply-text', reply.text));
  if (reply.items?.length) {
    const list = el('ul', 'reply-items');
    for (const item of reply.items) {
      const li = el('li');
      const head = el('div', 'reply-item-head');
      if (item.link) {
        const a = el('a', null, item.title);
        a.href = item.link;
        head.append(a);
      } else if (!item.detail && !item.badge) {
        // item tanpa detail = contoh pertanyaan → tombol yang bisa diklik
        const b = el('button', 'reply-suggestion', item.title);
        b.type = 'button';
        b.dataset.ask = item.title;
        head.append(b);
      } else head.append(el('b', null, item.title));
      if (item.badge) head.append(el('span', 'soft-tag', item.badge));
      li.append(head);
      if (item.detail) li.append(el('small', null, item.detail));
      list.append(li);
    }
    bubble.append(list);
  }
  bubble.append(el('small', null, `Asisten berbasis aturan · ${nowLabel()}`));
}

let busy = false;

async function sendChat(raw) {
  const q = raw.trim();
  if (!q || busy) return;
  busy = true;
  const input = $('#chatInput');
  input.value = '';
  addUserMessage(q);
  const bubble = addAssistantBubble();
  try {
    const { reply } = await post('/assistant', { message: q.slice(0, 300) });
    renderReply(bubble, reply);
  } catch (err) {
    bubble.replaceChildren(
      el('p', 'reply-error', err.message || 'Asisten sedang tidak bisa dihubungi. Coba lagi.'),
    );
  } finally {
    busy = false;
    scrollDown();
    input.focus();
  }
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
  $('#chatMessages').addEventListener('click', (e) => {
    const ask = e.target.closest('[data-ask]');
    if (ask) sendChat(ask.dataset.ask);
  });
}
