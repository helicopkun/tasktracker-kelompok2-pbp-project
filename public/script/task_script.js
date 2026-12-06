import { API, $, tampilPesan, themeScript, showLoading, hideLoading, toLocalInputValue, makeEl } from './utils_script.js';
import { sidebar_script, checkLogin, loadUsername, loadTeam } from './page_script.js';
import { apiGet, apiPost, apiPut, handleError, loginUrl } from './api_script.js';
import { loadTasksCard, btnCreateTask } from './taskcard_script.js';

themeScript();
sidebar_script();

async function startPage() {
  loadUsername();
  loadTeam();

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

const loadTaskId = (id) => apiGet(`${API}/tasks/${encodeURIComponent(id)}`);
const loadTaskDetail = (id) => apiGet(`${API}/tasks/${encodeURIComponent(id)}/details`);


// ---------- detail view ----------
function renderDetail(data, details) {
  // adjust the field names to your actual columns
  $('detailName').textContent = data.name ?? '';
  $('detailOwner').textContent = data.owner ?? '';
  $('detailDue').textContent = data.due
  ? 'Due: ' + new Date(data.due).toLocaleString()
  : '';

  const body = $('detailBody');
  body.replaceChildren();
  for (const item of details) {
    const li = document.createElement('li');
    li.textContent = (item.done ? '✓ ' : '• ') + (item.name ?? item.title ?? '') + (': ' + item.description);
    body.append(li);
  }
}



function showOnly(view) {
  for (const v of [listView, detailView, addView, editView]) v.hidden = (v !== view);
}


async function showDetailView(id) {
  showOnly(detailView);
  showLoading();
  try {
    $('btnEditDetail').onclick = () => location.replace(`/task?id=${encodeURIComponent(id)}&action=edit`);
    const [data, details] = await Promise.all([loadTaskId(id), loadTaskDetail(id)]);
    renderDetail(data, details);
  } catch (err) {
    handleError(err);
  } finally {
    hideLoading();
  }
}

$('btnCopyLink').addEventListener('click', async () => {
  await navigator.clipboard.writeText(location.href);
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
    const [task, details] = await Promise.all([loadTaskId(id), loadTaskDetail(id)]);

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
