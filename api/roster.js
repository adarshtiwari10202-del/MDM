// Vercel serverless function: GET /api/roster
// Returns the baseline list of schools expected to submit daily (from Sheet1
// of the daily spreadsheet, with a bundled snapshot fallback).
// Gated: only schools in the caller's allowed blocks are returned.
import { readRoster } from '../backend/roster.js';
import { requireAuth } from '../backend/auth.js';

export default async function handler(req, res) {
  const session = requireAuth(req, res); if (!session) return;
  const allowed = new Set(session.blocks || []);
  try {
    const all = await readRoster();
    let schools = all.filter((s) => allowed.has(s.block));
    const picked = req.query && req.query.block;
    if (picked && picked !== 'all') {
      if (!allowed.has(picked)) { res.status(403).json({ error: 'block not permitted' }); return; }
      schools = schools.filter((s) => s.block === picked);
    }
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.status(200).json({ count: schools.length, schools });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
