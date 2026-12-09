/**
 * Popup formulir responden untuk mahasiswa (SPRINT_ADMIN §1, §4).
 * - Menghitung detik pemakaian aktif (hanya saat tab terlihat), disimpan di localStorage
 *   `cf_survey_active_{userId}_{surveyId}` agar bertahan saat reload / pindah halaman.
 * - Setelah >= delaySeconds dan tidak ada modal lain terbuka → popup + `action: 'shown'`.
 * - Nanti saja → snooze 24 jam + penghitung direset; Jangan tampilkan lagi → dismiss.
 * - Akses ulang dari Profil → "Formulir responden" selama belum mengisi.
 */
import { ApiError, get, post } from './api.js';
import { state } from './state.js';
import { openSurveyModal } from './survey-form.js';
import { $, on, toast } from './utils.js';

const RECHECK_MS = 10 * 60 * 1000;
let survey = null;
let prompt = null;
let timer = null;
let lastCheck = 0;
let open = false;

const key = () => `cf_survey_active_${state.user?.id}_${survey?.id}`;
const readCount = () => Number(localStorage.getItem(key())) || 0;
const writeCount = (n) => localStorage.setItem(key(), String(n));
const clearCount = () => localStorage.removeItem(key());

function stopTimer() {
  clearInterval(timer);
  timer = null;
}

function otherModalOpen() {
  return Boolean(document.querySelector('.modal:not(.hidden)'));
}

function syncProfileLink() {
  const btn = $('#openSurveyBtn');
  if (btn) btn.hidden = !(survey && prompt?.canRespond);
}

function tick() {
  if (!survey || !prompt?.eligible || open) return stopTimer();
  if (document.visibilityState !== 'visible') return;
  const n = readCount() + 1;
  writeCount(n);
  if (n >= prompt.delaySeconds && !otherModalOpen() && !$('#app').classList.contains('hidden')) {
    stopTimer();
    showPopup(false);
  }
}

function startTimer() {
  stopTimer();
  if (survey && prompt?.eligible) timer = setInterval(tick, 1000);
}

/** Ambil formulir aktif + status popup, lalu mulai menghitung bila eligible. */
export async function refreshSurveyPrompt() {
  if (!state.user) return;
  lastCheck = Date.now();
  try {
    const res = await get('/survey/active');
    survey = res.survey;
    prompt = res.prompt;
  } catch {
    survey = null;
    prompt = null;
  }
  syncProfileLink();
  if (!open) startTimer();
}

async function sendAction(action) {
  if (!survey) return;
  try {
    const res = await post(`/survey/${encodeURIComponent(survey.id)}/prompt`, { action });
    prompt = res.prompt;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      survey = null;
      prompt = null;
    }
  }
  syncProfileLink();
}

function snooze() {
  clearCount();
  return sendAction('snooze');
}

function showPopup(fromProfile) {
  if (!survey) return;
  open = true;
  const s = survey;
  sendAction('shown');
  openSurveyModal(s, {
    startAtForm: fromProfile,
    onSnooze: () => {
      snooze();
      toast('Baik, formulir akan ditawarkan lagi besok.');
    },
    onDismiss: () => {
      clearCount();
      sendAction('dismiss');
      toast('Popup tidak akan muncul lagi. Kamu masih bisa mengisi dari Profil.');
    },
    onSubmit: async (body) => {
      try {
        await post(`/survey/${encodeURIComponent(s.id)}/responses`, body);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'ALREADY_RESPONDED') {
          prompt = { ...prompt, eligible: false, canRespond: false, status: 'completed' };
          syncProfileLink();
        }
        throw err;
      }
      clearCount();
      prompt = { ...prompt, eligible: false, canRespond: false, status: 'completed' };
      syncProfileLink();
    },
    // Ditutup lewat ×/Esc/latar tanpa memilih → diperlakukan sebagai "Nanti saja".
    onClose: (acted) => {
      open = false;
      if (!acted) snooze();
      else startTimer();
    },
  });
}

export function initSurveyPrompt() {
  const links = document.querySelector('#page-profile .profile-links');
  if (links && !$('#openSurveyBtn')) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'openSurveyBtn';
    btn.className = 'text-button survey-link';
    btn.hidden = true;
    btn.textContent = 'Formulir responden →';
    links.prepend(btn);
  }
  $('#openSurveyBtn')?.addEventListener('click', () => {
    if (!survey || !prompt?.canRespond) return toast('Tidak ada formulir yang perlu diisi.');
    stopTimer();
    showPopup(true);
  });
  on('session:started', refreshSurveyPrompt);
  on('session:ended', () => {
    stopTimer();
    survey = null;
    prompt = null;
    open = false;
    syncProfileLink();
  });
  // Cek ulang sesekali (mis. snooze 24 jam habis saat tab dibiarkan terbuka, formulir baru diaktifkan).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.user && !open && Date.now() - lastCheck > RECHECK_MS)
      refreshSurveyPrompt();
  });
}
