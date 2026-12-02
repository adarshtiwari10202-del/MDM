// Vercel serverless function: GET /api/submissions
// LIVE submission tracking, independent of the (evening) AI run. Reads the
// daily reporting Google Form directly — no AI, no Drive media — and returns,
// per reporting date, the set of UDISE codes that have submitted. Used by the
// dashboard so the submission count and the "yet to report" list update through
// the day, before the nightly AI batch populates the results store.
// Gated: returns only schools in the caller's allowed blocks.
import { config } from '../backend/config.js';
import { requireAuth } from '../backend/auth.js';

export default async function handler(req, res) {
  const session = requireAuth(req, res); if (!session) return;
  const allowed = new Set(session.blocks || []);
  try {
    if (config.dataMode !== 'live') {
      res.status(200).json({ mode: 'sample', rosterSize: 0, dates: [], submittedByDate: {} });
      return;
    }
    const { getDailySubmissions } = await import('../backend/source.js');
    const { readRoster } = await import('../backend/roster.js');
    const [subs, roster] = await Promise.all([getDailySubmissions(), readRoster()]);
    // Optional ?block= further-narrow (district user switching views).
    const picked = req.query && req.query.block;
    let scopeBlocks;
    if (picked && picked !== 'all') {
      if (!allowed.has(picked)) { res.status(403).json({ error: 'block not permitted' }); return; }
      scopeBlocks = new Set([picked]);
    } else {
      scopeBlocks = allowed;
    }
    // Roster filtered to scope blocks; UDISEs outside are hidden.
    const allowedUdises = new Set(roster.filter((s) => scopeBlocks.has(s.block)).map((s) => String(s.udise)));
    const filteredRoster = roster.filter((s) => scopeBlocks.has(s.block));

    const byDate = {};        // date -> Set(udise)
    const commentsByDate = {}; // date -> { udise: comment string }
    for (const s of subs) {
      const d = s.date;
      const u = String((s.school && s.school.udise) || '').trim();
      if (!d || !u) continue;
      if (!allowedUdises.has(u)) continue;      // block-scope filter
      (byDate[d] || (byDate[d] = new Set())).add(u);
      const c = String(s.comment || '').trim();
      if (c) {
        const dc = commentsByDate[d] || (commentsByDate[d] = {});
        // If a school submitted twice on the same day, keep the longest remark.
        if (!dc[u] || c.length > dc[u].length) dc[u] = c;
      }
    }
    const dates = Object.keys(byDate).sort();
    const submittedByDate = {};
    for (const d of dates) submittedByDate[d] = [...byDate[d]];

    res.setHeader('Cache-Control', 'private, max-age=60');
    res.status(200).json({
      mode: 'live',
      generatedAt: new Date().toISOString(),
      rosterSize: filteredRoster.length,
      dates,
      submittedByDate,
      commentsByDate,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
