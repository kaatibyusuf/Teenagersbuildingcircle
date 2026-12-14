'use strict';
// One small connection pool per server instance. DATABASE_URL = the Supabase "Session pooler" or "Transaction pooler" connection string.
let pool = null;
function getDb() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.');
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, ssl: { rejectUnauthorized: false }, idleTimeoutMillis: 10000 });
  }
  return { query: async (sql, params) => (await pool.query(sql, params)).rows };
}
module.exports = { getDb };
