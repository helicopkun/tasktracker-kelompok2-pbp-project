import { API, $, tampilPesan, themeScript, showLoading, hideLoading, makeEl } from './utils_script.js';
import { sidebar_script, checkLogin, loadUsername, loadTeam } from './page_script.js';
import { apiGet, apiPost, apiPut, apiDelete, handleError, loginUrl } from './api_script.js';
import { createTeamCard } from './teamcard_script.js';
import { loadTasksCard } from './taskcard_script.js';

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
    if (params.get('action') === 'new') {
      showCreateView();

    } else if (params.get('action') === 'join') {
      showJoinView();

    } else if (params.has('id') && params.get('action') === 'edit') {
      const id = params.get('id');
      showEditView(id);

    } else if (params.has('id')) {
      const id = params.get('id');
      showDetailView(id);

    } else {
      showListView();
    }

  } catch (err) {
    handleError(err)
  }
}

startPage();

const listView = $('listView');
const detailView = $('detailView');
const createView = $('createView');
const joinView = $('joinView');
const editView = $('editView');

function showOnly(view) {
  for (const v of [listView, detailView, createView, joinView, editView]) v.hidden = (v !== view);
}

async function showListView() {
  showOnly(listView);
  const teams = await apiGet(`${API}/teams-card`);
  $('teamContainer').replaceChildren(...teams.map(createTeamCard));
  if (teams.length === 0) {
      $('pesanTeam').hidden = false;
      tampilPesan($('pesanTeam'), 'You havent joined a team');
      return;
    }
  const pending = await apiGet(`${API}/teams/pending`);
  
  if (pending.length === 0) $('teamPending').hidden = true;
  else {
    $('teamPending').hidden = false;
    const container = $("teamPendingContainer");

    container.innerHTML = ""; // clear placeholder ("Tes item 1")

    pending.forEach((team) => {
      const item = document.createElement("div");
      item.className = "pending-item";
      item.dataset.id = team.id;

      const name = document.createElement("strong");
      name.textContent = team.name;

      const date = document.createElement("small");
      date.textContent = new Date(team.requested_at).toLocaleString();

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cancel-btn";
      btn.textContent = "Cancel";

      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try {
          await apiDelete(`${API}/teams/request/${team.id}`);
          item.remove();
          if (!container.children.length) {
            $('teamPending').hidden = true;
          }
        } catch (err) {
          btn.disabled = false;
          alert(err.status === 404 ? "Request no longer exists" : err.message);
        }
      });

      item.append(name, " ", date, " ", btn);
      container.appendChild(item);
    });
  }

}

async function showDetailView(id) {
  showOnly(detailView);
  $('btnNewTask').onclick = () => location.replace(`/task?team=${encodeURIComponent(id)}&action=new`);
  showLoading();
  try {
    const data = await apiGet(`${API}/teams/${encodeURIComponent(id)}`);
    renderDetail(data);

    loadTasksCard('team', {
      url: `${API}/teams/${encodeURIComponent(id)}/tasks`,
      normalize: (rows) => rows.map((t) => ({
        ...t,
        owner: t.owner_username,
        team_id: null,   // null makes the card show the username instead of "From: ..."
        total: t.details.length,
        done: t.details.filter((d) => d.done).length,
      })),
    });
  } catch (err) {
    handleError(err);
  } finally {
    hideLoading();
  }
}

function showCreateView() {
  showOnly(createView);
  $('createForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const form = e.currentTarget;
    const submitBtn = $('btnCreateSubmit');
    const warning = $('createWarning');
    const success = $('createSuccess');
    const createName = $('createName').value.trim();

    warning.hidden = true;
    success.hidden = true;

    if (!createName) {
      tampilPesan(warning, 'Please enter a team name');
      return;
    }

    submitBtn.disabled = true;
    showLoading();

    try {
      const data = await apiPost(`${API}/teams/new`, { team_name: createName });

      tampilPesan(success, `Successfully created ${data.team.name}, check it out`);
      success.scrollIntoView({ behavior: 'smooth', block: 'start' });
      form.reset();
    } catch (err) {
      tampilPesan(warning, err.message);
      warning.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } finally {
      loadTeam({force: true})
      hideLoading();
      submitBtn.disabled = false;
    }
  });

}

function showJoinView() {
  showOnly(joinView);
  $('joinForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const form = e.currentTarget;
    const submitBtn = $('btnJoinSubmit');
    const warning = $('joinWarning');
    const success = $('joinSuccess');
    const joinCode = $('joinCode').value.trim();

    warning.hidden = true;
    success.hidden = true;

    if (!joinCode) {
      tampilPesan(warning, 'Please enter a join code');
      return;
    }

    submitBtn.disabled = true;
    showLoading();

    try {
      const data = await apiPost(`${API}/teams/join-request`, { join_code: joinCode });

      tampilPesan(success, `Successfully requested to join ${data.team_name}, please wait until you get accepted`);
      success.scrollIntoView({ behavior: 'smooth', block: 'start' });
      form.reset();
    } catch (err) {
      tampilPesan(warning, err.message);
      warning.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } finally {
      hideLoading();
      submitBtn.disabled = false;
    }
  });
}

function showEditView(id) {
  showOnly(editView);
  $('editCancel').href = `/team?id=${encodeURIComponent(id)}`;
}

function createAvatar(member) {
  const box = makeEl('span', 'team-member-icon');

  const fallback = () => {
    const icon = makeEl('i', 'bi bi-person-fill');
    icon.setAttribute('aria-hidden', 'true');
    box.replaceChildren(icon);
  };

  if (member.avatar_url) {
    const img = document.createElement('img');
    img.src = member.avatar_url;
    img.alt = '';
    img.loading = 'lazy';
    img.onerror = fallback;
    box.append(img);
  } else {
    fallback();
  }
  return box;
}

function createMemberItem(member) {
  const li = makeEl('li', 'team-member-item');

  const identity = makeEl('div', 'team-member-identity');

  identity.append(createAvatar(member), makeEl('span', 'team-member-name', member.name));

  li.append(identity, makeEl('span', 'team-member-role', member.role));
  return li;
}

function renderDetail(data) {
  $('detailTeamName').textContent = data.name;

  // join_code can be null if you hid it from non-leaders
  $('detailTeamCode').textContent = data.join_code ? `Code: ${data.join_code}` : '';

  $('memberCount').textContent = data.members.length;
  $('memberList').replaceChildren(...data.members.map(createMemberItem));

  const isOwner = data.my_role === 'owner';   // use whatever value your role column stores
  const isAdmin = data.my_role === 'admin';
  const btnEditTeam = $('btnEditTeam');
  btnEditTeam.hidden   = !isOwner && !isAdmin;
  $('btnDeleteTeam').hidden = !isOwner;
  $('btnLeaveTeam').hidden  = isOwner;

  btnEditTeam.onclick = () => location.replace(`/team?id=${encodeURIComponent(data.id)}&action=edit`);

}


(function initMemberSidebar() {
    const layout = document.getElementById('teamDetailLayout');
    const sidebar = document.getElementById('memberSidebar');
    const backdrop = document.getElementById('memberSidebarBackdrop');
    const btnToggle = document.getElementById('btnToggleMembers');
    const btnClose = document.getElementById('btnCloseMembers');
    if (!layout || !sidebar || !btnToggle) return;

    const mq = window.matchMedia('(max-width: 991.98px)');

    function syncAria() {
        const expanded = mq.matches
            ? sidebar.classList.contains('is-open')
            : !layout.classList.contains('is-members-collapsed');
        btnToggle.setAttribute('aria-expanded', String(expanded));
    }

    function toggleSidebar() {
        if (mq.matches) {
            const open = !sidebar.classList.contains('is-open');
            sidebar.classList.toggle('is-open', open);
            backdrop?.classList.toggle('is-open', open);
        } else {
            layout.classList.toggle('is-members-collapsed');
        }
        syncAria();
    }

    function closeSidebar() {
        if (mq.matches) {
            sidebar.classList.remove('is-open');
            backdrop?.classList.remove('is-open');
        } else {
            layout.classList.add('is-members-collapsed');
        }
        syncAria();
    }

    btnToggle.addEventListener('click', toggleSidebar);
    btnClose?.addEventListener('click', closeSidebar);
    backdrop?.addEventListener('click', closeSidebar);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && mq.matches && sidebar.classList.contains('is-open')) {
            closeSidebar();
        }
    });
    mq.addEventListener('change', () => {
        sidebar.classList.remove('is-open');
        backdrop?.classList.remove('is-open');
        syncAria();
    });
    syncAria();
})();


// const li = document.createElement('li');
// li.className = 'team-member-item';

// const identity = document.createElement('div');
// identity.className = 'team-member-identity';

// const icon = document.createElement('i');
// icon.className = 'bi bi-person-fill team-member-icon';
// icon.setAttribute('aria-hidden', 'true');

// const nameMember = document.createElement('span');
// nameMember.className = 'team-member-name';
// nameMember.textContent = member.name;

// identity.append(icon, nameMember);

// const role = document.createElement('span');
// role.className = 'team-member-role';
// role.textContent = member.role;

// li.append(identity, role);
// memberList.appendChild(li);