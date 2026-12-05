import { API, $, tampilPesan, themeScript, showLoading, hideLoading } from './utils_script.js';
import { sidebar_script, checkLogin, loadUsername, loadTeam } from './page_script.js';
import { apiGet, apiPost, handleError } from './api_script.js';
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
    if (params.get('action') === 'new') {
      showAddView();
    } else if (params.has('id')) {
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
  for (const v of [listView, detailView, addView]) v.hidden = (v !== view);
}


async function showDetailView(id) {
  showOnly(detailView);
  try {
    const [data, details] = await Promise.all([loadTaskId(id), loadTaskDetail(id)]);
    renderDetail(data, details);
  } catch (err) {
    handleError(err);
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

async function loadTeamsOption() {
  if (teamsLoaded) return;                        // fetch only once
  const select = $('addTeam');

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
    // otherwise "Personal" stays usable; teamsLoaded stays false so the next visit retries
  }
}





// ---------- add view ----------
function showAddView() {
  addDetails.innerHTML = '';
  ensureTrailingRow();
  showOnly(addView);
  loadTeamsOption();
}

const addDetails = $('addDetails');

function createDetailRow() {
  const row = document.createElement('div');
  row.className = 'detail-row d-flex gap-2 mb-2 align-items-start';
  row.innerHTML = `
    <input type="text" class="form-control detail-name" placeholder="Detail name" maxlength="100">
    <input type="text" class="form-control detail-description" placeholder="Description (optional)">
    <button type="button" class="btn btn-outline-danger btn-remove-detail" aria-label="Remove detail">&times;</button>
  `;
  return row;
}

function rowIsEmpty(row) {
  return !row.querySelector('.detail-name').value.trim() &&
         !row.querySelector('.detail-description').value.trim();
}

// Keep exactly one empty row at the end
function ensureTrailingRow() {
  const last = addDetails.lastElementChild;
  if (!last || !rowIsEmpty(last)) {
    addDetails.appendChild(createDetailRow());
  }
}

addDetails.addEventListener('input', ensureTrailingRow);

addDetails.addEventListener('click', (e) => {
  const btn = e.target.closest('.btn-remove-detail');
  if (!btn) return;
  btn.closest('.detail-row').remove();
  ensureTrailingRow();
});

function collectDetails() {
  const details = [];
  for (const row of addDetails.querySelectorAll('.detail-row')) {
    const name = row.querySelector('.detail-name').value.trim();
    const description = row.querySelector('.detail-description').value.trim();
    if (!name && !description) continue;          // skip blank rows
    if (!name) return { error: 'Each detail needs a name' };
    details.push({ name, description: description || null });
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

  const { details, error } = collectDetails();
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

    location.href = `/task?id=${encodeURIComponent(created.id)}`;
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



