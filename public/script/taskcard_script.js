import { $, API, makeEl, makeProgress, dueText, pisahWaktu, tampilPesan } from "./utils_script.js";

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
    if (!res.ok) throw new Error(body.pesan || 'Gagal mengambil data');

    const data = normalize(body);

    if (data.length === 0) {
      $('pesanTask').hidden = false;
      $('taskContainer').replaceChildren();
      tampilPesan($('pesanTask'), 'Belum ada task');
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
    // card.dataset.taskName = d.name;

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

const dataCache = new Map();
const detailCache = new Map();
let reqId = 0;

function renderTaskData(data) {
  name.textContent = data.name;
  owner.textContent = data.owner;
  const dueDate = pisahWaktu(data.due);
  due.textContent = `${dueText(data.due)} | ${dueDate.tanggal} ${dueDate.jam}`;
  due.className = 'task-due modal-ver';
  if (data.finished) { due.classList.add('done'); due.textContent = `\u2714`}
  else if (Math.ceil((new Date(data.due) - Date.now()) / 86400000) < 0) { due.classList.add('overdue'); }
  else { due.classList.add('due'); }
}

function renderTaskDetails(dataDetail) {
  const body = modal.querySelector('#taskDetails');

  if (dataDetail.length === 0) {
    body.textContent = 'Belum ada detail';
    return;
  }
  const items = dataDetail.map(d => {
    const p = document.createElement('p');
    p.style.color = d.done ? 'var(--success)' : 'var(--warning)';
    p.textContent = d.done ? `${d.name} \u2714` : d.name;
    return p;
  });
  body.replaceChildren(...items);
}

const btnTaskDetail = $('btnTaskDetail');
btnTaskDetail.addEventListener('click', () => {
  const id = btnTaskDetail.dataset.taskId;
  if (id) window.location.href = `/task?id=${encodeURIComponent(id)}`;
});

modal.addEventListener('show.bs.modal', async (e) => {
  const card = e.relatedTarget;
  const taskId = card.dataset.taskId;
  const myId = ++reqId;
  btnTaskDetail.dataset.taskId = taskId;

  // show cached data instantly, otherwise a loading message
  if (dataCache.has(taskId) && detailCache.has(taskId)) {
    renderTaskData(dataCache.get(taskId));
    renderTaskDetails(detailCache.get(taskId));
  } else {
    [name,owner,due,body].forEach(e => {e.textContent = 'Loading..';});
  }

  try {
    const data = await loadTaskId(taskId)
    const dataDetail = await loadTaskDetail(taskId);
    if (myId !== reqId) return;
    
    dataCache.set(taskId, data);
    detailCache.set(taskId, dataDetail);
    renderTaskData(data);
    renderTaskDetails(dataDetail);
  } catch (err) {
    if (myId !== reqId) return;
    [name,owner,due,body].forEach(e => {e.textContent = 'Gagal memuat data';});
  }
});


async function loadTaskId(taskId) {
  const res = await fetch(`${API}/tasks/${taskId}`)
  if (res.status === 401) { location.href = '/index'; throw new Error('Belum login'); }
  if (!res.ok) throw new Error('Gagal memuat detail');
  return res.json();
}

async function loadTaskDetail(taskId) {
  const res = await fetch(`${API}/tasks/${taskId}/details`)
  if (res.status === 401) { location.href = '/index'; throw new Error('Belum login'); }
  if (!res.ok) throw new Error('Gagal memuat detail');
  return res.json();
}

export function btnCreateTask() {
  $('btnCreateTask').addEventListener('click', () => {
    location.href = '/task?action=new'
  });
}