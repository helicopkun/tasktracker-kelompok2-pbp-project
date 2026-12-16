import { API, $, tampilPesan, themeScript, showLoading, hideLoading, makeEl } from './utils_script.js';
import { sidebar_script, checkLogin, loadUsername, loadTeam, showWarningPopup } from './page_script.js';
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
  } else {
    $('pesanTeam').hidden = true;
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
        }))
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
      loadTeam({ force: true })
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

// Urutan tampil: owner (0) -> admin (1) -> member (2)
const ROLE_RANK = { owner: 0, admin: 1, member: 2 };

// Sesuaikan endpoint berikut jika rute backend berbeda
const EDIT_TEAM_API = {
  rename: (teamId) => `${API}/teams/${encodeURIComponent(teamId)}`,
  changeRole: (teamId, memberId) => `${API}/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(memberId)}`,
  kick: (teamId, memberId) => `${API}/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(memberId)}`,
};

function makeRoleBadge(role) {
  const safeRole = (role || 'member').toLowerCase();
  return makeEl('span', `role-badge is-${safeRole}`, safeRole);
}

async function showEditView(id) {
  showOnly(editView);

  const backHref = `/team?id=${encodeURIComponent(id)}`;
  $('editCancel').href = backHref;
  $('editCancelFooter').href = backHref;

  const warning = $('editWarning');
  const success = $('editSuccess');
  const form = $('editTeamForm');
  const nameInput = $('editTeamName');
  const codeInput = $('editTeamCode');
  const copyBtn = $('btnCopyJoinCode');
  const submitBtn = $('btnEditSubmit');
  const memberList = $('editMemberList');

  warning.hidden = true;
  success.hidden = true;

  let currentTeam = null;

  function showBanner(el, msg) {
    warning.hidden = true;
    success.hidden = true;
    tampilPesan(el, msg);
  }

  function renderEditMembers() {
    const myRole = currentTeam.my_role;
    const isOwner = myRole === 'owner';
    const isAdmin = myRole === 'admin';

    const sorted = [...currentTeam.members].sort((a, b) => {
      const rankDiff = (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9);
      return rankDiff !== 0 ? rankDiff : a.name.localeCompare(b.name);
    });

    $('editMemberCount').textContent = sorted.length;
    memberList.replaceChildren();

    sorted.forEach((member) => {
      const li = makeEl('li', 'team-edit-member-row');

      // Kiri: Avatar + Nama + Badge Role
      const info = makeEl('div', 'team-edit-member-info');
      const meta = makeEl('div', 'team-edit-member-meta');
      meta.append(
        makeEl('span', 'team-edit-member-name', member.name),
        makeRoleBadge(member.role)
      );
      info.append(createAvatar(member), meta);

      // Kanan: Tombol aksi sesuai hierarki (owner > admin > member)
      const controls = makeEl('div', 'team-member-controls');

      const canChangeRole = isOwner && member.role !== 'owner';
      const canKick =
        (isOwner && member.role !== 'owner') ||
        (isAdmin && member.role === 'member');

      if (canChangeRole) {
        const nextRole = member.role === 'admin' ? 'member' : 'admin';
        const isPromoting = nextRole === 'admin';

        const roleBtn = makeEl('button', 'btn btn-quiet btn-member-role');
        roleBtn.type = 'button';
        roleBtn.innerHTML = isPromoting
          ? '<i class="bi bi-arrow-up-circle" aria-hidden="true"></i><span>Promote</span>'
          : '<i class="bi bi-arrow-down-circle" aria-hidden="true"></i><span>Demote</span>';

        roleBtn.addEventListener('click', async () => {
          const actionLabel = isPromoting ? 'promote' : 'demote';
          const ok = await showWarningPopup(
            `Are you sure you want to ${actionLabel} ${member.name} to ${nextRole}?`
          );
          if (!ok) return;

          roleBtn.disabled = true;
          try {
            showLoading();
            await apiPut(EDIT_TEAM_API.changeRole(currentTeam.id, member.member_id), { role: nextRole });
            member.role = nextRole;
            showBanner(success, `${member.name} is now ${nextRole}.`);
          } catch (err) {
            roleBtn.disabled = false;
            showBanner(warning, err.message);
          } finally {
            renderEditMembers();
            hideLoading();
          }
        });

        controls.append(roleBtn);
      }

      if (canKick) {
        const kickBtn = makeEl('button', 'btn btn-delete btn-member-kick');
        kickBtn.type = 'button';
        kickBtn.innerHTML = '<i class="bi bi-person-dash" aria-hidden="true"></i><span>Kick</span>';

        kickBtn.addEventListener('click', async () => {
          const ok = await showWarningPopup(
            `Are you sure you want to kick ${member.name} from ${currentTeam.name}?`
          );
          if (!ok) return;

          kickBtn.disabled = true;
          try {
            showLoading();
            await apiDelete(EDIT_TEAM_API.kick(currentTeam.id, member.member_id));
            currentTeam.members = currentTeam.members.filter((m) => m.id !== member.member_id);
            showBanner(success, `${member.name} has been removed from the team.`);
          } catch (err) {
            kickBtn.disabled = false;
            showBanner(warning, err.message);
          } finally {
            renderEditMembers();
            hideLoading();
          }
        });

        controls.append(kickBtn);
      }

      if (!canChangeRole && !canKick) {
        const lockLabel = member.role === 'owner' ? 'Team Owner' : 'No actions';
        controls.append(makeEl('span', 'team-member-locked', lockLabel));
      }

      li.append(info, controls);
      memberList.append(li);
    });
  }

  showLoading();
  try {
    currentTeam = await apiGet(`${API}/teams/${encodeURIComponent(id)}`);

    const isOwner = currentTeam.my_role === 'owner';
    const isAdmin = currentTeam.my_role === 'admin';

    // Cegah member biasa membuka ?action=edit lewat URL langsung
    if (!isOwner && !isAdmin) {
      form.hidden = true;
      showBanner(warning, 'You do not have permission to edit this team.');
      return;
    }

    form.hidden = false;
    nameInput.value = currentTeam.name || '';
    codeInput.value = currentTeam.join_code || '—';

    // Badge role user saat ini di header
    const badge = $('editMyRoleBadge');
    badge.textContent = currentTeam.my_role;
    badge.className = `role-badge is-${currentTeam.my_role}`;

    // Sesuaikan hak akses rename & label hint
    nameInput.disabled = !isOwner;
    $('editNameRequired').hidden = !isOwner;
    $('editNameHint').hidden = isOwner;
    submitBtn.hidden = !isOwner;
    $('editCancelFooter').textContent = isOwner ? 'Cancel' : 'Done';
    $('editTeamSubtitle').textContent = isOwner
      ? 'Rename your team, promote or demote admins, and manage members.'
      : 'As an admin, you can remove regular members from this team.';
    $('editMemberHint').textContent = isOwner
      ? 'Promote, demote, or kick members'
      : 'Admins can only kick regular members';

    // Copy join code
    copyBtn.onclick = async () => {
      if (!currentTeam.join_code) return;
      try {
        await navigator.clipboard.writeText(currentTeam.join_code);
        copyBtn.innerHTML = '<i class="bi bi-check2" aria-hidden="true"></i>';
        setTimeout(() => {
          copyBtn.innerHTML = '<i class="bi bi-copy" aria-hidden="true"></i>';
        }, 1500);
      } catch { /* clipboard tidak tersedia */ }
    };

    renderEditMembers();

    // Submit rename (khusus Owner)
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!isOwner) return;

      const newName = nameInput.value.trim();
      if (!newName) {
        showBanner(warning, 'Team name cannot be empty.');
        return;
      }
      if (newName === currentTeam.name) {
        showBanner(warning, 'No changes to save.');
        return;
      }

      submitBtn.disabled = true;
      showLoading();
      try {
        await apiPut(EDIT_TEAM_API.rename(currentTeam.id), { team_name: newName });
        currentTeam.name = newName;
        loadTeam({ force: true });
        showBanner(success, 'Team name updated successfully.');
      } catch (err) {
        showBanner(warning, err.message);
      } finally {
        hideLoading();
        submitBtn.disabled = false;
      }
    };

    lucide.createIcons();
  } catch (err) {
    handleError(err);
  } finally {
    hideLoading();
  }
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
  const btnleaveTeam = $('btnLeaveTeam')
  const btnEditTeam = $('btnEditTeam');
  const btnDeleteTeam = $('btnDeleteTeam');

  const isOwner = data.my_role === 'owner';   // use whatever value your role column stores
  const isAdmin = data.my_role === 'admin';

  btnEditTeam.hidden = !isOwner && !isAdmin;
  btnDeleteTeam.hidden = !isOwner;
  btnleaveTeam.hidden = isOwner;

  btnDeleteTeam.addEventListener('click', async () => {
    const ok = await showWarningPopup(`Are you sure you want to delete ${data.name}`)
    if (ok) {
      await apiDelete(`${API}/teams/${encodeURIComponent(data.id)}`);
      location.replace(`/team`);
      loadTeam({force:true});
    }
  });

  btnleaveTeam.addEventListener('click', async () => {
    const ok = await showWarningPopup(`Are you sure you want to leave ${data.name}`)
    if (ok) {
      await apiDelete(`${API}/teams/leave/${encodeURIComponent(data.id)}`);
      location.replace(`/team`);
      loadTeam({force:true});
    }
  });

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