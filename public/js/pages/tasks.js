import { $, $$, iso, toast } from '../utils.js';
import { saveTasks, state } from '../state.js';
import { taskHTML } from '../tasks-ui.js';

let filter = 'all';

export function renderCounts() {
  const { tasks } = state;
  $('#allTaskCount').textContent = tasks.length;
  $('#todoCount').textContent = tasks.filter((t) => t.status === 'todo').length;
  $('#doingCount').textContent = tasks.filter((t) => t.status === 'doing').length;
  $('#doneCount').textContent = tasks.filter((t) => t.status === 'done').length;
}

export function renderTasks() {
  const q = $('#taskSearch').value.toLowerCase();
  const arr = state.tasks.filter(
    (t) => (filter === 'all' || t.status === filter) && (t.title + ' ' + t.course).toLowerCase().includes(q),
  );
  $('#allTasks').innerHTML =
    arr.map((t) => taskHTML(t, true)).join('') || '<div class="empty-state">Tidak ada tugas yang cocok.</div>';
  renderCounts();
  $('#taskNavCount').textContent = state.tasks.filter((t) => t.status !== 'done').length;
}

function openModal() {
  $('#taskModal').classList.remove('hidden');
  $('#taskDate').value = iso(new Date(Date.now() + 86400000 * 3));
  $('#taskTitle').focus();
}
function closeModal() {
  $('#taskModal').classList.add('hidden');
}

export function initTasks(renderAll) {
  $('#addTaskBtn').addEventListener('click', openModal);
  $$('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
  $('#taskForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.tasks.unshift({
      id: Date.now(),
      title: $('#taskTitle').value.trim(),
      course: $('#taskCourse').value.trim(),
      description: $('#taskDescription').value.trim(),
      date: $('#taskDate').value,
      status: $('#taskStatus').value,
    });
    saveTasks();
    renderAll();
    closeModal();
    e.target.reset();
    toast('Tugas berhasil ditambahkan!');
  });
  $$('.filter-tab[data-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      filter = b.dataset.filter;
      $$('.filter-tab[data-filter]').forEach((x) => x.classList.toggle('selected', x === b));
      renderTasks();
    }),
  );
  $('#taskSearch').addEventListener('input', renderTasks);
  $('#allTasks').addEventListener('click', (e) => {
    const c = e.target.closest('[data-cycle]');
    const d = e.target.closest('[data-delete]');
    if (c) {
      const t = state.tasks.find((x) => String(x.id) === c.dataset.cycle);
      t.status = { todo: 'doing', doing: 'done', done: 'todo' }[t.status];
      saveTasks();
      renderAll();
      toast('Status tugas diperbarui.');
    }
    if (d) {
      state.tasks = state.tasks.filter((x) => String(x.id) !== d.dataset.delete);
      saveTasks();
      renderAll();
      toast('Tugas dihapus.');
    }
  });
}
