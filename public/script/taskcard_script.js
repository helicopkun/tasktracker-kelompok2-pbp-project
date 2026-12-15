
import { $, API, makeEl, makeProgress, dueText, pisahWaktu, tampilPesan } from "./utils_script.js";
import { apiGet } from "./api_script.js";

const modes = ['all', 'personal', 'team'];
const labels = { all: 'All', personal: 'Personal', team: 'Teams' };
let modeIndex = 0;

const filterBtn = $('filterBtn');

// Filter task
if (filterBtn) {
  filterBtn.addEventListener('click', () => {
    modeIndex = (modeIndex + 1) % modes.length;
    filterBtn.textContent = labels[modes[modeIndex]];
    filterBtn.dataset.mode = modes[modeIndex];
    loadTasksCard(modes[modeIndex]);
  });
}

let requestId = 0;

export async function loadTasksCard(
  mode = 'all',
  { url = `${API}/tasks?scope=${mode}`, normalize = (x) => x, displayOwner = true } = {}
) {
  try {
    const myId = ++requestId;
    const res = await fetch(url);
    const body = await res.json();

    if (myId !== requestId) return;
    if (res.status === 401) return (location.href = '/index');
    if (!res.ok) throw new Error(body.pesan || 'Failed to fetch data');

    const data = normalize(body);

    // =====================================================
    // PENENTUAN HALAMAN
    // Home dan My Tasks menggunakan grouped view.
    // Team menggunakan tampilan kartu biasa.
    // =====================================================

    const currentUrl = new URL(window.location.href);
    const currentPath = currentUrl.pathname.replace(/\/$/, '') || '/';

    const isHomePage =
      currentPath === '/' ||
      currentPath === '/home';

    const isMyTasksPage =
      currentPath === '/task' &&
      !currentUrl.searchParams.has('id') &&
      !currentUrl.searchParams.has('action');

    const shouldGroupTasks = isHomePage || isMyTasksPage;

    if (data.length === 0) {
      const taskContainer = $('taskContainer');

      taskContainer.classList.remove('task-grouped-view');
      taskContainer.replaceChildren();

      $('pesanTask').hidden = false;
      tampilPesan($('pesanTask'), 'No tasks yet');
      return;
    }

    displayTasksCard(data, displayOwner, shouldGroupTasks);
    $('pesanTask').hidden = true;

  } catch (error) {
    $('pesanTask').hidden = false;
    tampilPesan($('pesanTask'), error.message);
  }
}

// =========================================================
// TASK CARD DISPLAY
// Home dan My Tasks = Grouped View
// Team = Original Card View
// =========================================================

function displayTasksCard(data, displayOwner = true, grouped = false) {
  const taskContainer = $('taskContainer');

  // Membuat satu kartu task
  function createTaskCard(d, compact = false) {
    const card = makeEl(
      'button',
      `task-card card-surface is-interactive${compact ? ' task-card-compact' : ''}`
    );

    card.type = 'button';
    card.dataset.bsToggle = 'modal';
    card.dataset.bsTarget = '#taskModal';
    card.dataset.taskId = d.id;

    const dueCard = makeEl('p', 'task-due', dueText(d.due));

    const pct = d.total
      ? Math.round((d.done / d.total) * 100)
      : 0;

    const isDone = Boolean(d.finished);

    const isOverdue = !isDone &&
      Boolean(d.due) &&
      Math.ceil((new Date(d.due) - Date.now()) / 86400000) < 0;

    if (isDone) {
      dueCard.classList.add('done');
      dueCard.textContent = '\u2714 Completed';
    } else if (isOverdue) {
      dueCard.classList.add('overdue');
    } else {
      dueCard.classList.add('due');
    }

    const ownerCard = makeEl('p', 'task-owner', '');

    if (displayOwner) {
      if (d.team_id) {
        ownerCard.textContent = `From: ${d.owner}`;
      } else {
        ownerCard.textContent = d.owner;
      }
    }

    card.append(
      ownerCard,
      makeEl('p', 'task-name', d.name),
      dueCard,
      makeEl('div', 'task-percentage', `${pct}%`),
      makeProgress(d.done, d.total)
    );

    return card;
  }

  // =====================================================
  // MODE LAMA - TEAM
  // =====================================================

  if (!grouped) {
    taskContainer.classList.remove('task-grouped-view');

    const cards = data.map(d => createTaskCard(d));

    taskContainer.replaceChildren(...cards);
    return;
  }

  // =====================================================
  // MODE BARU - HOME DAN MY TASKS
  // =====================================================

  taskContainer.classList.add('task-grouped-view');

  const groups = {
    overdue: [],
    progress: [],
    completed: []
  };

  // Mengelompokkan task
  data.forEach(d => {
    const isDone = Boolean(d.finished);

    const isOverdue = !isDone &&
      Boolean(d.due) &&
      Math.ceil((new Date(d.due) - Date.now()) / 86400000) < 0;

    if (isDone) {
      groups.completed.push(d);
    } else if (isOverdue) {
      groups.overdue.push(d);
    } else {
      groups.progress.push(d);
    }
  });

  // Membuat kategori task
  function createTaskSection(title, description, tasks, type) {
    if (tasks.length === 0) return null;

    const section = makeEl(
      'section',
      `task-status-section task-status-${type}`
    );

    const header = makeEl('div', 'task-status-header');
    const titleGroup = makeEl('div', 'task-status-title-group');

    const titleElement = makeEl('h3', 'task-status-title', title);

    const countElement = makeEl(
      'span',
      'task-status-count',
      String(tasks.length)
    );

    const descriptionElement = makeEl(
      'p',
      'task-status-description',
      description
    );

    titleGroup.append(titleElement, countElement);
    header.append(titleGroup, descriptionElement);

    let listClass = 'task-status-list';

    if (type === 'overdue') {
      listClass += ' overdue-list';
    } else if (type === 'progress') {
      listClass += ' progress-list';
    } else if (type === 'completed') {
      listClass += ' completed-list';
    }

    const list = makeEl('div', listClass);

    tasks.forEach(d => {
      list.append(
        createTaskCard(d, type === 'completed')
      );
    });

    section.append(header, list);

    return section;
  }

  const sections = [
    createTaskSection(
      'Overdue',
      'Tasks that have passed their deadline.',
      groups.overdue,
      'overdue'
    ),

    createTaskSection(
      'In Progress',
      'Keep working on your active tasks.',
      groups.progress,
      'progress'
    ),

    createTaskSection(
      'Completed',
      'Tasks you have successfully finished.',
      groups.completed,
      'completed'
    )
  ].filter(Boolean);

  taskContainer.replaceChildren(...sections);
}

// =========================================================
// TASK DETAIL MODAL
// =========================================================

const modal = $('taskModal');
const body = modal.querySelector('#taskDetails');
const name = modal.querySelector('#taskName');
const owner = modal.querySelector('#taskOwner');
const due = modal.querySelector('#taskDue');
const statusEl = modal.querySelector('#taskStatus');
const descEl = modal.querySelector('#taskDescription');
const progressWrap = modal.querySelector('.task-modal-progress');
const progressCount = modal.querySelector('#taskProgressCount');
const progressPct = modal.querySelector('#taskProgressPct');
const progressBar = modal.querySelector('#taskProgressBar');

const dataCache = new Map();
let reqId = 0;

function renderTaskCard(data, fallbackDesc = '') {
  name.textContent = data.name;

  owner.textContent = data.team_name || 'Personal';

  if (data.team_name) {
    owner.href = `/team?id=${data.team_id}`;
  } else {
    owner.removeAttribute('href');
  }

  // Description
  const desc = (data.description ?? fallbackDesc ?? '').trim();

  descEl.textContent = desc || 'No description provided.';
  descEl.classList.toggle('is-empty', !desc);

  // Hitung done/total dari details
  const details = Array.isArray(data.details) ? data.details : [];

  const total = details.length || data.total || 0;

  const done = details.length
    ? details.filter(d => d.done).length
    : (data.done || 0);

  const pct = total
    ? Math.round((done / total) * 100)
    : (data.finished ? 100 : 0);

  const isDone = Boolean(data.finished);

  const isOverdue = !isDone &&
    data.due &&
    Math.ceil((new Date(data.due) - Date.now()) / 86400000) < 0;

  // Status badge dan progress bar
  statusEl.className = 'badge-status';
  progressWrap.className = 'progress task-modal-progress';

  if (isDone) {
    statusEl.textContent = 'Completed';
    statusEl.classList.add('is-success');
    progressWrap.classList.add('is-done');
  } else if (isOverdue) {
    statusEl.textContent = 'Overdue';
    statusEl.classList.add('is-danger');
    progressWrap.classList.add('is-overdue');
  } else {
    statusEl.textContent = 'In Progress';
    statusEl.classList.add('is-warning');
    progressWrap.classList.add('is-warning');
  }

  progressCount.textContent = `${done}/${total} done`;
  progressPct.textContent = `${pct}%`;

  progressBar.style.width = `${pct}%`;
  progressBar.setAttribute('aria-valuenow', String(pct));

  // Due date
  due.className = 'task-due modal-ver';

  if (isDone) {
    due.classList.add('done');
    due.textContent = 'Completed \u2714';
  } else if (data.due) {
    const dueDate = pisahWaktu(data.due);

    due.textContent = `${dueText(data.due)} | ${dueDate.tanggal} ${dueDate.jam}`;

    due.classList.add(isOverdue ? 'overdue' : 'due');
  } else {
    due.textContent = 'No due date';
  }

  // Checklist
  if (details.length === 0) {
    const empty = document.createElement('p');

    empty.className = 'task-modal-empty';
    empty.textContent = 'No checklist items yet.';

    body.replaceChildren(empty);
    return;
  }

  const items = details.map(d => {
    const row = document.createElement('div');

    row.className = `task-detail-item ${d.done ? 'is-done' : 'is-pending'}`;

    const icon = document.createElement('i');

    icon.className = d.done
      ? 'bi bi-check-circle-fill'
      : 'bi bi-circle';

    icon.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.textContent = d.name;

    row.append(icon, text);

    return row;
  });

  body.replaceChildren(...items);
}

// =========================================================
// TASK DETAIL BUTTON
// =========================================================

const btnTaskDetail = $('btnTaskDetail');

btnTaskDetail.addEventListener('click', () => {
  const id = btnTaskDetail.dataset.taskId;

  if (id) {
    window.location.href = `/task?id=${encodeURIComponent(id)}`;
  }
});

modal.addEventListener('hide.bs.modal', () => {
  if (document.activeElement) {
    document.activeElement.blur();
  }
});

modal.addEventListener('show.bs.modal', async (e) => {
  const card = e.relatedTarget;

  if (!card || !card.dataset.taskId) return;

  const taskId = card.dataset.taskId;
  const myId = ++reqId;

  btnTaskDetail.dataset.taskId = taskId;

  const cached = dataCache.get(taskId);

  if (cached && Array.isArray(cached.details)) {
    renderTaskCard(cached);
  } else {
    [name, owner, due, body].forEach(el => {
      el.textContent = 'Loading..';
    });
  }

  try {
    const data = await apiGet(
      `${API}/tasks/${encodeURIComponent(taskId)}`
    );

    if (myId !== reqId) return;

    dataCache.set(taskId, data);
    renderTaskCard(data);

  } catch (err) {
    console.error(err);

    if (myId !== reqId) return;

    [name, owner, due, body].forEach(el => {
      el.textContent = 'Failed to fetch data';
    });
  }
});

// =========================================================
// CREATE TASK BUTTON
// =========================================================

export function btnCreateTask() {
  $('btnCreateTask').addEventListener('click', () => {
    location.href = '/task?action=new';
  });
}
