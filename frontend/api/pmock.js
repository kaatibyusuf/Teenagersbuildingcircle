'use strict';
// Vercel function: POST /api/pmock. The free public UTME weekend mock (page: utme-mock). Needs DATABASE_URL, and pmock-schema.sql run once in Supabase.
// The page sends { action: 'pmock', op: 'info' | 'register' | 'signin' | 'me' | 'start' | 'paper' | 'save' | 'submit' | 'result' | 'review' | 'board' | 'top', ... }.
// Optional: PMOCK_DIAGRAMS=1 lets the 216 picture questions into the paper (only once their images are on the site).
const { makeMock } = require('./_lib/pmock');
let mock = null;

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({ ok: false, error: 'Use POST.' })); }
  try {
    let body = req.body; if (typeof body === 'string') body = JSON.parse(body || '{}');
    if (!mock) mock = makeMock();
    res.statusCode = 200; res.end(JSON.stringify(await mock.handle(body || {})));
  } catch (e) { console.error(e); res.statusCode = 200; res.end(JSON.stringify({ ok: false, error: 'Something went wrong. Please try again.' })); }
};
