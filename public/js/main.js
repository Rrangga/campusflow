import { $, $$ } from './utils.js';
import { state, saveUser } from './state.js';
import { onPage, showPage } from './router.js';
import { renderDashboard } from './pages/dashboard.js';
import { initTasks, renderTasks } from './pages/tasks.js';
import { initCalendar, renderCalendar } from './pages/calendar.js';
import { initInformation, renderNews } from './pages/information.js';
import { initProfile, setUserUI } from './pages/profile.js';
import { initAssistant } from './pages/assistant.js';

function renderAll() {
  renderDashboard();
  renderTasks();
  renderNews();
  renderCalendar();
}

onPage('calendar', renderCalendar);
onPage('tasks', renderTasks);

$$('[data-page]').forEach((b) =>
  b.addEventListener('click', (e) => {
    e.preventDefault();
    showPage(b.dataset.page);
  }),
);

$('#loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  state.user = { name: $('#loginName').value.trim(), nim: $('#loginNim').value.trim() };
  saveUser();
  $('#loginScreen').classList.add('hidden');
  $('#app').classList.remove('hidden');
  setUserUI();
  renderAll();
});
$('#logoutBtn').addEventListener('click', () => {
  $('#app').classList.add('hidden');
  $('#loginScreen').classList.remove('hidden');
  $('#loginName').value = state.user.name;
  $('#loginNim').value = state.user.nim;
});
$('#themeToggle').addEventListener('click', () => {
  document.body.classList.toggle('dark');
  localStorage.setItem('cf_dark', document.body.classList.contains('dark'));
  $('#themeToggle').textContent = document.body.classList.contains('dark') ? '☀' : '☾';
});
if (localStorage.getItem('cf_dark') === 'true') {
  document.body.classList.add('dark');
  $('#themeToggle').textContent = '☀';
}

initTasks(renderAll);
initCalendar();
initInformation();
initProfile();
initAssistant();

setUserUI();
if (localStorage.getItem('cf_user')) {
  $('#loginScreen').classList.add('hidden');
  $('#app').classList.remove('hidden');
  renderAll();
} else {
  $('#loginScreen').classList.remove('hidden');
}
