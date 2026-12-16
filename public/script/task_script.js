import { API, $, tampilPesan, themeScript, showLoading, hideLoading, toLocalInputValue, makeEl } from './utils_script.js';
import { sidebar_script, checkLogin, loadUsername, loadTeam, showWarningPopup } from './page_script.js';
import { apiDelete, apiGet, apiPost, apiPut, handleError, loginUrl } from './api_script.js';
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
  const isFinished = Boolean(data.finished);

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
    if (data.team_id) $('btnCopyLink').hidden = false;
    else  $('btnCopyLink').hidden = true;
    renderDetail(data);
    
    const markDone = $('markDone');
    markDone.disabled = false;
    markDone.checked = data.finished;
    if (data.done == data.total && data.total > 0) markDone.disabled = true;

    const form = $('checklistForm');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const changes = [...form.querySelectorAll('input[name="done"]')]
        .filter(cb => String(cb.checked) !== cb.dataset.original)
        .map(cb => ({ id: Number(cb.value), done: cb.checked }));

      try {
        showLoading();

        if (changes.length) {
          await apiPost(`${API}/tasks/${encodeURIComponent(id)}/subtask`, { changes });
        }

        const finishedChanged = String(markDone.checked) !== markDone.dataset.original;
        if (finishedChanged) {
          await apiPost(`${API}/tasks/${encodeURIComponent(id)}/finished`, { finished: markDone.checked });
        }
      } catch (err) {
        console.error(err);
        handleError(err);
      } finally {
        try {
          let updatedData = await apiGet(`${API}/tasks/${encodeURIComponent(id)}`);

          const hasChecklist = Number(updatedData.total) > 0;
          const allDone = hasChecklist && Number(updatedData.done) === Number(updatedData.total);

          // checklist complete but task not finished -> finish it
          if (allDone && !updatedData.finished) {
            await apiPost(`${API}/tasks/${encodeURIComponent(id)}/finished`, { finished: true });
            updatedData = await apiGet(`${API}/tasks/${encodeURIComponent(id)}`);
          }

          markDone.checked = updatedData.finished;
          markDone.dataset.original = String(updatedData.finished);
          markDone.disabled = allDone; // locked only when a checklist exists and is complete
          renderDetail(updatedData);
        } catch (err) {
          console.error(err);
          handleError(err);
        } finally {
          hideLoading();
        }
      }
    });
    const deleteBtn = $('btnDeleteTask');
    deleteBtn.hidden = !data.can_manage;
    deleteBtn.addEventListener('click', async () => {
      const ok = await showWarningPopup(`You want to delete ${data.name}? You cannot undo this`);
      if (ok) {
        await apiDelete(`${API}/tasks/${encodeURIComponent(id)}`);
        history.back();
      }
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
  // loadTasksCard();
  loadCalendarTasks();
}



// ---------- add view ----------
const addDetails = $('addDetails');
const addPicker = createAssigneePicker($('addAssigneeGroup'), $('addAssignees'));
bindDetailList(addDetails);

function renderAddAssignees() {
  const team = teamsData.find(t => String(t.team_id) === $('addTeam').value) || null;
  addPicker.render(team, null);       // null -> default is "me"
}
$('addTeam').addEventListener('change', renderAddAssignees);

function showAddView(teamId) {
  addDetails.innerHTML = '';
  $('addWarning').hidden = true;
  ensureTrailingRow(addDetails);
  addPicker.render(null);             // hidden until teams are loaded
  showOnly(addView);
  loadTeamsOption(teamId);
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

  const dueValue = $('addDue').value;
  const due_date = dueValue ? new Date(dueValue).toISOString() : null;

  const teamValue = $('addTeam').value;
  const team_id = teamValue ? Number(teamValue) : null;

  const { details, error } = collectDetails(addDetails);
  if (error) {
    showAddError(error);
    return;
  }

  const payload = { name, description, due_date, team_id, details };
  const a = addPicker.getValue();
  if (a.visible) payload.assignees = a.ids;     // [] = Everyone

  showLoading();
  btn.disabled = true;
  try {
    // one request, one transaction: task + details + assignees
    const created = await apiPost(`${API}/tasks`, payload);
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
const editPicker = createAssigneePicker($('editAssigneeGroup'), $('editAssignees'));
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
  $('btnEditCancel').href = `/task?id=${encodeURIComponent(id)}`;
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

    // assignees only exist for team tasks; the team itself can't be changed here
    let team = null;
    if (task.team_id) {
      const teams = await apiGet(`${API}/tasks/assignee`);
      team = teams.find(t => t.team_id === Number(task.team_id)) || null;
    }
    editPicker.render(team, task.assignees || []);   // [] = Everyone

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

  const payload = { name, description, due_date, details };
  const a = editPicker.getValue();
  if (a.visible && a.touched) payload.assignees = a.ids;   // untouched = leave as is

  // ---- submit ----
  showLoading();
  btn.disabled = true;
  try {
    await apiPut(`${API}/tasks/${encodeURIComponent(editingId)}`, payload);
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



// form helper
let teamsData = [];
const personalOption = $('addTeam').querySelector('option[value=""]');

function createTeamOption(team) {
  const opt = document.createElement('option');
  opt.value = team.team_id;
  opt.textContent = team.team_name;
  return opt;
}

function lockAddForm() {
  [...$('addForm').elements].forEach(el => { el.disabled = true; });
}

async function loadTeamsOption(teamId) {
  const select = $('addTeam');

  // undo a lock from an earlier visit
  [...$('addForm').elements].forEach(el => { el.disabled = false; });

  try {
    teamsData = await apiGet(`${API}/tasks/assignee`);
  } catch (err) {
    if (err.status === 401) { location.href = loginUrl(); return; }
    showAddError('Could not load your teams. Please try again');
    return;
  }

  if (teamId) {
    const team = teamsData.find(t => t.team_id === Number(teamId));
    if (!team) {
      select.replaceChildren();
      showAddError('This team doesnt exist or you dont have access to it');
      lockAddForm();
      return;
    }
    select.replaceChildren(createTeamOption(team));
    select.value = String(team.team_id);
    select.disabled = true;           // team is fixed when coming from a team page
  } else {
    select.replaceChildren(personalOption, ...teamsData.map(createTeamOption));
    select.value = '';
  }

  renderAddAssignees();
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

function createAssigneeRow(assignee, checked = false, myId = null) {
  const label = document.createElement('label');
  label.className = 'assignee-chip';
  label.innerHTML = `
    <input type="checkbox" class="form-check-input assignee-member" name="assignees">
    <i class="bi bi-person-fill assignee-chip-icon" aria-hidden="true"></i>
    <span class="assignee-chip-name"></span>
  `;
  const input = label.querySelector('input');
  input.value = assignee.member_id;
  input.checked = checked;
  label.querySelector('.assignee-chip-name').textContent =
    assignee.username + (assignee.member_id === myId ? ' (you)' : '');
  return label;
}

function createEveryoneChip(checked) {
  const label = document.createElement('label');
  label.className = 'assignee-chip';
  label.innerHTML = `
    <input type="checkbox" class="form-check-input assignee-everyone" value="everyone">
    <i class="bi bi-people-fill assignee-chip-icon" aria-hidden="true"></i>
    <span class="assignee-chip-name">Everyone</span>
  `;
  label.querySelector('input').checked = checked;
  return label;
}

// One picker per form. render(team, selectedIds):
//   team        = one item of GET /tasks/assignee, or null to hide the box
//   selectedIds = null  -> add view, default is the current user
//                 array -> edit view, [] means Everyone
function createAssigneePicker(group, grid) {
  let team = null;
  let touched = false;

  const everyoneBox = () => grid.querySelector('.assignee-everyone');
  const memberBoxes = () => [...grid.querySelectorAll('.assignee-member')];

  function render(t, selectedIds = null) {
    team = t;
    touched = false;
    grid.replaceChildren();

    if (!t) { group.hidden = true; return; }
    group.hidden = false;

    const isOwner = t.my_role === 'owner';
    const hint = group.querySelector('.task-details-hint');
    if (hint) {
      hint.textContent = isOwner
        ? 'Pick "Everyone" to let anyone finish it'
        : 'Pick who is responsible for this task';
    }
    const selected = new Set(
      selectedIds === null
        ? [t.my_id]
        : selectedIds.map(a => Number(typeof a === 'object' ? a.id : a))
    );
    if (isOwner) grid.appendChild(createEveryoneChip(selected.size === 0));
    for (const a of t.assignees) {
      grid.appendChild(createAssigneeRow(a, selected.has(a.member_id), t.my_id));
    }

    // owner, but every stored assignee has left the team -> effectively Everyone
    if (isOwner && !memberBoxes().some(b => b.checked)) everyoneBox().checked = true;
  }

  grid.addEventListener('change', (e) => {
    const box = e.target;
    if (!(box instanceof HTMLInputElement)) return;
    touched = true;

    if (box.classList.contains('assignee-everyone')) {
      if (box.checked) {
        memberBoxes().forEach(b => { b.checked = false; });
      } else {
        // leaving Everyone -> fall back to yourself
        const me = memberBoxes().find(b => Number(b.value) === team.my_id);
        if (me) me.checked = true; else box.checked = true;
      }
      return;
    }

    if (box.checked) {
      const ev = everyoneBox();
      if (ev) ev.checked = false;
    } else if (!memberBoxes().some(b => b.checked)) {
      // last member unchecked: owner -> Everyone, others can't end up empty
      const ev = everyoneBox();
      if (ev) ev.checked = true; else box.checked = true;
    }
  });

  // ids: [] means Everyone (only ever produced for owners)
  function getValue() {
    if (!team) return { visible: false, touched: false, ids: [] };
    const ev = everyoneBox();
    const ids = ev && ev.checked
      ? []
      : memberBoxes().filter(b => b.checked).map(b => Number(b.value));
    return { visible: true, touched, ids };
  }

  return { render, getValue };
}

/* =========================================================
   TASK CALENDAR
   Tidak mengganti fungsi modal atau taskcard_script.js.
========================================================= */

const calendarGrid = $('calendarGrid');
const calendarMonth = $('calendarMonth');
const calendarTaskPanel = $('calendarTaskPanel');
const calendarSelectedDate = $('calendarSelectedDate');
const calendarTaskList = $('calendarTaskList');

let calendarDate = new Date();
let calendarTasks = [];
let selectedCalendarDate = null;


/* ---------- DATE HELPERS ---------- */

function calendarDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function getCalendarTaskDate(task) {
  if (!task.due) return null;

  const date = new Date(task.due);

  if (Number.isNaN(date.getTime())) return null;

  return calendarDateKey(date);
}

function calendarTaskStatus(task) {
  const total = Number(task.total || 0);
  const done = Number(task.done || 0);

  if (task.finished) {
    return 'completed';
  }

  if (task.due && new Date(task.due).getTime() < Date.now()) {
    return 'overdue';
  }

  return 'in-progress';
}

function calendarStatusLabel(status) {
  const labels = {
    completed: 'Completed',
    overdue: 'Overdue',
    'in-progress': 'In Progress'
  };

  return labels[status] || 'In Progress';
}


/* ---------- LOAD TASK DATA ---------- */

async function loadCalendarTasks() {
  try {
    const filterButton = $('filterBtn');
    const mode = filterButton?.dataset.mode || 'all';

    const data = await apiGet(
      `${API}/tasks?scope=${encodeURIComponent(mode)}`
    );

    if (!Array.isArray(data)) {
      throw new Error('Invalid task data received from server.');
    }

    calendarTasks = data.filter(task => {
      return getCalendarTaskDate(task) !== null;
    });

    renderCalendarGrid();

    // Jika sebelumnya ada tanggal yang dipilih,
    // perbarui daftar tugasnya.
    if (selectedCalendarDate) {
      renderCalendarTaskList(selectedCalendarDate);
    }

  } catch (error) {
    console.error('Calendar error:', error);

    if (error.status === 401) {
      window.location.href = loginUrl();
      return;
    }

    calendarTaskList.replaceChildren();

    const message = makeEl(
      'p',
      'calendar-empty',
      error.message || 'Failed to load tasks.'
    );

    calendarTaskList.append(message);
    calendarTaskPanel.hidden = false;
  }
}


/* ---------- RENDER CALENDAR ---------- */

function renderCalendarGrid() {
  if (!calendarGrid) return;

  calendarGrid.replaceChildren();

  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();

  calendarMonth.textContent = calendarDate.toLocaleDateString(
    'en-US',
    {
      month: 'long',
      year: 'numeric'
    }
  );

  const firstDay = new Date(year, month, 1);

  // Mengubah hari Minggu sebagai posisi terakhir.
  const startOffset = (firstDay.getDay() + 6) % 7;

  const daysInMonth = new Date(
    year,
    month + 1,
    0
  ).getDate();

  const totalCells = Math.ceil(
    (startOffset + daysInMonth) / 7
  ) * 7;

  const todayKey = calendarDateKey(new Date());

  for (let i = 0; i < totalCells; i++) {

    const dayNumber = i - startOffset + 1;

    // Sel kosong sebelum dan sesudah tanggal bulan ini.
    if (dayNumber < 1 || dayNumber > daysInMonth) {
      const emptyCell = makeEl('div', 'calendar-day is-empty');
      emptyCell.setAttribute('aria-hidden', 'true');
      calendarGrid.append(emptyCell);
      continue;
    }

    const currentDate = new Date(year, month, dayNumber);
    const dateKey = calendarDateKey(currentDate);

    const dayTasks = calendarTasks.filter(task => {
      return getCalendarTaskDate(task) === dateKey;
    });

    const dayButton = makeEl('button', 'calendar-day');
    dayButton.type = 'button';
    dayButton.dataset.dateKey = dateKey;

    dayButton.setAttribute(
      'aria-label',
      currentDate.toLocaleDateString('en-US', {
        dateStyle: 'full'
      })
    );

    if (dateKey === todayKey) {
      dayButton.classList.add('is-today');
    }

    if (dateKey === selectedCalendarDate) {
      dayButton.classList.add('is-selected');
    }

    const number = makeEl(
      'span',
      'calendar-day-number',
      String(dayNumber)
    );

    dayButton.append(number);

    // Indikator tugas.
    if (dayTasks.length > 0) {
      const indicators = makeEl('div', 'calendar-day-indicators');

      dayTasks.slice(0, 3).forEach(task => {
        const status = calendarTaskStatus(task);

        const dot = makeEl(
          'span',
          `calendar-dot ${status}`
        );

        dot.setAttribute('aria-hidden', 'true');

        indicators.append(dot);
      });

      dayButton.append(indicators);

      if (dayTasks.length > 3) {
        const more = makeEl(
          'span',
          'calendar-more',
          `+${dayTasks.length - 3}`
        );

        dayButton.append(more);
      }
    }

    dayButton.addEventListener('click', () => {
      selectedCalendarDate = dateKey;

      renderCalendarGrid();
      renderCalendarTaskList(dateKey);
    });

    calendarGrid.append(dayButton);
  }
}


/* ---------- RENDER TASKS ON SELECTED DATE ---------- */

function renderCalendarTaskList(dateKey) {
  calendarTaskList.replaceChildren();

  const selectedDate = new Date(`${dateKey}T00:00:00`);

  calendarSelectedDate.textContent =
    selectedDate.toLocaleDateString('en-US', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });

  const tasks = calendarTasks.filter(task => {
    return getCalendarTaskDate(task) === dateKey;
  });

  calendarTaskPanel.hidden = false;

  if (tasks.length === 0) {
    const empty = makeEl(
      'div',
      'calendar-empty',
      'No tasks scheduled for this date.'
    );

    calendarTaskList.append(empty);
    return;
  }

  tasks.sort((a, b) => {
    return new Date(a.due) - new Date(b.due);
  });

  tasks.forEach(task => {
    const status = calendarTaskStatus(task);

    const row = makeEl('article', 'calendar-task-item');

    const content = makeEl('div', 'calendar-task-content');

    const title = makeEl(
      'h4',
      'calendar-task-title',
      task.name || 'Untitled Task'
    );

    const dueDate = new Date(task.due);

    const time = makeEl(
      'p',
      'calendar-task-time',
      dueDate.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit'
      })
    );

    const statusBadge = makeEl(
      'span',
      `calendar-status-badge ${status}`,
      calendarStatusLabel(status)
    );

    content.append(title, time);

    const actions = makeEl('div', 'calendar-task-actions');

    // Memakai modal lama yang sudah ada.
    const detailButton = makeEl(
      'button',
      'calendar-task-open',
      'Overview'
    );

    detailButton.type = 'button';
    detailButton.dataset.bsToggle = 'modal';
    detailButton.dataset.bsTarget = '#taskModal';
    detailButton.dataset.taskId = String(task.id);

    detailButton.setAttribute(
      'aria-label',
      `View details for ${task.name || 'task'}`
    );

    actions.append(statusBadge, detailButton);

    row.append(content, actions);

    calendarTaskList.append(row);
  });

  // Aktifkan ikon Bootstrap/Lucide bila diperlukan.
  if (window.lucide) {
    window.lucide.createIcons({
      root: calendarTaskList
    });
  }
  calendarTaskList.scrollIntoView({ behavior: 'smooth', block: 'start' });
}


/* ---------- CALENDAR NAVIGATION ---------- */

$('calendarPrev').addEventListener('click', () => {
  calendarDate.setMonth(calendarDate.getMonth() - 1);

  selectedCalendarDate = null;
  calendarTaskPanel.hidden = true;

  renderCalendarGrid();
});

$('calendarNext').addEventListener('click', () => {
  calendarDate.setMonth(calendarDate.getMonth() + 1);

  selectedCalendarDate = null;
  calendarTaskPanel.hidden = true;

  renderCalendarGrid();
});

$('calendarToday').addEventListener('click', () => {
  calendarDate = new Date();

  const todayKey = calendarDateKey(calendarDate);

  selectedCalendarDate = todayKey;

  renderCalendarGrid();
  renderCalendarTaskList(todayKey);
});

$('calendarClose').addEventListener('click', () => {
  calendarTaskPanel.hidden = true;
  selectedCalendarDate = null;

  renderCalendarGrid();
});


/* ---------- FILTER INTEGRATION ---------- */

// taskcard_script.js mendaftarkan listener filter lebih dahulu.
// Listener ini membaca mode terbaru setelah tombol filter diklik.

$('filterBtn').addEventListener('click', () => {
  loadCalendarTasks();
});

// Gambar kalender awal.
renderCalendarGrid();
