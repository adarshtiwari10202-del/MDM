// POST /api/logout — clears the session cookie.
import { clearCookie } from '../backend/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  res.setHeader('Set-Cookie', clearCookie());
  res.status(200).json({ ok: true });
}
