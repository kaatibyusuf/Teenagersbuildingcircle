'use strict';
// One small connection pool per server instance. DATABASE_URL = the Supabase "Session pooler" or "Transaction pooler" connection string.
let pool = null;
function getDb() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.');
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, ssl: { rejectUnauthorized: false }, idleTimeoutMillis: 10000 });
  }
  const wrap = (q) => ({ query: async (sql, params) => (await q.query(sql, params)).rows });
  return Object.assign(wrap(pool), { tx: async (fn) => {          // one connection, all or nothing
    const c = await pool.connect();
    try { await c.query('begin'); const r = await fn(wrap(c)); await c.query('commit'); return r; } catch (e) { try { await c.query('rollback'); } catch (x) {} throw e; } finally { c.release(); }
  } });
}
module.exports = { getDb };
