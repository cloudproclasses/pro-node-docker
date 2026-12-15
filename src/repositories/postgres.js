import pg from 'pg';

const COLUMNS = 'id, title, description, completed, created_at, updated_at';
const UPDATABLE = { title: 'title', description: 'description', completed: 'completed' };

function toTask(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    completed: row.completed,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

// Inserts a password (read from a secret file) into the connection URL, percent-encoded so
// any character is safe. pg decodes it with decodeURIComponent.
export function buildConnectionString(url, password) {
  if (password === undefined) return url;
  const parsed = new URL(url);
  parsed.password = encodeURIComponent(password);
  return parsed.toString();
}

export function createPostgresRepository({ url, password, poolMax, ssl }, logger) {
  const pool = new pg.Pool({
    connectionString: buildConnectionString(url, password),
    max: poolMax,
    ssl: ssl ? { rejectUnauthorized: true } : undefined,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: 'pro-node-docker',
  });

  // Errors on idle clients (e.g. the DB restarted) must not crash the process.
  pool.on('error', (err) => logger.error({ err }, 'postgres idle client error'));

  return {
    kind: 'postgres',
    pool,

    async list({ limit, offset, completed }) {
      const filter = completed === undefined ? null : completed;
      const [items, count] = await Promise.all([
        pool.query(
          `SELECT ${COLUMNS} FROM tasks
           WHERE ($3::boolean IS NULL OR completed = $3)
           ORDER BY created_at DESC, id
           LIMIT $1 OFFSET $2`,
          [limit, offset, filter],
        ),
        pool.query(
          'SELECT count(*)::int AS total FROM tasks WHERE ($1::boolean IS NULL OR completed = $1)',
          [filter],
        ),
      ]);
      return { items: items.rows.map(toTask), total: count.rows[0].total };
    },

    async get(id) {
      const { rows } = await pool.query(`SELECT ${COLUMNS} FROM tasks WHERE id = $1`, [id]);
      return rows[0] ? toTask(rows[0]) : null;
    },

    async create({ title, description = null, completed = false }) {
      const { rows } = await pool.query(
        `INSERT INTO tasks (title, description, completed) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
        [title, description, completed],
      );
      return toTask(rows[0]);
    },

    async update(id, patch) {
      const sets = [];
      const values = [];
      for (const [key, column] of Object.entries(UPDATABLE)) {
        if (patch[key] !== undefined) {
          values.push(patch[key]);
          sets.push(`${column} = $${values.length}`);
        }
      }
      values.push(id);
      const { rows } = await pool.query(
        `UPDATE tasks SET ${[...sets, 'updated_at = now()'].join(', ')}
         WHERE id = $${values.length} RETURNING ${COLUMNS}`,
        values,
      );
      return rows[0] ? toTask(rows[0]) : null;
    },

    async remove(id) {
      const { rowCount } = await pool.query('DELETE FROM tasks WHERE id = $1', [id]);
      return rowCount > 0;
    },

    async ping() {
      await pool.query('SELECT 1');
    },

    async close() {
      await pool.end();
    },
  };
}
