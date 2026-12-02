// Vercel serverless function: GET /api/results
// Sample mode: computes results from bundled fixtures (free, offline).
// Live mode: reads the results store the nightly cron populates (fast/cheap).
//   Pass ?date=YYYY-MM-DD to filter to one day.
// Gated: requires a valid session; returned rows are restricted to the user's
// allowed blocks (session.blocks).
import { config } from '../backend/config.js';
import { requireAuth } from '../backend/auth.js';

export default async function handler(req, res) {
  const session = requireAuth(req, res); if (!session) return;
  const allowed = new Set(session.blocks || []);
  try {
    let rows;
    if (config.dataMode === 'live') {
      const { readResults } = await import('../backend/store.js');
      const date = (req.query && req.query.date) || undefined;
      rows = await readResults({ date });
      rows.sort((a, b) => b.score - a.score);
    } else {
      const { getDailySubmissions } = await import('../backend/source.js');
      const { processAll } = await import('../backend/pipeline.js');
      rows = await processAll(await getDailySubmissions(), { live: false });
    }
    // Security filter: only rows whose block is in the user's allow-list.
    // Rows with an unknown/empty block are withheld (defence against mislabel).
    rows = rows.filter((r) => r.school && allowed.has(r.school.block));
    // Optional ?block= further-narrow (district user switching between views).
    const picked = req.query && req.query.block;
    if (picked && picked !== 'all') {
      if (!allowed.has(picked)) { res.status(403).json({ error: 'block not permitted' }); return; }
      rows = rows.filter((r) => r.school && r.school.block === picked);
    }
    // Private cache — don't let a shared CDN serve one user's filtered view to another.
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.status(200).json({ mode: config.dataMode, count: rows.length, rows });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
