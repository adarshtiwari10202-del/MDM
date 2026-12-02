// GET /api/me — returns the current user's identity + allowed blocks.
// Dashboard calls this on load; a 401 triggers a redirect to /login.html.
import { readSession } from '../backend/auth.js';

export default async function handler(req, res) {
  const session = readSession(req);
  if (!session) { res.status(401).json({ error: 'auth required' }); return; }
  res.status(200).json({ user: session.user, blocks: session.blocks });
}
