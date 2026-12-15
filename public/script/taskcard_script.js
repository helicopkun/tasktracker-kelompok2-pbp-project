import { $, API, makeEl, makeProgress, dueText, pisahWaktu, tampilPesan } from "./utils_script.js";
import { apiGet } from "./api_script.js";

const modes = ['all', 'personal', 'team'];
const labels = { all: 'All', personal: 'Personal', team: 'Teams' };
let modeIndex = 0;

const filterBtn = $('filterBtn');

// only wire up the filter if the page has the button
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

    if (data.length === 0) {
      $('pesanTask').hidden = false;
      $('taskContainer').replaceChildren();
      tampilPesan($('pesanTask'), 'No tasks yet');
      return;
    }

    displayTasksCard(data, displayOwner);
    $('pesanTask').hidden = true;

  } catch (error) {
    $('pesanTask').hidden = false;
    tampilPesan($('pesanTask'), error.message);
  }
}

function displayTasksCard(data, displayOwner = true) {
  const taskContainer = $('taskContainer');

  const cards = data.map (d => {
    const card = makeEl('button', 'task-card card-surface is-interactive');
    card.type = 'button';
    card.dataset.bsToggle = 'modal';
    card.dataset.bsTarget = '#taskModal';
    card.dataset.taskId = d.id;

    const dueCard = makeEl('p', 'task-due', dueText(d.due));
    
    const pct = d.total ? Math.round((d.done / d.total) * 100) : 0;
    if (pct >= 100) { dueCard.classList.add('done'); dueCard.textContent = `\u2714`}
    else if (Math.ceil((new Date(d.due) - Date.now()) / 86400000) < 0) { dueCard.classList.add('overdue'); }
    else { dueCard.classList.add('due'); }

    const ownerCard = makeEl('p', 'task-owner', '');
    if (displayOwner) {
      if (d.team_id) ownerCard.textContent = `From: ${d.owner}`;
      else ownerCard.textContent = d.owner;
    }

    card.append(
      ownerCard,
      makeEl('p', 'task-name', d.name),
      dueCard,
      makeEl('div', 'task-percentage', `${pct}%`),
      makeProgress(d.done, d.total),

    );

    return card;
  });
    taskContainer.replaceChildren(...cards);
}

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

  // Hitung done/total dari details (fallback ke data.done & data.total)
  const details = Array.isArray(data.details) ? data.details : [];
  const total = details.length || data.total || 0;
  const done = details.length ? details.filter(d => d.done).length : (data.done || 0);
  const pct = total ? Math.round((done / total) * 100) : (data.finished ? 100 : 0);

  const isDone = Boolean(data.finished) || (total > 0 && pct >= 100);
  const isOverdue = !isDone && data.due && Math.ceil((new Date(data.due) - Date.now()) / 86400000) < 0;

  // Status badge & warna progress bar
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

  // Due date di footer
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
    icon.className = d.done ? 'bi bi-check-circle-fill' : 'bi bi-circle';
    icon.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = d.name;
    row.append(icon, text);
    return row;
  });
  body.replaceChildren(...items);
}

const btnTaskDetail = $('btnTaskDetail');
btnTaskDetail.addEventListener('click', () => {
  const id = btnTaskDetail.dataset.taskId;
  if (id) window.location.href = `/task?id=${encodeURIComponent(id)}`;
});

modal.addEventListener('hide.bs.modal', () => {
  if (document.activeElement) {
    document.activeElement.blur();
  }
})

modal.addEventListener('show.bs.modal', async (e) => {
  const card = e.relatedTarget;
  const taskId = card.dataset.taskId;
  const myId = ++reqId;
  btnTaskDetail.dataset.taskId = taskId;

  // show cached data instantly, otherwise a loading message
  const cached = dataCache.get(taskId);
  if (cached && Array.isArray(cached.details)) {
    renderTaskCard(cached);
  } else {
    [name, owner, due, body].forEach(el => { el.textContent = 'Loading..'; });
  }

  try {
    const data = await apiGet(`${API}/tasks/${encodeURIComponent(taskId)}`);  // <- await
    if (myId !== reqId) return;

    dataCache.set(taskId, data);
    renderTaskCard(data);
  } catch (err) {
    console.error(err);
    if (myId !== reqId) return;
    [name, owner, due, body].forEach(el => { el.textContent = 'Failed to fetch data'; });
  }
});


export function btnCreateTask() {
  $('btnCreateTask').addEventListener('click', () => {
    location.href = '/task?action=new'
  });
}