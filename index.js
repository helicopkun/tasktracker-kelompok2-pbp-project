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


//API request
app.post(`${API}/login`, async (req, res) => {
  const { username, password } = req.body;
  try {
    const { rows } = await db.query(
      'SELECT username, id FROM users WHERE username = $1 AND password = $2',
      [username, password]
    );
    if (!rows.length) return res.status(400).json({ pesan: 'Invalid username or password!' });

    const token = jwt.sign({ uid: rows[0].id }, process.env.JWT_SECRET, { expiresIn: '1d' });
    res.cookie('token', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 24 * 1,
    });
    res.json({ username });

  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/register`, async (req, res) => {
  const { username, password } = req.body;
  try {
    const { rows } = await db.query(
      'INSERT INTO users (username, password) VALUES ($1, $2) RETURNING id',
      [username, password]
    );

    const token = jwt.sign({ uid: rows[0].id }, process.env.JWT_SECRET, { expiresIn: '30d' });
    res.cookie('token', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 24 * 30,
    });
    res.json({ username });
    
  } catch (err) {
    if (err.code === '23505') {
      return res.status(400).json({ pesan: 'Username already taken' });
    }
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.post(`${API}/logout`, (req, res) => {
  res.clearCookie('token');
  res.json({ ok: true });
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

  const personal = 't.team_id IS NULL AND t.owner_id = $1';
  const team = 't.team_id IN (SELECT team_id FROM team_members WHERE member_id = $1)';
  const where = scope === 'personal' ? personal
              : scope === 'team' ? team
              : `(${personal}) OR (${team})`;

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
       ORDER BY t.due ASC`,
      [req.userId]
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/tasks/:taskId`, requireLogin, async (req, res) => {
  const taskId = Number(req.params.taskId);
  if (!Number.isInteger(taskId)) return res.status(400).json({ pesan: 'This task doesnt exist' });

  try {
    const query = `
    SELECT
    t.*,
    COALESCE(tm.name, 'Personal') AS owner
    FROM tasks t
    LEFT JOIN teams tm ON tm.id = t.team_id
    WHERE t.id = $1
    AND (
      (t.team_id IS NULL AND t.owner_id = $2)
      OR EXISTS (
        SELECT 1
        FROM team_members tm_member
        WHERE tm_member.team_id = t.team_id
        AND tm_member.member_id = $2
      )
    ) ;`;
    const { rows } = await db.query(query, [taskId,  req.userId]);
    if (rows.length === 0) return res.status(404).json({ pesan: 'This task doesnt exist' });
    res.json(rows[0])

  } catch (err) {
    console.error(err);
    res.status(500).json({ pesan: 'Something went wrong in the server' });
  }
});

app.get(`${API}/tasks/:taskId/details`, requireLogin, async (req, res) => {
  const taskId = Number(req.params.taskId);
  if (!Number.isInteger(taskId)) return res.status(400).json({ pesan: 'This task doesnt exist' });
  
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
      )`, [taskId, req.userId]);

    if (!rowCount) return res.status(404).json({ pesan: 'This task doesnt exist' });

    const { rows } = await db.query(
      'SELECT * FROM task_details WHERE task_id = $1 ORDER BY done ASC',
      [taskId]
    );
    res.json(rows);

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
  const teamId = req.params.id;
  try {
    const member = await db.query(
      `SELECT 1 FROM team_members WHERE team_id = $1 AND member_id = $2`,
      [teamId, req.userId]
    );
    if (member.rowCount === 0) {
      return res.status(403).json({ pesan: 'You arent a member of this team' });
    }

    const query = `
      SELECT
        t.id,
        t.name,
        t.description,
        t.due,
        t.finished,
        t.owner_id,
        u.username AS owner_username,
        COALESCE(
          (
            SELECT json_agg(
              json_build_object(
                'id',                   td.id,
                'name',                 td.name,
                'description',          td.description,
                'done',                 td.done,
                'completed_by_user_id', td.completed_by_user_id,
                'completed_at',         td.completed_at
              )
              ORDER BY td.id
            )
            FROM task_details td
            WHERE td.task_id = t.id
          ),
          '[]'::json
        ) AS details
      FROM tasks t
      LEFT JOIN users u ON u.id = t.owner_id
      WHERE t.team_id = $1
      ORDER BY t.finished, t.due NULLS LAST, t.id
    `;
    const { rows } = await db.query(query, [teamId]);
    res.json(rows);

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
