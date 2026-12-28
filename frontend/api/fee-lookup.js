'use strict';
// Vercel function: POST /api/fee-lookup { id }. What the Pay fees page shows for a Student ID (masked name, plan, amount, next due date),
// read from Supabase so the page works even when Apps Script is down. Needs DATABASE_URL and the table fee_limits (payments-schema.sql).
const { getDb } = require('./_lib/db');
const { lookup } = require('./_lib/fees');

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({ ok: false, error: 'Use POST.' })); }
  try {
    let body = req.body; if (typeof body === 'string') body = JSON.parse(body || '{}');
    res.statusCode = 200; res.end(JSON.stringify(await lookup(getDb(), (body || {}).id, Date.now())));
  } catch (e) { console.error(e); res.statusCode = 200; res.end(JSON.stringify({ ok: false, error: 'Something went wrong. Please try again.' })); }
};
