/** Chat asisten AI: jawaban dialirkan (SSE), mode Cepat/Teliti, kuota poin, riwayat, dan feedback. */
import { get, post, postStream, remove } from '../api.js';
import { aiModes, state } from '../state.js';
import { confirmDialog } from '../ui/confirm.js';
import { errorHTML, loadingHTML } from '../ui/feedback.js';
import { icon } from '../ui/icon.js';
import { markdown } from '../ui/markdown.js';
import { closeModal, openModal } from '../ui/overlay.js';
import { $, esc, formatDateTime, on, toast } from '../utils.js';

const MODE_KEY = 'cf_ai_mode';
const COST = { fast: 1, deep: 3 };
const LABEL = { fast: 'Cepat', deep: 'Teliti' };
const BLOCKING = new Set(['AI_QUOTA', 'AI_FREE_QUOTA', 'AI_BUDGET', 'AI_DISABLED']);
const INTERRUPTED = '(jawaban terputus)';
const STARTERS = [
  ['Pilih tugas (@)', '@'],
  ['Jelaskan konsep', 'Jelaskan konsep '],
  ['Pecah tugas jadi langkah', 'Bantu pecah tugas ini jadi langkah kecil: '],
  ['Cek jawabanku', 'Cek jawabanku dan beri masukan:\n'],
];

const blank = () => ({ id: null, task: null, messages: [] });
let chat = blank();
let list = [];
let activeTasks = [];
let mention = null; // { start, end, items, active }
let quota = null;
let running = null; // AbortController saat jawaban sedang mengalir
let notice = null; // { title, message } di bawah percakapan
let built = false;
let loadSeq = 0;

const log = () => $('#aiLog');
const input = () => $('#aiInput');
const mode = () => $('#aiForm [name=mode]:checked').value;
const left = () => (quota ? quota.limitPoints - quota.usedPoints : 0);
const visible = () => $('#page-assistant').classList.contains('active-page');
/** Alamat mengikuti percakapan, kecuali user sudah pindah halaman saat jawaban masih mengalir. */
const setHash = () => {
  if (visible()) history.replaceState(null, '', chat.id ? `#assistant?c=${chat.id}` : '#assistant');
};

// ---------- Tampilan ----------

function build() {
  const modes = aiModes();
  const saved = localStorage.getItem(MODE_KEY);
  const initial = modes.includes(saved) ? saved : modes[0];
  const seg = modes
    .map(
      (v) =>
        `<label><input type="radio" name="mode" value="${v}"${v === initial ? ' checked' : ''}>${LABEL[v]}</label>`,
    )
    .join('');
  $('#aiChat').innerHTML =
    `<aside class="chat-side" aria-labelledby="hHistory"><div class="sec-head"><h2 id="hHistory">Riwayat</h2></div><div data-history></div></aside>
<div class="chat-main"><div class="row chat-bar"><h2 class="grow" id="aiTitle"></h2><button type="button" class="btn ghost sm chat-history" data-open-history>Riwayat</button><button type="button" class="btn secondary sm" data-new>${icon('plus', 'i-sm')}Baru</button></div>
<div id="aiLog" class="chat-log"></div><p id="aiLive" class="sr-only" aria-live="polite"></p>
<form id="aiForm" class="composer"><div id="aiTask" class="row small" hidden></div><div id="aiMention" class="mention-pop" role="listbox" aria-label="Pilih tugas" hidden></div>
<div class="composer-box"><label for="aiInput" class="sr-only">Pesan untuk asisten</label><textarea id="aiInput" name="message" rows="1" maxlength="2000" placeholder="Tanya materi, atau ketik @ untuk pilih tugas"></textarea><button type="submit" class="icon-btn send" id="aiSend"></button></div>
<div class="row wrap"><div class="seg" role="radiogroup" aria-label="Mode jawaban">${seg}</div><span class="small text-2 grow" id="aiQuota"></span></div>
<p class="caption text-2">Asisten AI bisa keliru. Cek ulang hal penting ke dosen, slide, atau buku.</p></form></div>`;
  bind();
  built = true;
}

function messageHTML(m) {
  if (m.role === 'user') return `<div class="msg me"><p class="pre">${esc(m.content)}</p></div>`;
  if (!m.content)
    return '<div class="msg"><p class="row text-2"><span class="spin"></span>Sedang menyusun jawaban…</p></div>';
  const vote = (value, name, label) =>
    `<button type="button" class="icon-btn" data-vote="${value}" data-id="${esc(m.id)}" aria-pressed="${m.feedback === value}" aria-label="${label}">${icon(name, 'i-sm')}</button>`;
  const tools = m.streaming
    ? ''
    : `<div class="row msg-tools"><button type="button" class="icon-btn" data-copy-msg="${esc(m.id)}" aria-label="Salin jawaban">${icon('copy', 'i-sm')}</button>${vote(1, 'thumbs-up', 'Jawaban membantu')}${vote(-1, 'thumbs-down', 'Jawaban kurang tepat')}</div>`;
  return `<div class="msg"><div class="md">${markdown(m.content)}</div>${tools}</div>`;
}

function emptyChat() {
  const chips = STARTERS.map(
    ([label, text]) =>
      `<button type="button" class="chip round" data-start="${esc(text)}">${esc(label)}</button>`,
  ).join('');
  return `<div class="empty">${icon('star4', 'i-sm')}<strong>Mau belajar apa hari ini?</strong><p>Aku bantu memahami materi, memecah tugas, dan mengecek jawabanmu. Bukan untuk mengerjakan tugas seutuhnya.</p><div class="choices">${chips}</div></div>`;
}

function draw() {
  log().innerHTML =
    (chat.messages.length ? chat.messages.map(messageHTML).join('') : emptyChat()) +
    (notice
      ? `<div class="alert error" role="alert"><div><b>${esc(notice.title)}</b><p>${esc(notice.message)}</p></div></div>`
      : '');
  $('#aiTitle').textContent = chat.messages.length
    ? (list.find((c) => c.id === chat.id)?.title ?? chat.messages[0].content.slice(0, 60))
    : 'Percakapan baru';
  drawComposer();
}

function drawComposer() {
  const box = $('#aiTask');
  box.hidden = !chat.task;
  if (chat.task)
    box.innerHTML = `${icon('list', 'i-sm')}<span class="grow">Tentang tugas: <b>${esc(chat.task.title)}</b> <span class="text-2">· ${esc(chat.task.course)}</span></span>${chat.id ? '' : `<button type="button" class="icon-btn" data-drop-task aria-label="Lepas tugas dari percakapan">${icon('x', 'i-sm')}</button>`}`;
  const out = quota && left() < COST[aiModes()[0]];
  $('#aiQuota').textContent = !quota
    ? ''
    : out
      ? 'Kuota hari ini habis, reset pukul 00.00 WIB'
      : `Sisa ${left()} dari ${quota.limitPoints} poin · ${COST[mode()]} poin per pesan`;
  input().disabled = Boolean(out && !running);
  const send = $('#aiSend');
  send.innerHTML = icon(running ? 'stop' : 'send');
  send.setAttribute('aria-label', running ? 'Hentikan jawaban' : 'Kirim');
  send.disabled = !running && (out || !input().value.trim());
}

function grow() {
  const el = input();
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
}

function setInput(text) {
  input().value = text;
  grow();
  drawComposer();
}

const nearBottom = () => innerHeight + scrollY >= document.documentElement.scrollHeight - 160;
const toBottom = () => visible() && scrollTo(0, document.documentElement.scrollHeight);
const stop = () => {
  running?.abort();
  running = null;
};

let frame = 0;
/** Gambar ulang hanya jawaban yang sedang mengalir, paling banyak sekali per frame. */
function drawStreaming() {
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    const last = chat.messages.at(-1);
    const el = log().lastElementChild;
    if (!running || !last?.streaming || !el?.classList.contains('msg')) return;
    const follow = nearBottom();
    el.outerHTML = messageHTML(last);
    if (follow) toBottom();
  });
}

// ---------- Riwayat ----------

function historyHTML() {
  if (!list.length) return '<p class="small text-2">Belum ada percakapan.</p>';
  return `<ul class="chat-list">${list
    .map(
      (c) =>
        `<li class="row"><button type="button" class="grow" data-conv="${esc(c.id)}"${c.id === chat.id ? ' aria-current="true"' : ''}><b>${esc(c.title)}</b><small>${esc(formatDateTime(c.updatedAt, state.user?.timezone))}</small></button><button type="button" class="icon-btn" data-conv-delete="${esc(c.id)}" aria-label="${esc(`Hapus percakapan ${c.title}`)}">${icon('trash-2', 'i-sm')}</button></li>`,
    )
    .join('')}</ul>`;
}

const drawHistory = () =>
  document.querySelectorAll('[data-history]').forEach((el) => (el.innerHTML = historyHTML()));

async function refreshList() {
  try {
    list = (await get('/ai/conversations')).conversations;
    drawHistory();
  } catch {
    /* riwayat bukan bagian utama; chat tetap bisa dipakai */
  }
}

async function refreshActiveTasks() {
  try {
    activeTasks = (await get('/tasks?status=active')).tasks ?? [];
  } catch {
    /* daftar tugas untuk @ opsional */
  }
}

function closeMention() {
  mention = null;
  const pop = $('#aiMention');
  if (pop) {
    pop.hidden = true;
    pop.innerHTML = '';
  }
}

function drawMention() {
  const pop = $('#aiMention');
  if (!pop) return;
  if (!mention) {
    pop.hidden = true;
    pop.innerHTML = '';
    return;
  }
  pop.hidden = false;
  if (!mention.items.length) {
    pop.innerHTML = '<p class="small text-2 mention-empty">Tidak ada tugas aktif yang cocok.</p>';
    return;
  }
  pop.innerHTML = mention.items
    .map(
      (t, idx) =>
        `<button type="button" class="mention-item" role="option" aria-selected="${idx === mention.active}" data-mention-pick="${esc(t.id)}"><span class="mention-course">${esc(t.course)}</span><b>${esc(t.title)}</b></button>`,
    )
    .join('');
}

function updateMention() {
  const el = input();
  const pos = el.selectionStart ?? el.value.length;
  const before = el.value.slice(0, pos);
  const m = /(?:^|\s)@([^\n@]{0,40})$/.exec(before);
  if (!m) return closeMention();
  const q = m[1].trim().toLowerCase();
  const start = pos - m[1].length - 1;
  const items = activeTasks
    .filter((t) => !q || t.course.toLowerCase().includes(q) || t.title.toLowerCase().includes(q))
    .slice(0, 8);
  mention = { start, end: pos, items, active: 0 };
  drawMention();
}

function pickMention(task) {
  if (!task || !mention) return;
  const el = input();
  const label = `@${task.course}: ${task.title} `;
  const next = el.value.slice(0, mention.start) + label + el.value.slice(mention.end);
  chat.task = task;
  closeMention();
  setInput(next);
  const caret = mention ? next.length : el.value.indexOf(label) + label.length;
  el.setSelectionRange(caret, caret);
  el.focus();
}

async function refreshQuota() {
  try {
    quota = await get('/ai/quota');
  } catch {
    quota = null;
  }
  drawComposer();
}

function reset(task = null) {
  stop();
  loadSeq++;
  chat = { ...blank(), task };
  notice = null;
  setHash();
  draw();
  drawHistory();
}

async function openConversation(id) {
  if (id === chat.id) return;
  stop();
  const seq = ++loadSeq;
  chat = { ...blank(), id };
  notice = null;
  log().innerHTML = loadingHTML('Memuat percakapan…');
  try {
    const { conversation: c } = await get(`/ai/conversations/${encodeURIComponent(id)}`);
    const task = c.taskId
      ? await get(`/tasks/${encodeURIComponent(c.taskId)}`).then(
          (r) => r.task,
          () => null,
        )
      : null;
    if (seq !== loadSeq) return;
    chat = { id: c.id, task, messages: c.messages };
    setHash();
    draw();
    drawHistory();
    toBottom();
  } catch (err) {
    if (seq !== loadSeq) return;
    chat = blank();
    setHash();
    draw();
    log().innerHTML = errorHTML(err.message, 'Percakapan tidak bisa dibuka');
  }
}

async function deleteConversation(id) {
  const ok = await confirmDialog({
    title: 'Hapus percakapan ini?',
    message: 'Semua pesannya dihapus permanen.',
    confirmLabel: 'Hapus',
  });
  if (!ok) return;
  try {
    await remove(`/ai/conversations/${encodeURIComponent(id)}`);
    list = list.filter((c) => c.id !== id);
    if (chat.id === id) reset();
    else drawHistory();
    toast('Percakapan dihapus.');
  } catch (err) {
    toast(err.message);
  }
}

// ---------- Kirim ----------

async function send(text) {
  const current = chat;
  const wasNew = !current.id;
  const answer = { role: 'assistant', id: null, content: '', streaming: true };
  current.messages.push({ role: 'user', content: text }, answer);
  notice = null;
  const controller = new AbortController();
  running = controller;
  setInput('');
  draw();
  toBottom();
  let failure = null;
  let finished = false;
  try {
    await postStream(
      '/ai/chat',
      {
        message: text,
        mode: mode(),
        ...(current.id ? { conversationId: current.id } : {}),
        ...(current.task ? { taskId: current.task.id } : {}),
      },
      {
        signal: controller.signal,
        onEvent(event, data) {
          if (event === 'meta') {
            answer.id = data.messageId;
            current.id = data.conversationId;
            if (chat === current) setHash();
          } else if (event === 'delta') {
            answer.content += data.text;
            if (chat === current) drawStreaming();
          } else if (event === 'done') {
            finished = true;
            if (quota) quota.usedPoints = quota.limitPoints - data.remainingPoints;
          } else if (event === 'error') failure = data;
        },
      },
    );
    if (!finished && !failure) failure = { code: 'NETWORK', message: 'Koneksi terputus. Coba kirim lagi.' };
  } catch (err) {
    if (err?.name !== 'AbortError') failure = err;
  }
  answer.streaming = false;
  if (running === controller) running = null;
  if (!finished && answer.content && !answer.content.endsWith(INTERRUPTED))
    answer.content += `\n\n${INTERRUPTED}`;
  if (!answer.content) {
    current.messages.pop();
    if (failure) {
      // Server membuang pertanyaan yang gagal total, jadi kembalikan ke kotak isian.
      current.messages.pop();
      if (wasNew) current.id = null;
    }
  }
  if (chat !== current) return refreshList();
  if (failure) {
    notice = {
      title: BLOCKING.has(failure.code) ? 'Asisten belum bisa dipakai' : 'Jawaban gagal dimuat',
      message: failure.message,
    };
    if (!answer.content) setInput(text);
  } else if (finished) $('#aiLive').textContent = `Jawaban asisten: ${answer.content}`;
  setHash();
  const follow = nearBottom();
  draw();
  if (follow) toBottom();
  await Promise.all([refreshList(), finished ? null : refreshQuota()]);
  if (chat === current && visible() && matchMedia('(pointer: fine)').matches)
    input().focus({ preventScroll: true });
}

async function vote(btn) {
  const m = chat.messages.find((x) => x.id === btn.dataset.id);
  const value = Number(btn.dataset.vote);
  if (!m || m.feedback === value) return;
  try {
    await post(`/ai/messages/${encodeURIComponent(m.id)}/feedback`, { value });
    m.feedback = value;
    for (const b of btn.parentElement.querySelectorAll('[data-vote]'))
      b.setAttribute('aria-pressed', String(b === btn));
    toast('Terima kasih atas masukannya.');
  } catch (err) {
    toast(err.message);
  }
}

async function copy(id) {
  const m = chat.messages.find((x) => x.id === id);
  try {
    await navigator.clipboard.writeText(m.content);
    toast('Jawaban disalin.');
  } catch {
    toast('Browser menolak menyalin. Pilih teksnya lalu salin manual.');
  }
}

/** Klik di daftar riwayat, baik di samping (desktop) maupun di drawer (HP). */
function onHistoryClick(e) {
  const del = e.target.closest('[data-conv-delete]');
  if (del) return deleteConversation(del.dataset.convDelete);
  const open = e.target.closest('[data-conv]');
  if (!open) return;
  closeModal($('#sheet'));
  openConversation(open.dataset.conv);
}

function openHistory() {
  $('#sheetTitle').textContent = 'Riwayat percakapan';
  const box = document.createElement('div');
  box.dataset.history = '';
  box.innerHTML = historyHTML();
  box.addEventListener('click', onHistoryClick);
  $('#sheetBody').replaceChildren(box);
  openModal($('#sheet'));
}

function bind() {
  const root = $('#aiChat');
  root.addEventListener('click', (e) => {
    const at = (attr) => e.target.closest(`[data-${attr}]`);
    if (at('history')) return onHistoryClick(e);
    if (at('open-history')) return openHistory();
    if (at('new')) {
      reset();
      return input().focus();
    }
    if (at('drop-task')) {
      chat.task = null;
      return drawComposer();
    }
    const start = at('start');
    if (start) {
      setInput(start.dataset.start);
      input().focus();
      updateMention();
      return;
    }
    const pick = at('mention-pick');
    if (pick) {
      const task = activeTasks.find((t) => t.id === pick.dataset.mentionPick);
      if (task) pickMention(task);
      return;
    }
    const v = at('vote');
    if (v) return vote(v);
    const c = at('copy-msg');
    if (c) copy(c.dataset.copyMsg);
  });
  $('#aiForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (running) return running.abort();
    const text = input().value.trim();
    if (text && !$('#aiSend').disabled) send(text);
  });
  $('#aiForm').addEventListener('change', (e) => {
    if (e.target.name !== 'mode') return;
    localStorage.setItem(MODE_KEY, e.target.value);
    drawComposer();
  });
  input().addEventListener('input', () => {
    grow();
    drawComposer();
    updateMention();
  });
  // Enter mengirim di perangkat dengan keyboard; di HP Enter tetap baris baru.
  input().addEventListener('keydown', (e) => {
    if (mention && mention.items.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        mention.active = (mention.active + 1) % mention.items.length;
        return drawMention();
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        mention.active = (mention.active - 1 + mention.items.length) % mention.items.length;
        return drawMention();
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        return pickMention(mention.items[mention.active]);
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        return closeMention();
      }
    }
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !matchMedia('(pointer: fine)').matches) return;
    e.preventDefault();
    if (!running) $('#aiForm').requestSubmit();
  });
}

/** Parameter: `c` = percakapan lama, `task` = tugas yang ditanyakan (tombol Tanya AI). */
export async function renderChat(params) {
  if (!built) build();
  const taskId = params.get('task');
  const id = params.get('c');
  refreshQuota();
  refreshList();
  refreshActiveTasks();
  if (taskId && chat.task?.id !== taskId) {
    reset();
    try {
      const { task } = await get(`/tasks/${encodeURIComponent(taskId)}`);
      chat.task = task;
    } catch (err) {
      toast(err.message);
    }
  } else if (id && id !== chat.id) return openConversation(id);
  draw();
}

on('tasks:changed', () => {
  if (built) refreshActiveTasks();
});

on('session:ended', () => {
  stop();
  chat = blank();
  list = [];
  activeTasks = [];
  closeMention();
  quota = notice = null;
  if (built) setInput('');
});
