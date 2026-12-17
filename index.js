const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const app = express();

const db = require('./database');

const API = '/api/task-track'
const path = require('path');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.use(cookieParser());
app.set('trust proxy', 1);
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const bcrypt = require('bcrypt');

const mailer = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 465,
  secure: true,
  auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
});

const hashOtp = (code) =>
  crypto.createHmac('sha256', process.env.OTP_SECRET).update(code).digest('hex');

function setAuthCookie(res, userId, days = 30) {
  const token = jwt.sign({ uid: userId }, process.env.JWT_SECRET, { expiresIn: `${days}d` });
  res.cookie('token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 24 * days,
  });
}

async function sendOtp(userId, email, purpose = 'verify') {
  const { rows: last } = await db.query(
    `SELECT 1 FROM email_otps WHERE user_id = $1 AND created_at > now() - interval '60 seconds'`,
    [userId]
  );
  if (last.length) throw { status: 429, pesan: 'Please wait 60 seconds before requesting a new code' };

  const code = crypto.randomInt(0, 1000000).toString().padStart(6, '0');

  await db.query('DELETE FROM email_otps WHERE user_id = $1', [userId]);
  await db.query(
    `INSERT INTO email_otps (user_id, code_hash, purpose, expires_at)
     VALUES ($1, $2, $3, now() + interval '10 minutes')`,
    [userId, hashOtp(code), purpose]
  );

  await mailer.sendMail({
    from: `"TaskTracker" <${process.env.GMAIL_USER}>`,
    to: email,
    subject: purpose === 'reset' ? 'Your password reset code' : 'Your verification code',
    text: `Your code is ${code}. It expires in 10 minutes. If you didn't request it, ignore this email.`,
  });
}

app.post(`${API}/register`, async (req, res) => {
  const { username, email, password } = req.body;
  if (!/^\S+@\S+\.\S+$/.test(email || '')) {
    return res.status(400).json({ pesan: 'Invalid email' });
  }
  try {
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await db.query(
      'INSERT INTO users (username, email, password) VALUES ($1, $2, $3) RETURNING id',
      [username, email.toLowerCase(), hash]
    );
    await sendOtp(rows[0].id, email);
    res.json({ needsVerification: true, email });
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ pesan: 'Username or email already taken' });
    if (err.status) return res.status(err.status).json({ pesan: err.message });
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/verify-otp`, async (req, res) => {
  const { email, code } = req.body;
  try {
    const { rows } = await db.query(
     `SELECT u.id, u.username, u.password, o.id AS otp_id, o.code_hash, o.purpose, o.attempts, o.expires_at
      FROM users u JOIN email_otps o ON o.user_id = u.id
      WHERE u.email = $1`,
      [(email || '').toLowerCase()]
    );
    const row = rows[0];
    if (!row || new Date(row.expires_at) < new Date()) {
      return res.status(400).json({ pesan: 'Code expired. Please request a new one.' });
    }
    if (row.attempts >= 5) {
      return res.status(429).json({ pesan: 'Too many attempts. Request a new code.' });
    }

    const a = Buffer.from(hashOtp(String(code)));
    const b = Buffer.from(row.code_hash);
    if (!crypto.timingSafeEqual(a, b)) {
      await db.query('UPDATE email_otps SET attempts = attempts + 1 WHERE id = $1', [row.otp_id]);
      return res.status(400).json({ pesan: 'Wrong code' });
    }

    await db.query('DELETE FROM email_otps WHERE user_id = $1', [row.id]);
    if (row.purpose === 'reset') {
      return res.json({ resetToken: makeResetToken(row) });
    }
    await db.query('UPDATE users SET email_verified = true WHERE id = $1', [row.id]);

    setAuthCookie(res, row.id);
    res.json({ username: row.username });
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/resend-otp`, async (req, res) => {
  const { email } = req.body;
  try {
    const { rows } = await db.query('SELECT id FROM users WHERE email = $1', [(email || '').toLowerCase()]);
    if (rows.length) await sendOtp(rows[0].id, email);
    res.json({ ok: true });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ pesan: err.message });
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/login`, async (req, res) => {
  const { username, password } = req.body;
  try {
    const { rows } = await db.query(
      `SELECT id, username, password, email, email_verified 
      FROM users 
      WHERE username = $1 OR LOWER(email) = LOWER($1)
      LIMIT 1`,
      [username]
    );
    const user = rows[0];
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(400).json({ pesan: 'Invalid username or password!' });
    }
    if (!user.email_verified) {
      if (user.email) await sendOtp(user.id, user.email).catch(() => {});
      return res.json({ needsVerification: true, email: user.email });
    }
    setAuthCookie(res, user.id, 1);
    res.json({ username: user.username });
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/logout`, (req, res) => {
  res.clearCookie('token');
  res.json({ ok: true });
});

const RESET_SECRET = process.env.JWT_SECRET + ':reset';

const pwFingerprint = (passwordHash) =>
  crypto.createHmac('sha256', process.env.OTP_SECRET).update(passwordHash).digest('hex').slice(0, 16);

const makeResetToken = (user) =>
  jwt.sign({ uid: user.id, pwf: pwFingerprint(user.password) }, RESET_SECRET, { expiresIn: '10m' });

app.post(`${API}/change-password`, async (req, res) => {
  const email = String(req.body.email || '').toLowerCase();
  
  try {
    const { rows } = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (!rows.length) {
      return res.status(404).json({ pesan: 'No account found with that email.' });
    }
    await sendOtp(rows[0].id, email, 'reset');
    res.json({ ok: true });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ pesan: err.message });
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/reset-password`, async (req, res) => {
  const { resetToken, password } = req.body;
  try {
    let payload;
    try {
      payload = jwt.verify(String(resetToken), RESET_SECRET);
    } catch {
      return res.status(400).json({ pesan: 'Reset session expired. Please start again. 1st' });
    }

    const { rows } = await db.query('SELECT id, password FROM users WHERE id = $1', [payload.uid]);
    const user = rows[0];
    if (!user || pwFingerprint(user.password) !== payload.pwf) {
      return res.status(400).json({ pesan: 'Reset session expired. Please start again. 2nd' });
    }

    const hash = await bcrypt.hash(password, 10);
  
    const result = await db.query(
      `UPDATE users SET password = $1, email_verified = true
       WHERE id = $2 AND password = $3`,
      [hash, user.id, user.password]
    );
    if (!result.rowCount) {
      return res.status(400).json({ pesan: 'Reset session expired. Please start again. 3rd' });
    }

    res.clearCookie('token');
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});



//Security Login | Middleware
function requireLogin(req, res, next) {
  try {
    const payload = jwt.verify(req.cookies.token, process.env.JWT_SECRET);
    req.userId = payload.uid;
    next();
  } catch {
    res.status(401).json({ pesan: 'You havent logged in' });
  }
}



//Require login APIs
// GET APIs
app.get(`${API}/me`, requireLogin, async (req, res) => {
  try {
    const { rows } = await db.query(
      'SELECT username FROM users WHERE id=$1', 
      [req.userId]
    )
    res.json(rows[0]);

  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});


// Shared visibility rule (matches the /stats rule that gives 13)
const visibilityWhere = (scope = 'all') => {
  const personal = `(t.team_id IS NULL AND t.owner_id = $1)`;
  const team = `(
    t.team_id IN (SELECT team_id FROM team_members WHERE member_id = $1)
    AND (
      -- fixed assignee: assigned to me
      EXISTS (SELECT 1 FROM task_assignees a
              WHERE a.task_id = t.id AND a.user_id = $1)
      -- wildcard: nobody assigned = for everyone in the team
      OR NOT EXISTS (SELECT 1 FROM task_assignees a
                     WHERE a.task_id = t.id)
    )
  )`;
  return scope === 'personal' ? personal
       : scope === 'team' ? team
       : `(${personal} OR ${team})`;
};

app.get(`${API}/stats`, requireLogin, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT
         COUNT(*)::int AS total,
         (COUNT(*) FILTER (WHERE NOT t.finished))::int AS in_progress,
         (COUNT(*) FILTER (WHERE t.finished))::int AS completed
       FROM tasks t
       WHERE ${visibilityWhere('all')}`,
      [req.userId]
    );
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/tasks`, requireLogin, async (req, res) => {
  const { scope = 'all' } = req.query;
  try {
    const { rows } = await db.query(
      `SELECT t.id, t.name, t.due, t.team_id, t.description, t.finished,
              COALESCE(tm.name, 'Personal') AS owner,
              COUNT(td.task_id)::int AS total,
              (COUNT(td.task_id) FILTER (WHERE td.done))::int AS done,
              EXISTS (
                SELECT 1 FROM team_members m
                WHERE m.team_id = t.team_id
                  AND m.member_id = $1
                  AND m.role IN ('owner', 'admin')
              ) AS can_manage
       FROM tasks t
       LEFT JOIN teams tm ON tm.id = t.team_id
       LEFT JOIN task_details td ON td.task_id = t.id
       WHERE ${visibilityWhere(scope)}
       GROUP BY t.id, tm.name
       ORDER BY t.finished ASC, t.due ASC`,
      [req.userId]
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

const TASK_SELECT = `
  SELECT
    t.id, t.name, t.description, t.due, t.finished,
    t.team_id, tm.name AS team_name,
    t.owner_id, ou.username AS owner_username, ou.avatar_url AS owner_avatar_url,
    (t.owner_id = $1
      OR COALESCE(my.role IN ('owner', 'admin'), false)) AS can_manage,
    COALESCE(d.items, '[]'::json) AS details,
    COALESCE(a.items, '[]'::json) AS assignees
  FROM tasks t
  JOIN users ou ON ou.id = t.owner_id
  LEFT JOIN teams tm ON tm.id = t.team_id
  LEFT JOIN team_members my ON my.team_id = t.team_id AND my.member_id = $1
  LEFT JOIN LATERAL (
    SELECT json_agg(json_build_object(
             'id', td.id,
             'task_id', td.task_id,
             'name', td.name,
             'description', td.description,
             'done', td.done,
             'completed_at', td.completed_at,
             'completed_by_user_id', td.completed_by_user_id,
             'completed_by_username', cu.username
           ) ORDER BY td.done, td.id) AS items
    FROM task_details td
    LEFT JOIN users cu ON cu.id = td.completed_by_user_id
    WHERE td.task_id = t.id
  ) d ON true
  LEFT JOIN LATERAL (
    SELECT json_agg(json_build_object(
             'id', u.id,
             'username', u.username,
             'avatar_url', u.avatar_url
           ) ORDER BY u.username) AS items
    FROM task_assignees ta
    JOIN users u ON u.id = ta.user_id
    WHERE ta.task_id = t.id
  ) a ON true
`;

const VISIBLE = `((t.team_id IS NULL AND t.owner_id = $1) OR my.member_id IS NOT NULL)`;

const shapeTask = (t) => ({
  ...t,
  for_everyone: t.team_id !== null && t.assignees.length === 0,
  total: t.details.length,
  done: t.details.filter((d) => d.done).length,
});

async function getTask(userId, taskId) {
  const { rows } = await db.query(
    `${TASK_SELECT} WHERE t.id = $2 AND ${VISIBLE}`,
    [userId, taskId]
  );
  return rows[0] ? shapeTask(rows[0]) : null;
}

const LVL = { owner: 3, admin: 2, member: 1 };

async function getTeamRole(q, teamId, userId) {
  const { rows } = await q.query(`
    SELECT role FROM (
      SELECT 'owner' AS role, 0 AS prio FROM teams WHERE id = $1 AND owner_id = $2
      UNION ALL
      SELECT role, 1 AS prio FROM team_members WHERE team_id = $1 AND member_id = $2
    ) x
    ORDER BY prio
    LIMIT 1`, [teamId, userId]);
  return rows[0]?.role ?? null;
}

async function getAssignableIds(q, teamId, myRole) {
  const { rows } = await q.query(`
    SELECT DISTINCT ON (member_id) member_id, role FROM (
      SELECT owner_id AS member_id, 'owner' AS role, 0 AS prio FROM teams WHERE id = $1
      UNION ALL
      SELECT member_id, role, 1 AS prio FROM team_members WHERE team_id = $1
    ) x
    ORDER BY member_id, prio`, [teamId]);
  const myLvl = LVL[myRole] ?? 1;
  return new Set(
    rows.filter(r => (LVL[r.role] ?? 1) <= myLvl).map(r => Number(r.member_id))
  );
}

async function resolveAssignees(q, { teamId, role, userId, requested }) {
  if (teamId === null) return { ids: [], allowed: new Set() };   // personal task: no assignees

  const allowed = await getAssignableIds(q, teamId, role);
  let ids = Array.isArray(requested) ? [...new Set(requested.map(Number))] : [];
  if (ids.some(id => !allowed.has(id))) return { error: 'Invalid assignee' };
  if (!ids.length && role !== 'owner') ids = [userId];
  return { ids, allowed };
}

async function saveAssignees(client, { taskId, teamId, role, allowed, ids }) {
  if (role === 'owner') {
    await client.query(`DELETE FROM task_assignees WHERE task_id = $1`, [taskId]);
  } else {
    await client.query(
      `DELETE FROM task_assignees WHERE task_id = $1 AND user_id = ANY($2::int[])`,
      [taskId, [...allowed]]
    );
  }
  if (ids.length) {
    await client.query(`
      INSERT INTO task_assignees (task_id, team_id, user_id)
      SELECT $1::bigint, $2::int, u FROM unnest($3::int[]) AS u
      ON CONFLICT DO NOTHING`, [taskId, teamId, ids]);
  }
}

async function getTaskAccess(q, taskId, userId) {
  const { rows } = await q.query(`
    SELECT t.team_id FROM tasks t
    WHERE t.id = $1
      AND (
        (t.team_id IS NULL AND t.owner_id = $2)
        OR t.team_id IN (
          SELECT id FROM teams WHERE owner_id = $2
          UNION
          SELECT team_id FROM team_members WHERE member_id = $2
        )
      )`, [taskId, userId]);
  return rows[0] ?? null;
}

app.get(`${API}/tasks/assignee`, requireLogin, async (req, res) => {
  try {
    const { rows } = await db.query(`
      WITH members AS (
        SELECT DISTINCT ON (team_id, member_id) team_id, member_id, role
        FROM (
          SELECT id AS team_id, owner_id AS member_id, 'owner' AS role, 0 AS prio
          FROM teams
          UNION ALL
          SELECT team_id, member_id, role, 1 AS prio
          FROM team_members
        ) x
        ORDER BY team_id, member_id, prio
      ),
      ranked AS (
        SELECT team_id, member_id, role,
               CASE role WHEN 'owner' THEN 3 WHEN 'admin' THEN 2 ELSE 1 END AS lvl
        FROM members
      )
      SELECT t.id   AS team_id,
             t.name AS team_name,
             me.role AS my_role,
             me.member_id AS my_id,            -- was me.id (no such column in "ranked")
             json_agg(
               json_build_object(
                 'member_id', r.member_id,
                 'username',  u.username,
                 'role',      r.role
               ) ORDER BY u.username
             ) AS assignees
      FROM ranked me
      JOIN teams t  ON t.id = me.team_id
      JOIN ranked r ON r.team_id = me.team_id AND r.lvl <= me.lvl
      JOIN users u  ON u.id = r.member_id
      WHERE me.member_id = $1
      GROUP BY t.id, t.name, me.role, me.member_id   -- me.member_id added
      ORDER BY t.name`, [req.userId]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/tasks/:id`, requireLogin, async (req, res) => {
  const taskId = Number(req.params.id);
  if (!Number.isInteger(taskId)) return res.status(400).json({ pesan: 'This task doesnt exist' });

  try {
    const task = await getTask(req.userId, taskId);
    if (!task) return res.status(404).json({ pesan: 'This task doesnt exist' });
    res.json(task);
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/teams`, requireLogin, async (req, res) => {
  try {
    const query = `
    SELECT t.*
    FROM teams t
    JOIN team_members tm ON t.id = tm.team_id
    WHERE tm.member_id = $1
    ORDER BY tm.joined_at DESC`;
    const { rows } = await db.query(query, [req.userId]);
    res.json(rows);

  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/teams-card`, requireLogin, async (req, res) => {
  try {
    const query = `
      SELECT
        t.id,
        t.name,
        tm.role,
        nt.id   AS next_task_id,
        nt.name AS next_task_name,
        nt.due  AS next_task_due,
        nt.finished AS next_task_finished,
        COALESCE(nt.total, 0) AS total,
        COALESCE(nt.done, 0)  AS done,
        tc.task_total,
        tc.task_done
      FROM team_members tm
      JOIN teams t ON t.id = tm.team_id
      LEFT JOIN LATERAL (
        SELECT
          tk.id,
          tk.name,
          tk.due,
          tk.finished,
          COUNT(td.id)::int AS total,
          (COUNT(td.id) FILTER (WHERE td.done))::int AS done
        FROM tasks tk
        LEFT JOIN task_details td ON td.task_id = tk.id
        WHERE tk.team_id = t.id AND tk.finished = false AND tk.due IS NOT NULL
        GROUP BY tk.id
        ORDER BY tk.due, tk.id
        LIMIT 1
      ) nt ON true
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*)::int AS task_total,
          (COUNT(*) FILTER (WHERE finished))::int AS task_done
        FROM tasks
        WHERE team_id = t.id
      ) tc ON true
      WHERE tm.member_id = $1
      ORDER BY t.name;`;
    const { rows } = await db.query(query, [req.userId]);
    res.json(rows);

  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/teams/pending`, requireLogin, async (req,  res) => {
  try {
    const query = `
    SELECT
      r.id,
      t.name,
      r.requested_at
    FROM teams t
    JOIN team_join_requests r ON t.id = r.team_id
    WHERE r.user_id = $1 AND r.status = 'pending'
    ORDER BY r.requested_at DESC;
    `;
    const { rows } = await db.query(query, [req.userId]);
    res.json(rows);

  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/teams/join-request`, requireLogin, async (req,  res) => {
  try {
    const query = `
    SELECT
      r.id,
      r.team_id,
      t.name         AS team_name,
      r.user_id      AS applicant_id,
      u.username     AS applicant_username,
      r.requested_at
    FROM team_join_requests r
    JOIN teams t ON t.id = r.team_id
    JOIN users u ON u.id = r.user_id
    WHERE r.status = 'pending'
      AND EXISTS (
        SELECT 1
        FROM team_members m
        WHERE m.team_id = r.team_id
          AND m.member_id = $1
          AND m.role IN ('owner', 'admin')
      )
    ORDER BY r.requested_at DESC;
    `;
    const { rows } = await db.query(query, [req.userId]);
    res.json(rows);

  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/teams/join-notification`, requireLogin, async (req, res) => {
  try {
    const query = `
    SELECT
      r.id,
      r.team_id,
      t.name       AS team_name,
      r.status,
      r.decided_at
    FROM team_join_requests r
    JOIN teams t ON t.id = r.team_id
    WHERE r.user_id = $1
      AND r.status IN ('accepted', 'declined')
      AND r.applicant_seen_at IS NULL
    ORDER BY r.decided_at DESC;
    `;
    const { rows } = await db.query(query, [req.userId]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/teams/task-notification`, requireLogin, async (req, res) => {
  try {
    const query = `
    SELECT
      ta.task_id,
      t.name        AS task_name,
      ta.team_id,
      tm.name       AS team_name,
      ta.assigned_at
    FROM task_assignees ta
    JOIN tasks t  ON t.id  = ta.task_id
    JOIN teams tm ON tm.id = ta.team_id
    WHERE ta.user_id = $1
      AND ta.member_seen_at IS NULL
      AND t.owner_id <> $1          -- don't notify people about tasks they assigned themselves
    ORDER BY ta.assigned_at DESC;
    `;
    const { rows } = await db.query(query, [req.userId]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/teams/inbox-count`, requireLogin, async (req, res) => {
  try {
    const query = `
    SELECT
      (
        SELECT count(*)::int
        FROM team_join_requests r
        WHERE r.status = 'pending'
          AND EXISTS (
            SELECT 1 FROM team_members m
            WHERE m.team_id = r.team_id
              AND m.member_id = $1
              AND m.role IN ('owner', 'admin')
          )
      ) AS pending_requests,
      (
        SELECT count(*)::int
        FROM team_join_requests
        WHERE user_id = $1
          AND status IN ('accepted', 'declined')
          AND applicant_seen_at IS NULL
      ) AS unread_outcomes,
      (
        SELECT count(*)::int
        FROM task_assignees ta
        JOIN tasks t ON t.id = ta.task_id
        WHERE ta.user_id = $1
          AND ta.member_seen_at IS NULL
          AND t.owner_id <> $1
      ) AS unread_tasks;
    `;
    const { rows } = await db.query(query, [req.userId]);
    const { pending_requests, unread_outcomes, unread_tasks } = rows[0];

    res.json({
      pendingRequests: pending_requests,
      unreadOutcomes: unread_outcomes,
      unreadTasks: unread_tasks,
      total: pending_requests + unread_outcomes + unread_tasks,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/teams/:id`, requireLogin, async (req, res) => {
  const teamId = req.params.id;
  try {
    const query = `
      SELECT
        t.id,
        t.name,
        t.created_at,
        t.join_code,
        t.owner_id,
        (SELECT role FROM team_members
          WHERE team_id = t.id AND member_id = $2) AS my_role,
        json_agg(
          json_build_object(
            'member_id', u.id,
            'name',      u.username,
            'role',      tm.role,
            'joined_at', tm.joined_at
          )
          ORDER BY tm.joined_at
        ) AS members
      FROM teams t
      JOIN team_members tm ON tm.team_id = t.id
      JOIN users u         ON u.id = tm.member_id
      WHERE t.id = $1
        AND EXISTS (
          SELECT 1 FROM team_members
          WHERE team_id = t.id AND member_id = $2
        )
      GROUP BY t.id
    `;
    const { rows } = await db.query(query, [teamId, req.userId]);

    if (rows.length === 0) {
      return res.status(404).json({ pesan: 'This team doesnt exist' });
    }
    res.json(rows[0]);

  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/teams/:id/tasks`, requireLogin, async (req, res) => {
  const teamId = Number(req.params.id);
  if (!Number.isInteger(teamId)) return res.status(400).json({ pesan: 'This team doesnt exist' });

  try {
    const { rows } = await db.query(
      `${TASK_SELECT}
       WHERE t.team_id = $2 AND my.member_id IS NOT NULL
       ORDER BY t.finished, t.due NULLS LAST, t.id`,
      [req.userId, teamId]
    );

    if (rows.length === 0) {
      const member = await db.query(
        `SELECT 1 FROM team_members WHERE team_id = $1 AND member_id = $2`,
        [teamId, req.userId]
      );
      if (member.rowCount === 0) {
        return res.status(403).json({ pesan: 'You arent a member of this team' });
      }
    }

    res.json(rows.map(shapeTask));
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});



// POST APIs
app.post(`${API}/change-username`, requireLogin, async (req, res) => {
  const newUsername = typeof req.body.newUsername === 'string' ? req.body.newUsername.trim() : '';

  if (!newUsername) {
    return res.status(400).json({ pesan: 'Username cannot be empty' });
  }
  if (newUsername.length > 50) {
    return res.status(400).json({ pesan: 'Username must be 50 characters or fewer' });
  }

  try {
    const result = await db.query(
      'UPDATE users SET username = $1 WHERE id = $2',
      [newUsername, req.userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ pesan: 'User not found' });
    }
    res.json({ pesan: 'Username changed successfully', username: newUsername });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ pesan: 'Username already taken' });
    }
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/tasks`, requireLogin, async (req, res) => {
  const { name, due_date, description, team_id, details, assignees } = req.body;
  const userId = Number(req.userId);

  if (!name || !name.trim()) {
    return res.status(400).json({ pesan: 'Name is required' });
  }

  const teamId = team_id ? Number(team_id) : null;
  if (teamId !== null && !Number.isInteger(teamId)) {
    return res.status(400).json({ pesan: 'Invalid team' });
  }

  const detailList = (Array.isArray(details) ? details : [])
    .filter(d => d && typeof d.name === 'string' && d.name.trim());

  const client = await db.connect();
  try {
    let role = null;
    if (teamId !== null) {
      role = await getTeamRole(client, teamId, userId);
      if (!role) return res.status(403).json({ pesan: 'You are not a member of this team' });
    }

    const assign = await resolveAssignees(client, { teamId, role, userId, requested: assignees });
    if (assign.error) return res.status(400).json({ pesan: assign.error });

    await client.query('BEGIN');

    const { rows } = await client.query(
      `INSERT INTO tasks (name, due, description, owner_id, team_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [name.trim(), due_date || null, description || null, userId, teamId]
    );
    const taskId = rows[0].id;

    for (const d of detailList) {
      await client.query(
        `INSERT INTO task_details (name, description, task_id) VALUES ($1, $2, $3)`,
        [d.name.trim(), d.description || null, taskId]
      );
    }

    if (teamId !== null) {
      await saveAssignees(client, { taskId, teamId, role, allowed: assign.allowed, ids: assign.ids });
    }

    await client.query('COMMIT');
    res.status(201).json({ id: taskId });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  } finally {
    client.release();
  }
});

app.post(`${API}/tasks/details`, requireLogin, async (req, res) => {
  const { name, description, task_id } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ pesan: 'Name is required' });
  }
  try {
    if (!(await getTaskAccess(db, task_id, req.userId))) {
      return res.status(404).json({ pesan: 'Task not found' });
    }
    await db.query(
      `INSERT INTO task_details (name, description, task_id) VALUES ($1, $2, $3)`,
      [name.trim(), description || null, task_id]
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/tasks/:id/subtask`, requireLogin, async (req, res) => {
  const { changes } = req.body;
  const userId = req.userId;
  const task_id = req.params.id;

  if (!Array.isArray(changes) || changes.length === 0) {
    return res.status(400).json({ pesan: 'No changes provided' });
  }

  try {
    if (!(await getTaskAccess(db, task_id, userId))) {
      return res.status(404).json({ pesan: 'Task not found' });
    }

    const { rows } = await db.query(
      `
      WITH updated AS (
        UPDATE task_details td
        SET done = c.done,
            completed_by_user_id = CASE WHEN c.done THEN $2::int4 ELSE NULL END,
            completed_at         = CASE WHEN c.done THEN now()     ELSE NULL END
        FROM jsonb_to_recordset($1::jsonb) AS c(id int8, done bool)
        WHERE td.id = c.id
          AND td.task_id = $3::int8
        RETURNING td.id, td.done
      ),
      all_done AS (
        SELECT
          EXISTS (SELECT 1 FROM task_details WHERE task_id = $3::int8)
          AND NOT EXISTS (
            SELECT 1
            FROM (
              SELECT d.id, d.done
              FROM task_details d
              WHERE d.task_id = $3::int8
                AND d.id NOT IN (SELECT id FROM updated)
              UNION ALL
              SELECT id, done FROM updated
            ) x
            WHERE x.done = false
          ) AS v
      ),
      bump AS (
        UPDATE tasks
        SET finished = true
        WHERE id = $3::int8
          AND finished = false
          AND (SELECT v FROM all_done)
        RETURNING id
      )
      SELECT (t.finished OR EXISTS (SELECT 1 FROM bump)) AS finished
      FROM tasks t
      WHERE t.id = $3::int8
      `,
      [JSON.stringify(changes), userId, task_id]
    );

    res.json({ finished: rows[0].finished });
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/tasks/:id/finished`, requireLogin, async (req, res) => {
  const userId = req.userId;
  const task_id = req.params.id;
  const { finished } = req.body;


  try {
    if (!(await getTaskAccess(db, task_id, userId))) {
      return res.status(404).json({ pesan: 'Task not found' });
    }

    const { rows } = await db.query(
      `
      UPDATE tasks
      SET finished = $1
      WHERE id = $2
      RETURNING id, finished
      `,
      [finished, task_id]
    );

    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/teams/new`, requireLogin, async (req, res) => {
  const userId = req.userId;
  const { team_name } = req.body;

  if (!team_name || !team_name.trim()) {
    return res.status(400).json({ pesan: 'Team name is required' });
  }

  try {
    const joinCode = crypto.randomBytes(4).toString('hex').toUpperCase();

    const query = `
      WITH new_team AS (
        INSERT INTO teams (name, join_code, owner_id)
        VALUES ($1, $2, $3)
        RETURNING id, name, join_code, owner_id, created_at
      ),
      new_member AS (
        INSERT INTO team_members (team_id, member_id, role)
        SELECT id, $3, 'owner' FROM new_team
      )
      SELECT * FROM new_team
    `;

    const { rows } = await db.query(query, [team_name.trim(), joinCode, userId]);

    res.status(201).json({ pesan: 'Team created successfully', team: rows[0] });
  } catch (err) {
    console.error(err);
    if (err.code === '23505') {
      return res.status(409).json({ pesan: 'Join code collision, please try again' });
    }
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/teams/join-request`, requireLogin, async (req, res) => {
  const userId = req.userId;
  const joinCode = req.body.join_code?.trim();

  if (!joinCode) {
    return res.status(400).json({ pesan: 'Join code is required' });
  }

  try {
    const { rows } = await db.query(
      `SELECT id, name FROM teams WHERE join_code = $1`,
      [joinCode]
    );
    if (!rows.length) {
      return res.status(404).json({ pesan: 'This team doesnt exist' });
    }
    const team = rows[0];

    const member = await db.query(
      `SELECT 1 FROM team_members WHERE team_id = $1 AND member_id = $2`,
      [team.id, userId]
    );
    if (member.rowCount) {
      return res.status(409).json({ pesan: 'You are already in this team' });
    }

    await db.query(
      `INSERT INTO team_join_requests (team_id, user_id)
       VALUES ($1, $2)`,
      [team.id, userId]
    );

    res.status(201).json({ ok: true, team_name: team.name });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ pesan: 'You already have a pending request for this team' });
    }
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/teams/join-request/:id/decision`, requireLogin, async (req, res) => {
  const { decision } = req.body;
  if (!['accept', 'decline'].includes(decision)) {
    return res.status(400).json({ pesan: 'Invalid decision' });
  }
  const status = decision === 'accept' ? 'accepted' : 'declined';

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `
      UPDATE team_join_requests r
      SET status = $1, decided_at = now(), decided_by = $2
      WHERE r.id = $3
        AND r.status = 'pending'
        AND EXISTS (
          SELECT 1 FROM team_members m
          WHERE m.team_id = r.team_id
            AND m.member_id = $2
            AND m.role IN ('owner', 'admin')
        )
      RETURNING r.team_id, r.user_id;
      `,
      [status, req.userId, req.params.id]
    );

    if (!rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ pesan: 'Request not found or already handled' });
    }

    if (decision === 'accept') {
      await client.query(
        `INSERT INTO team_members (team_id, member_id, role, joined_at)
         VALUES ($1, $2, 'member', now())
         ON CONFLICT DO NOTHING;`,
        [rows[0].team_id, rows[0].user_id]
      );
    }

    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  } finally {
    client.release();
  }
});

app.post(`${API}/teams/join-notification/seen`, requireLogin, async (req, res) => {
  try {
    const { ids } = req.body ?? {};
    if (ids !== undefined && !Array.isArray(ids)) {
      return res.status(400).json({ pesan: 'ids must be an array' });
    }
    await db.query(
      `
      UPDATE team_join_requests
      SET applicant_seen_at = now()
      WHERE user_id = $1
        AND status IN ('accepted', 'declined')
        AND applicant_seen_at IS NULL
        AND ($2::int8[] IS NULL OR id = ANY($2::int8[]));
      `,
      [req.userId, ids ?? null]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/teams/task-notification/seen`, requireLogin, async (req, res) => {
  try {
    const { taskIds } = req.body ?? {};
    if (taskIds !== undefined && !Array.isArray(taskIds)) {
      return res.status(400).json({ pesan: 'taskIds must be an array' });
    }
    await db.query(
      `
      UPDATE task_assignees
      SET member_seen_at = now()
      WHERE user_id = $1
        AND member_seen_at IS NULL
        AND ($2::int8[] IS NULL OR task_id = ANY($2::int8[]));
      `,
      [req.userId, taskIds ?? null]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});



// PUT APIs
app.put(`${API}/tasks/:id`, requireLogin, async (req, res) => {
  const taskId = Number(req.params.id);
  const { name, description, due_date, details, assignees } = req.body;
  const userId = Number(req.userId);

  if (!Number.isInteger(taskId)) return res.status(400).json({ pesan: 'Invalid task id' });
  if (!name || !name.trim()) return res.status(400).json({ pesan: 'Name is required' });
  const detailList = Array.isArray(details) ? details : [];

  const client = await db.connect();
  try {
    const access = await getTaskAccess(client, taskId, userId);
    if (!access) return res.status(404).json({ pesan: 'Task not found' });
    const teamId = access.team_id;                
    let assign = null, role = null;
    if (teamId !== null && assignees !== undefined) {
      role = await getTeamRole(client, teamId, userId);
      assign = await resolveAssignees(client, { teamId, role, userId, requested: assignees });
      if (assign.error) return res.status(400).json({ pesan: assign.error });
    }

    await client.query('BEGIN');

    await client.query(
      `UPDATE tasks SET name = $1, description = $2, due = $3 WHERE id = $4`,
      [name.trim(), description || null, due_date || null, taskId]
    );

    const keepIds = detailList.filter(d => d.id).map(d => d.id);
    await client.query(
      `DELETE FROM task_details WHERE task_id = $1 AND id <> ALL($2::bigint[])`,
      [taskId, keepIds]
    );

    for (const d of detailList) {
      if (!d.name || !d.name.trim()) continue;
      if (d.id) {
        await client.query(
          `UPDATE task_details SET name = $1, description = $2
           WHERE id = $3 AND task_id = $4`,
          [d.name.trim(), d.description || null, d.id, taskId]
        );
      } else {
        await client.query(
          `INSERT INTO task_details (name, description, task_id) VALUES ($1, $2, $3)`,
          [d.name.trim(), d.description || null, taskId]
        );
      }
    }

    if (assign) {
      await saveAssignees(client, { taskId, teamId, role, allowed: assign.allowed, ids: assign.ids });
    }

    await client.query('COMMIT');
    res.json({ id: taskId });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  } finally {
    client.release();
  }
});
// Rename team (Owner only)
app.put(`${API}/teams/:id`, requireLogin, async (req, res) => {
  const teamId = Number(req.params.id);
  const teamName = typeof req.body.team_name === 'string' ? req.body.team_name.trim() : '';

  if (!Number.isInteger(teamId)) return res.status(400).json({ pesan: 'Invalid team id' });
  if (!teamName) return res.status(400).json({ pesan: 'Team name is required' });
  if (teamName.length > 100) return res.status(400).json({ pesan: 'Team name must be 100 characters or fewer' });

  try {
    const myRole = await getTeamRole(db, teamId, req.userId);
    if (myRole !== 'owner') {
      return res.status(403).json({ pesan: 'Only the team owner can rename the team' });
    }

    const { rows } = await db.query(
      `UPDATE teams SET name = $1 WHERE id = $2 RETURNING id, name`,
      [teamName, teamId]
    );
    if (!rows.length) return res.status(404).json({ pesan: 'This team doesnt exist' });

    res.json({ ok: true, team: rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

// Promote / Demote member (Owner only)
app.put(`${API}/teams/:id/members/:memberId`, requireLogin, async (req, res) => {
  const teamId = Number(req.params.id);
  const memberId = Number(req.params.memberId);
  const newRole = req.body.role;

  if (!Number.isInteger(teamId) || !Number.isInteger(memberId)) {
    return res.status(400).json({ pesan: 'Invalid team or member id' });
  }
  if (!['admin', 'member'].includes(newRole)) {
    return res.status(400).json({ pesan: 'Invalid role' });
  }
  if (memberId === Number(req.userId)) {
    return res.status(400).json({ pesan: 'You cannot change your own role' });
  }

  try {
    const myRole = await getTeamRole(db, teamId, req.userId);
    if (myRole !== 'owner') {
      return res.status(403).json({ pesan: 'Only the team owner can change member roles' });
    }

    const targetRole = await getTeamRole(db, teamId, memberId);
    if (!targetRole) {
      return res.status(404).json({ pesan: 'Member not found in this team' });
    }
    if (targetRole === 'owner') {
      return res.status(403).json({ pesan: 'Cannot change the owner role' });
    }

    const { rows } = await db.query(
      `UPDATE team_members
       SET role = $1
       WHERE team_id = $2 AND member_id = $3 AND role <> 'owner'
       RETURNING member_id, role`,
      [newRole, teamId, memberId]
    );
    if (!rows.length) {
      return res.status(404).json({ pesan: 'Member not found in this team' });
    }

    res.json({ ok: true, member: rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});


// DELETE APIs
app.delete(`${API}/teams/request/:id`, requireLogin, async (req, res) => {
  const id = req.params.id;
  const userId = req.userId;
  const query = `DELETE FROM team_join_requests WHERE id = $1 AND user_id = $2`;
  try {
    const result = await db.query(query, [id, userId]);
    if (result.rowCount === 0) {
      return res.status(404).json({ pesan: 'Request not found' });
    }
    res.status(204).end();
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.delete(`${API}/teams/leave/:id`, requireLogin, async (req, res) => {
  const teamId = req.params.id;
  const userId = req.userId;
  const query = `DELETE FROM team_members WHERE team_id = $1 AND member_id = $2`;
  try {
    const result = await db.query(query, [teamId, userId]);
    if (result.rowCount === 0) {
      return res.status(404).json({ pesan: 'Request not found' });
    }
    res.status(204).end();
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.delete(`${API}/teams/:id`, requireLogin, async (req, res) => {
  const teamId = req.params.id;
  const userId = req.userId;
  const query = `DELETE FROM teams WHERE id = $1 AND owner_id = $2`;
  try {
    const result = await db.query(query, [teamId, userId]);
    if (result.rowCount === 0) {
      return res.status(404).json({ pesan: 'Request not found' });
    }
    res.status(204).end();
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});
// Kick member (Owner -> admin/member, Admin -> member only)
app.delete(`${API}/teams/:id/members/:memberId`, requireLogin, async (req, res) => {
  const teamId = Number(req.params.id);
  const memberId = Number(req.params.memberId);

  if (!Number.isInteger(teamId) || !Number.isInteger(memberId)) {
    return res.status(400).json({ pesan: 'Invalid team or member id' });
  }
  if (memberId === Number(req.userId)) {
    return res.status(400).json({ pesan: 'You cannot kick yourself' });
  }

  const client = await db.connect();
  try {
    const myRole = await getTeamRole(client, teamId, req.userId);
    if (!myRole || !['owner', 'admin'].includes(myRole)) {
      return res.status(403).json({ pesan: 'You do not have permission to kick members' });
    }

    const targetRole = await getTeamRole(client, teamId, memberId);
    if (!targetRole) {
      return res.status(404).json({ pesan: 'Member not found in this team' });
    }
    if (targetRole === 'owner' || (LVL[myRole] ?? 0) <= (LVL[targetRole] ?? 0)) {
      return res.status(403).json({ pesan: 'You do not have permission to kick this member' });
    }

    await client.query('BEGIN');
    await client.query(
      `DELETE FROM task_assignees WHERE team_id = $1 AND user_id = $2`,
      [teamId, memberId]
    );
    const result = await client.query(
      `DELETE FROM team_members WHERE team_id = $1 AND member_id = $2 AND role <> 'owner'`,
      [teamId, memberId]
    );
    await client.query('COMMIT');

    if (result.rowCount === 0) {
      return res.status(404).json({ pesan: 'Member not found in this team' });
    }

    res.status(204).end();
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  } finally {
    client.release();
  }
});

app.delete(`${API}/tasks/:id`, requireLogin, async (req, res) => {
  const userId = req.userId;
  const taskId = req.params.id;

  try {
    const query = `
      DELETE FROM tasks t
      WHERE id = $1
        AND (
          owner_id = $2
          OR EXISTS (
            SELECT 1
            FROM team_members tm
            WHERE tm.team_id = t.team_id
              AND tm.member_id = $2
          )
        )
    `;

    const result = await db.query(query, [taskId, userId]);

    if (result.rowCount === 0) {
      // Task doesn't exist or the user has no permission.
      // Returning 404 for both avoids leaking which task IDs exist.
      return res.status(404).json({ pesan: "Task not found" });
    }

    res.status(204).send();
  } catch (err) {
    console.error("Failed to delete task:", err);
    res.status(500).json({ pesan: "Something went wrong in the server " });
  }
});

if (!process.env.VERCEL) {
  app.listen(3000, () => console.log('http://localhost:3000'));
}
module.exports = app;
