import { API, $, tampilPesan, themeScript, showLoading, hideLoading, toLocalInputValue, makeEl } from './utils_script.js';
import { sidebar_script, checkLogin, loadUsername, loadTeam } from './page_script.js';
import { apiGet, apiPost, apiPut, handleError, loginUrl } from './api_script.js';
import { loadTasksCard, btnCreateTask } from './taskcard_script.js';

themeScript();
sidebar_script();

async function startPage() {
  loadUsername();
  loadTeam();
  lucide.createIcons();
  try {
    await checkLogin();


    //Tambahan pageload
    const params = new URLSearchParams(location.search);
    if (params.get('action') === 'new' && params.has('team')) {
      const teamId = params.get('team');
      showAddView(teamId);
    } else if (params.get('action') === 'new') {
      showAddView();
    } else if (params.has('id') && params.get('action') === 'edit') {
      showEditView(params.get('id'));
    } 
    else if (params.has('id')) {
      const id = params.get('id');
      showDetailView(id);
    } else {
      showListView();
      btnCreateTask();
    }


  } catch (err) {
    handleError(err)
  }
}

startPage();


const listView = $('listView');
const detailView = $('detailView');
const addView = $('addView');
const editView = $('editView');



// ---------- detail view ----------
function formatAssignees(data) {
  if (data.team_id === null) return 'Personal';                 // personal task
  if (data.for_everyone) return 'Everyone';               // team task, no assignees
  return data.assignees.map(u => u.username).join(', ');
}

function renderDetail(data) {
  const details = data.details ?? [];
  const total = Number(data.total ?? details.length);
  const done = Number(data.done ?? details.filter(d => d.done).length);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const isFinished = Boolean(data.finished) || (total > 0 && done >= total);

  // Name & status
  const nameEl = $('detailName');
  nameEl.textContent = data.name ?? '';
  nameEl.classList.toggle('is-finished', isFinished);

  const statusEl = $('detailStatus');
  statusEl.className = 'badge-status';
  if (isFinished) {
    statusEl.classList.add('is-success');
    statusEl.textContent = '✓ Completed';
  } else if (data.due && new Date(data.due) < Date.now()) {
    statusEl.classList.add('is-danger');
    statusEl.textContent = 'Overdue';
  } else {
    statusEl.classList.add('is-warning');
    statusEl.textContent = 'In Progress';
  }

  // Description
  const descEl = $('detailDescription');
  const descText = (data.description ?? '').trim();
  descEl.textContent = descText;
  descEl.hidden = !descText;

  // Owner, assignees, due date
  $('detailOwner').textContent = data.owner_username ?? '—';
  $('detailAssignee').textContent = formatAssignees(data);
  $('detailDue').textContent = data.due
    ? new Date(data.due).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    : 'No due date';

  // Progress
  $('detailProgressText').textContent = `${done} / ${total} completed (${pct}%)`;
  const bar = $('detailProgressBar');
  bar.style.width = `${pct}%`;
  bar.classList.toggle('bg-success', isFinished);

  // Checklist
  const body = $('detailBody');
  body.replaceChildren();

  if (details.length === 0) {
    body.append(makeEl('li', 'detail-todo-empty', 'No item for sub-task.'));
    return;
  }

  for (const item of details) {
    const isDone = Boolean(item.done);
    const li = makeEl('li', `detail-todo-item${isDone ? ' is-done' : ''}`);
    li.dataset.detailId = item.id;

    // the whole row is a <label>, so clicking anywhere on it toggles the checkbox
    const head = makeEl('label', 'detail-todo-head');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'done';
    checkbox.value = item.id;
    checkbox.className = 'form-check-input detail-todo-check';
    checkbox.checked = isDone;
    checkbox.dataset.original = String(isDone);   // to detect what changed on submit
    checkbox.addEventListener('change', () => {
      li.classList.toggle('is-done', checkbox.checked);
    });

    head.append(checkbox, makeEl('span', 'detail-todo-title', item.name ?? ''));
    li.append(head);

    // description stays OUTSIDE the label, so it isn't part of the click target
    const itemDesc = (item.description ?? '').trim();
    if (itemDesc) li.append(makeEl('p', 'detail-todo-desc', itemDesc));

    if (isDone && item.completed_by_username) {
      const when = item.completed_at
        ? ` · ${new Date(item.completed_at).toLocaleDateString([], { dateStyle: 'medium' })}`
        : '';
      const meta = makeEl('div', 'detail-todo-meta');
      meta.append(makeEl('span', 'badge-status is-success',
        `✓ Completed by ${item.completed_by_username}${when}`));
      li.append(meta);
    }

    body.append(li);
  }
}

function showOnly(view) {
  for (const v of [listView, detailView, addView, editView]) v.hidden = (v !== view);
}

async function showDetailView(id) {
  showOnly(detailView);
  showLoading();
  $('back-link').addEventListener('click', (e) => {
    // Only go back if there is a previous page in the current tab's history
    if (window.history.length > 1) {
      e.preventDefault();
      window.history.back();
    }
  });
  try {
    const data = await apiGet(`${API}/tasks/${encodeURIComponent(id)}`);
    renderDetail(data);

    $('checklistForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const changes = [...e.currentTarget.querySelectorAll('input[name="done"]')]
      .filter(cb => String(cb.checked) !== cb.dataset.original)
      .map(cb => ({ id: Number(cb.value), done: cb.checked }));

    if (changes.length === 0) return;

      // TODO: send to the task_details endpoint once it exists
    console.log('would submit:', changes);
  });

    const editBtn = $('btnEditDetail');
    editBtn.hidden = !data.can_manage;   // only owner / leader / co-leader
    editBtn.onclick = () => location.replace(`/task?id=${encodeURIComponent(id)}&action=edit`);

    if (window.lucide) lucide.createIcons();
  } catch (err) {
    handleError(err);
  } finally {
    hideLoading();
  }
}

$('btnCopyLink').addEventListener('click', async () => {
  await navigator.clipboard.writeText(location.href);
  const label = $('btnCopyLink').querySelector('span');
  if (label) {
    label.textContent = 'Copied!';
    setTimeout(() => { label.textContent = 'Copy link'; }, 1500);
  }
});

// ---------- list view ----------
async function showListView() {
  showOnly(listView);
  loadTasksCard();
}




// ---------- add view ----------
let teamsLoaded = false;

async function loadTeamsOption(id) {
  if (teamsLoaded) return;
  const select = $('addTeam');

  if (id) {
    try {
      const team = await apiGet(`${API}/teams/${id}`)
      const opt = document.createElement('option');
      opt.value = team.id;
      opt.textContent = team.name;
        
      select.replaceChildren(opt);
      select.disabled = true;
      teamsLoaded = true;
    } catch (err) {
      if (err.status === 401) location.href = loginUrl();
      if (err.status === 404) showAddError('This team doesnt exist or you dont have access to it');
      select.replaceChildren();
      [...$('addForm').elements].forEach(el => el.disabled = true);
    }


  } else {
    try {
      const teams = await apiGet(`${API}/teams`);

      // keep the "Personal" option, remove anything added earlier
      select.querySelectorAll('option:not([value=""])').forEach(o => o.remove());

      for (const team of teams) {
        const opt = document.createElement('option');
        opt.value = team.id;
        opt.textContent = team.name;
        select.appendChild(opt);
      }
      teamsLoaded = true;
    } catch (err) {
      if (err.status === 401) location.href = loginUrl();
    }
  }
  
}





const addDetails = $('addDetails');
bindDetailList(addDetails);

// ---------- add view ----------
function showAddView(teamId) {
  addDetails.innerHTML = '';
  ensureTrailingRow(addDetails);
  showOnly(addView);
  loadTeamsOption(teamId);
}


function createDetailRow(detail = {}) {
  const row = document.createElement('div');
  row.className = 'detail-row d-flex gap-2 mb-2 align-items-start';
  if (detail.id) row.dataset.id = detail.id;
  row.innerHTML = `
    <input type="text" class="form-control detail-name" placeholder="Detail name" maxlength="100">
    <input type="text" class="form-control detail-description" placeholder="Description (optional)">
    <button type="button" class="btn btn-outline-danger btn-remove-detail" aria-label="Remove detail">&times;</button>
  `;
  // set values via the DOM, not the template string, so quotes or HTML in the data can't break the markup
  row.querySelector('.detail-name').value = detail.name || '';
  row.querySelector('.detail-description').value = detail.description || '';
  return row;
}

function rowIsEmpty(row) {
  return !row.querySelector('.detail-name').value.trim() &&
         !row.querySelector('.detail-description').value.trim();
}

function ensureTrailingRow(container) {
  const last = container.lastElementChild;
  if (!last || !rowIsEmpty(last)) container.appendChild(createDetailRow());
}

function bindDetailList(container) {
  container.addEventListener('input', () => ensureTrailingRow(container));
  container.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-remove-detail');
    if (!btn) return;
    btn.closest('.detail-row').remove();
    ensureTrailingRow(container);
  });
}

function collectDetails(container) {
  const details = [];
  for (const row of container.querySelectorAll('.detail-row')) {
    const id = row.dataset.id || null;
    const name = row.querySelector('.detail-name').value.trim();
    const description = row.querySelector('.detail-description').value.trim();
    if (!name && !description && !id) continue;   // blank new row
    if (!name) return { error: 'Each detail needs a name' };
    details.push({ id, name, description: description || null });
  }
  return { details };
}

function showAddError(message) {
  const warning = $('addWarning');
  tampilPesan(warning, message);
  warning.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const warning = $('addWarning');
  const btn = $('btnAddSubmit');
  warning.hidden = true;

  const name = $('addName').value.trim();
  if (!name) {
    showAddError('Name is required');
    return;
  }

  const description = $('addDescription').value.trim() || null;

  const dueValue = $('addDue').value;   // "" or "2026-12-10T14:30"
  const due_date = dueValue ? new Date(dueValue).toISOString() : null;

  const teamValue = $('addTeam').value; // "" (Personal) or "3"
  const team_id = teamValue ? Number(teamValue) : null;

  const { details, error } = collectDetails(addDetails);
  if (error) {
    showAddError(error);
    return;
  }

  showLoading();            // moved after validation so it's never left spinning
  btn.disabled = true;      // prevent double submit
  try {
    const created = await apiPost(`${API}/tasks`, { name, description, due_date, team_id });

    for (const d of details) {
      await apiPost(`${API}/tasks/details`, {
        name: d.name,
        description: d.description,
        task_id: created.id
      });
    }

    location.replace(`/task?id=${encodeURIComponent(created.id)}`);
  } catch (err) {
    if (err.status === 401) location.href = loginUrl();
    else {
      console.error(err);
      
      showAddError('Could not create the task. Please try again');
      btn.disabled = false;
    }
  } finally {
    hideLoading();
  }
});


// ---------- edit view ----------
const editDetails = $('editDetails');
let editingId = null;
bindDetailList(editDetails);

function showEditError(message) {
  const warning = $('editWarning');
  tampilPesan(warning, message);
  warning.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function showEditView(id) {
  editingId = id;
  $('editCancel').href = `/task?id=${encodeURIComponent(id)}`;
  $('editWarning').hidden = true;
  $('btnEditSubmit').disabled = false;
  showLoading();
  try {
    const task = await apiGet(`${API}/tasks/${encodeURIComponent(id)}`);
    const details = task.details;

    $('editName').value = task.name || '';
    $('editDescription').value = task.description || '';
    $('editDue').value = task.due ? toLocalInputValue(task.due) : '';

    editDetails.innerHTML = '';
    for (const d of details) editDetails.appendChild(createDetailRow(d));
    ensureTrailingRow(editDetails);

    showOnly(editView);
    window.scrollTo(0, 0);
  } catch (err) {
    console.error(err);
    if (err.status === 401) location.href = loginUrl();
    else location.replace('/task');
  } finally {
    hideLoading();
  }
}

$('editForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const warning = $('editWarning');
  const btn = $('btnEditSubmit');
  warning.hidden = true;

  // ---- collect ----
  const name = $('editName').value.trim();
  const description = $('editDescription').value.trim() || null;
  const dueValue = $('editDue').value;
  const due_date = dueValue ? new Date(dueValue).toISOString() : null;

  // ---- validate ----
  if (!name) return showEditError('Name is required');
  const { details, error } = collectDetails(editDetails);
  if (error) return showEditError(error);

  // ---- submit ----
  showLoading();
  btn.disabled = true;
  try {
    await apiPut(`${API}/tasks/${encodeURIComponent(editingId)}`, {
      name, description, due_date, details
    });
    location.replace(`/task?id=${encodeURIComponent(editingId)}`);
  } catch (err) {
    if (err.status === 401) location.href = loginUrl();
    else {
      showEditError('Could not save the changes. Please try again');
      btn.disabled = false;
    }
  } finally {
    hideLoading();
  }
});
