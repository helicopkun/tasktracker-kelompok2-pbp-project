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

// Create once, outside handlers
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

// Generates, stores and emails an OTP. Throws { status, pesan } on cooldown.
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

// ---------- REGISTER ----------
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
    // No cookie yet: the user must verify first
    res.json({ needsVerification: true, email });
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ pesan: 'Username or email already taken' });
    if (err.status) return res.status(err.status).json({ pesan: err.pesan });
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

// ---------- VERIFY OTP ----------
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

    await db.query('DELETE FROM email_otps WHERE user_id = $1', [row.id]); // single-use
    if (row.purpose === 'reset') {
      // Proved email ownership, but do NOT log in. Hand back a reset token instead.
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

// ---------- RESEND ----------
app.post(`${API}/resend-otp`, async (req, res) => {
  const { email } = req.body;
  try {
    const { rows } = await db.query('SELECT id FROM users WHERE email = $1', [(email || '').toLowerCase()]);
    if (rows.length) await sendOtp(rows[0].id, email);
    res.json({ ok: true }); // same response whether or not the email exists
  } catch (err) {
    if (err.status) return res.status(err.status).json({ pesan: err.pesan });
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

// ---------- LOGIN (updated) ----------
app.post(`${API}/login`, async (req, res) => {
  const { username, password } = req.body;
  try {
    const { rows } = await db.query(
      'SELECT id, username, password, email, email_verified FROM users WHERE username = $1',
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

const RESET_SECRET = process.env.JWT_SECRET + ':reset'; // different from the login secret

const pwFingerprint = (passwordHash) =>
  crypto.createHmac('sha256', process.env.OTP_SECRET).update(passwordHash).digest('hex').slice(0, 16);

const makeResetToken = (user) =>
  jwt.sign({ uid: user.id, pwf: pwFingerprint(user.password) }, RESET_SECRET, { expiresIn: '10m' });

app.post(`${API}/forgot-password`, async (req, res) => {
  const email = String(req.body.email || '').toLowerCase();
  
  try {
    const { rows } = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (!rows.length) {
      return res.status(404).json({ pesan: 'No account found with that email.' });
    }
    await sendOtp(rows[0].id, email, 'reset'); // let the 60s cooldown error through too
    res.json({ ok: true });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ pesan: err.pesan });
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
    // Conditional on the old hash, so two simultaneous requests can't both succeed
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

app.get(`${API}/tasks`, requireLogin, async (req, res) => {
  const { scope = 'all' } = req.query;

  const personal = `(t.team_id IS NULL AND t.owner_id = $1)`;
  const team = `(
    EXISTS (
      SELECT 1
      FROM team_members m
      WHERE m.team_id = t.team_id
        AND m.member_id = $1
        AND (
          m.role IN ('leader', 'co_leader')   -- managers see everything
          OR t.owner_id = $1                  -- task creator always sees it
          OR NOT EXISTS (                     -- no assignees = everyone
            SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id
          )
          OR EXISTS (                         -- explicitly assigned
            SELECT 1 FROM task_assignees ta
            WHERE ta.task_id = t.id AND ta.user_id = $1
          )
        )
    )
  )`;
  const where = scope === 'personal' ? personal
              : scope === 'team' ? team
              : `(${personal} OR ${team})`;

  try {
    const { rows } = await db.query(
      `SELECT t.id, t.name, t.due, t.team_id, t.description, t.finished,
              COALESCE(tm.name, 'Personal') AS owner,
              COUNT(td.task_id)::int AS total,
              (COUNT(td.task_id) FILTER (WHERE td.done))::int AS done
      FROM tasks t
      LEFT JOIN teams tm ON tm.id = t.team_id
      LEFT JOIN task_details td ON td.task_id = t.id
      WHERE ${where}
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
      OR COALESCE(my.role IN ('leader', 'co_leader'), false)) AS can_manage,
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

app.get(`${API}/stats`, requireLogin, async (req, res) => {
  try {
    const query = `
      SELECT
        COUNT(*)::int AS total,
        (COUNT(*) FILTER (WHERE NOT t.finished))::int AS in_progress,
        (COUNT(*) FILTER (WHERE t.finished))::int AS completed
      FROM tasks t
      WHERE
        -- personal tasks
        (t.team_id IS NULL AND t.owner_id = $1)
        OR
        -- team tasks: I'm a member AND (assigned to me OR nobody is assigned)
        (
          t.team_id IN (SELECT team_id FROM team_members WHERE member_id = $1)
          AND (
            EXISTS (SELECT 1 FROM task_assignees a
                    WHERE a.task_id = t.id AND a.user_id = $1)
            OR NOT EXISTS (SELECT 1 FROM task_assignees a
                           WHERE a.task_id = t.id)
          )
        )`;
    const { rows } = await db.query(query, [req.userId]);
    res.json(rows[0]);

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

    // only when empty: tell "no tasks" apart from "not a member"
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
          AND m.role IN ('leader', 'co_leader')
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
      AND r.status IN ('accepted', 'rejected')
      AND r.applicant_seen_at IS NULL
    ORDER BY r.decided_at DESC;
    `;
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
            SELECT 1
            FROM team_members m
            WHERE m.team_id = r.team_id
              AND m.member_id = $1
              AND m.role IN ('leader', 'co_leader')
          )
      ) AS pending_requests,
      (
        SELECT count(*)::int
        FROM team_join_requests
        WHERE user_id = $1
          AND status IN ('accepted', 'rejected')
          AND applicant_seen_at IS NULL
      ) AS unread_outcomes;
    `;
    const { rows } = await db.query(query, [req.userId]);
    const { pending_requests, unread_outcomes } = rows[0];

    res.json({
      pendingRequests: pending_requests,
      unreadOutcomes: unread_outcomes,
      total: pending_requests + unread_outcomes,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});


// POST APIs
app.post(`${API}/tasks`, requireLogin, async (req, res) => {
  const { name, due_date, description, team_id } = req.body;
  const owner_id = req.userId;

  if (!name || !name.trim()) {
    return res.status(400).json({ pesan: 'Name is required' });
  }

  try {
    const query = `
    INSERT INTO tasks (name, due, description, owner_id, team_id)
    VALUES ($1, $2, $3, $4, $5) RETURNING id
    `;
    const { rows } = await db.query(query, [name, due_date || null, description || null, owner_id, team_id || null])
    res.status(201).json(rows[0]); //for location.href(id)

  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server'})
  }
});

app.post(`${API}/tasks/details`, requireLogin, async (req, res) => {
  const { name, description, task_id } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ pesan: 'Name is required' });
  }
  try {
    const { rowCount } = await db.query(`
      SELECT 1 FROM tasks t
      WHERE t.id = $1
        AND (
          (t.team_id IS NULL AND t.owner_id = $2)
          OR EXISTS (
            SELECT 1 FROM team_members tm
            WHERE tm.team_id = t.team_id AND tm.member_id = $2
          )
        )`, [task_id, req.userId]);
        
    if (!rowCount) return res.status(404).json({ pesan: 'Task not found' });

    const query = `
    INSERT INTO task_details (name, description, task_id) VALUES ($1, $2, $3)
    `;
    await db.query(query, [name, description || null, task_id]);
    res.status(201).json({ ok: true });

  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server'})
  }
});



// PUT APIs
app.put(`${API}/tasks/:id`, requireLogin, async (req, res) => {
  const taskId = Number(req.params.id);
  const { name, description, due_date, details } = req.body;
  const userId = req.userId;                      // use whatever your requireLogin sets

  if (!Number.isInteger(taskId)) return res.status(400).json({ pesan: 'Invalid task id' });
  if (!name || !name.trim()) return res.status(400).json({ pesan: 'Name is required' });
  const detailList = Array.isArray(details) ? details : [];

  const client = await db.connect();
  try {
    // access check (same rule as /tasks/details)
    const { rowCount } = await client.query(`
      SELECT 1 FROM tasks t
      WHERE t.id = $1
        AND (
          (t.team_id IS NULL AND t.owner_id = $2)
          OR EXISTS (
            SELECT 1 FROM team_members tm
            WHERE tm.team_id = t.team_id AND tm.member_id = $2
          )
        )`, [taskId, userId]);
    if (!rowCount) return res.status(404).json({ pesan: 'Task not found' });

    await client.query('BEGIN');

    // 1) the task itself
    await client.query(
      `UPDATE tasks SET name = $1, description = $2, due = $3 WHERE id = $4`,
      [name.trim(), description || null, due_date || null, taskId]
    );

    // 2) delete details the user removed (anything not in the submitted list)
    const keepIds = detailList.filter(d => d.id).map(d => d.id);
    await client.query(
      `DELETE FROM task_details WHERE task_id = $1 AND id <> ALL($2::bigint[])`,
      [taskId, keepIds]
    );

    // 3) update existing, insert new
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



if (!process.env.VERCEL) {
  app.listen(3000, () => console.log('http://localhost:3000'));
}
module.exports = app;
