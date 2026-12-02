// POST /api/login — body { passphrase: string }. Sets the session cookie on success.
import { login } from '../backend/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  try {
    // Vercel usually parses JSON into req.body; fall back for other runtimes.
    let body = req.body;
    if (!body || typeof body === 'string') {
      try { body = JSON.parse(body || '{}'); } catch { body = {}; }
    }
    const result = login(String(body.passphrase || ''));
    if (!result.ok) {
      // Small delay to blunt rapid brute-force attempts on 3-4 fixed passphrases.
      await new Promise((r) => setTimeout(r, 400));
      res.status(401).json({ error: 'invalid passphrase' });
      return;
    }
    res.setHeader('Set-Cookie', result.setCookie);
    res.status(200).json({ ok: true, user: result.session.user, blocks: result.session.blocks });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
