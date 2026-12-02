// POST /api/verdict  { id, verdict: 'acceptable'|'not_acceptable', comment }
// Saves the reviewer's verdict to the results store (live mode only).
// Reviewer verdict is what goes on record — never the AI flag alone.
// Gated: user may only set a verdict on rows whose block is in their allow-list.
import { config } from '../backend/config.js';
import { setVerdict } from '../backend/store.js';
import { readResults } from '../backend/store.js';
import { requireAuth } from '../backend/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const session = requireAuth(req, res); if (!session) return;
  if (config.dataMode !== 'live') return res.status(200).json({ ok: true, note: 'sample mode: stored per-browser only' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const { id, verdict, comment } = body;
    if (!id) return res.status(400).json({ error: 'id required' });

    // Block-scope check: load the row and confirm its block is in the user's allow-list.
    const all = await readResults();
    const row = all.find((r) => r.id === id);
    if (!row) return res.status(404).json({ error: 'row not found' });
    const allowed = new Set(session.blocks || []);
    if (!allowed.has(row.school?.block)) return res.status(403).json({ error: 'not in your block' });

    const r = await setVerdict(id, { verdict, comment });
    res.status(200).json({ ok: true, ...r });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
