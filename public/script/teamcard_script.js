import { makeEl, makeProgress, dueText } from "./utils_script.js";

const CHEVRON =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';

const CHECK =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

export function createTeamCard(team) {
  const card = makeEl('div', 'team-card card-surface is-interactive');

  /* ---------- LEFT: avatar, name, role, task count ---------- */
  const left = makeEl('div', 'team-card-left');
  left.append(makeEl('div', 'team-avatar', team.name.charAt(0)));

  const info = makeEl('div', 'team-card-info');

  // stretched link: its ::after covers the whole card
  const name = makeEl('p', 'team-name');
  const teamLink = makeEl('a', 'team-card-link', team.name);
  teamLink.href = `/team?id=${encodeURIComponent(team.id)}`;
  name.append(teamLink);

  const meta = makeEl('p', 'team-meta');
  meta.append(makeEl('span', 'badge-status', team.role));

  const count = makeEl('p', 'team-task-count');
  if (team.task_total) {
    const icon = makeEl('span', 'team-task-count-icon');
    icon.innerHTML = CHECK;
    count.append(icon, makeEl('span', '', `${team.task_done}/${team.task_total} tasks done`));
  } else {
    count.textContent = 'No tasks yet';
    count.classList.add('is-empty');
  }

  info.append(name, meta, count);
  left.append(info);

  /* ---------- RIGHT: urgent task ---------- */
  const right = makeEl('div', 'team-card-right');
  right.append(makeEl('p', 'team-urgent-label', 'Urgent task'));

  if (team.next_task_id) {
    const text = dueText(team.next_task_due);
    const overdue = new Date(team.next_task_due) < new Date();
    const date = new Date(team.next_task_due)
      .toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

    const due = makeEl('p', 'team-due');
    due.append(
      makeEl('span', 'team-due-task', team.next_task_name),
      makeEl('span', overdue ? 'badge-status is-danger' : 'badge-status is-warning', text),
      makeEl('span', 'team-due-sep', '|'),
      makeEl('span', 'team-due-date', date)
    );

    const pct = team.total ? Math.round((team.done / team.total) * 100) : 0;
    const state = pct === 100 && team.total ? 'is-done'
                : pct > 0 ? 'is-progress'
                : '';
    const badge = state === 'is-done' ? ' is-success'
                : state === 'is-progress' ? ' is-warning'
                : '';

    const progress = makeEl('div', `team-progress ${state}`.trim());
    const head = makeEl('div', 'team-progress-head');
    head.append(
      makeEl('span', 'team-progress-label',
        team.total ? `${team.done}/${team.total} items` : 'No checklist'),
      makeEl('span', `badge-status${badge}`.trim(), team.total ? `${pct}%` : '—')
    );
    progress.append(head, makeProgress(team.done, team.total));

    const btn = makeEl('a', 'btn btn-quiet team-task-btn', 'View task');
    btn.href = `/task?id=${encodeURIComponent(team.next_task_id)}`;
    btn.insertAdjacentHTML('beforeend', CHEVRON);

    right.append(due, progress, btn);
  } else {
    right.append(makeEl('p', 'team-due is-empty', 'No upcoming tasks'));
  }

  /* ---------- arrow ---------- */
  const arrow = makeEl('span', 'team-card-arrow');
  arrow.innerHTML = CHEVRON;

  card.append(left, right, arrow);
  return card;
}