import { API } from './utils_script.js';
import { apiGet, apiPost } from './api_script.js';
import { loadTeam } from './page_script.js';

(() => {
  const POLL_MS = 60_000;      // badge refresh interval

  const $ = (id) => document.getElementById(id);
  const btn      = $('inbox');
  const badge    = $('inbox-badge');
  const dropdown = $('inbox-dropdown');
  const list     = $('inbox-list');
  const skeleton = $('inbox-skeleton');
  const empty    = $('inbox-empty');
  const errorBox = $('inbox-error');

  // ---------- helpers ----------
  function timeAgo(iso) {
    const s = Math.max(0, Math.floor((Date.now() - new Date(iso)) / 1000));
    if (s < 60) return 'just now';
    const units = [['day', 86400], ['hour', 3600], ['min', 60]];
    for (const [name, secs] of units) {
      const n = Math.floor(s / secs);
      if (n >= 1) return `${n} ${name}${name !== 'min' && n > 1 ? 's' : ''} ago`;
    }
  }

  function show(el, visible) { el.hidden = !visible; }

  function setState(state) {
    // state: 'loading' | 'list' | 'empty' | 'error'
    show(skeleton, state === 'loading');
    show(list,     state === 'list');
    show(empty,    state === 'empty');
    show(errorBox, state === 'error');
  }

  // ---------- badge ----------
  async function refreshCount() {
    try {
      const { total } = await apiGet(`${API}/teams/inbox-count`);
      badge.textContent = total > 99 ? '99+' : total;
      show(badge, total > 0);
    } catch (err) {
      console.error('inbox count failed', err);
    }
    loadTeam();
  }

  // ---------- load + render ----------
  async function loadItems() {
    setState('loading');
    try {
      const [requests, outcomes, tasks] = await Promise.all([
        apiGet(`${API}/teams/join-request`),
        apiGet(`${API}/teams/join-notification`),
        apiGet(`${API}/teams/task-notification`),
      ]);

      const items = [
        ...requests.map((r) => ({
          type: 'join_request', id: r.id, at: r.requested_at,
          user: r.applicant_username, team: r.team_name,
        })),
        ...outcomes.map((r) => ({
          type: 'join_outcome', id: r.id, at: r.decided_at,
          team: r.team_name,
          status: r.status === 'accepted' ? 'accepted' : 'declined',
        })),
        ...tasks.map((r) => ({
          type: 'task_assigned', id: r.task_id, at: r.assigned_at,
          task: r.task_name, team: r.team_name,
        })),
      ].sort((a, b) => new Date(b.at) - new Date(a.at));

      render(items);
    } catch (err) {
      console.error('inbox load failed', err);
      setState('error');
    }
  }

  function render(items) {
    list.replaceChildren();
    for (const item of items) list.appendChild(buildItem(item));
    setState(items.length ? 'list' : 'empty');
  }

  function buildItem(item) {
    const node = $(`tpl-${item.type}`).content.firstElementChild.cloneNode(true);
    node.dataset.type = item.type;
    node.dataset.id = item.id;

    const slots = {
      user: item.user, team: item.team, status: item.status,
      task: item.task, time: timeAgo(item.at),
    };
    // textContent only -> usernames / team names can't inject HTML
    node.querySelectorAll('[data-slot]').forEach((el) => {
      el.textContent = slots[el.dataset.slot] ?? '';
    });
    return node;
  }

  function removeItem(node) {
    node.remove();
    if (!list.children.length) setState('empty');
    refreshCount();
  }

  // ---------- actions ----------
  const handlers = {
    accept:  (item) => apiPost(`${API}/teams/join-request/${item.dataset.id}/decision`, { decision: 'accept' }),
    decline:  (item) => apiPost(`${API}/teams/join-request/${item.dataset.id}/decision`, { decision: 'decline' }),
    'mark-read': (item) => {
      const id = Number(item.dataset.id);
      return item.dataset.type === 'join_outcome'
        ? apiPost(`${API}/teams/join-notification/seen`, { ids: [id] })
        : apiPost(`${API}/teams/task-notification/seen`, { taskIds: [id] });
    },
  };

  list.addEventListener('click', async (e) => {
    const actionBtn = e.target.closest('button[data-action]');
    if (!actionBtn) return;
    const item = actionBtn.closest('.inbox-item');
    const handler = handlers[actionBtn.dataset.action];
    if (!item || !handler) return;

    const buttons = item.querySelectorAll('button');
    buttons.forEach((b) => (b.disabled = true));
    try {
      await handler(item);
      removeItem(item);
    } catch (err) {
      console.error(err);
      buttons.forEach((b) => (b.disabled = false));
    }
  });

  $('inbox-mark-all').addEventListener('click', async () => {
    try {
      // Pending join requests are NOT cleared: they need Accept/Decline.
      await Promise.all([
        apiPost(`${API}/teams/join-notification/seen`),
        apiPost(`${API}/teams/task-notification/seen`),
      ]);
      await loadItems();
      refreshCount();
    } catch (err) {
      console.error(err);
    } finally {
      loadTeam({force: true});
    }
  });

  $('inbox-retry').addEventListener('click', loadItems);

  // ---------- dropdown open/close ----------
  function openDropdown() {
    show(dropdown, true);
    btn.setAttribute('aria-expanded', 'true');
    loadItems();
  }

  function closeDropdown() {
    show(dropdown, false);
    btn.setAttribute('aria-expanded', 'false');
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdown.hidden ? openDropdown() : closeDropdown();
  });

  document.addEventListener('click', (e) => {
    if (!dropdown.hidden && !dropdown.contains(e.target)) closeDropdown();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dropdown.hidden) { closeDropdown(); btn.focus(); }
  });

  // ---------- init ----------
  refreshCount();
  setInterval(refreshCount, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshCount();
  });
})();
