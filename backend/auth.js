// ============================================================
// Session auth — HMAC-signed HttpOnly cookie carrying { user, blocks, exp }.
//
// No DB. The user table lives in the MDM_USERS env var (JSON array):
//   [{ "username": "hargaon",   "passphrase": "…", "blocks": ["Hargaon (R)"] },
//    { "username": "khairabad", "passphrase": "…", "blocks": ["Khairabad"] },
//    { "username": "district",  "passphrase": "…", "blocks": ["Hargaon (R)", "Khairabad"] }]
// Session secret lives in MDM_SESSION_SECRET (long random string).
//
// Usage inside an API handler:
//   import { requireAuth } from '../backend/auth.js';
//   const session = requireAuth(req, res);
//   if (!session) return;                          // 401 already sent
//   const rows = all.filter(r => session.blocks.includes(r.block));
// ============================================================
import crypto from 'node:crypto';

const COOKIE_NAME = 'mdm_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;      // 12 hours — re-login once a day

const b64urlEncode = (buf) => Buffer.from(buf).toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlDecode = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

function secret() {
  const s = process.env.MDM_SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('MDM_SESSION_SECRET missing or too short');
  return s;
}

function users() {
  const raw = process.env.MDM_USERS || '[]';
  try { return JSON.parse(raw); } catch { return []; }
}

function hmac(payloadB64) {
  return b64urlEncode(crypto.createHmac('sha256', secret()).update(payloadB64).digest());
}

/** timing-safe string compare of two base64-url strings */
function safeEq(a, b) {
  const A = Buffer.from(a || '', 'utf8');
  const B = Buffer.from(b || '', 'utf8');
  if (A.length !== B.length) return false;
  return crypto.timingSafeEqual(A, B);
}

/** Build a signed session token: <payloadB64>.<sigB64> */
export function sign(payload) {
  const payloadB64 = b64urlEncode(JSON.stringify(payload));
  return `${payloadB64}.${hmac(payloadB64)}`;
}

/** Verify a signed token; returns the payload object or null */
export function verify(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const payloadB64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!safeEq(sig, hmac(payloadB64))) return null;
  try {
    const p = JSON.parse(b64urlDecode(payloadB64).toString('utf8'));
    if (!p || typeof p !== 'object') return null;
    if (p.exp && Date.now() > p.exp) return null;      // expired
    return p;
  } catch { return null; }
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(/;\s*/)) {
    if (!part) continue;
    const i = part.indexOf('=');
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1));
  }
  return out;
}

/** Read and verify the session cookie off a Vercel request. Returns payload or null. */
export function readSession(req) {
  const cookies = parseCookies(req.headers?.cookie);
  return verify(cookies[COOKIE_NAME]);
}

/** Try to log in. Returns {ok, session, setCookie} or {ok:false, reason}. */
export function login(passphrase) {
  const list = users();
  const match = list.find((u) => u && typeof u.passphrase === 'string'
    && safeEq(u.passphrase, String(passphrase || '')));
  if (!match) return { ok: false, reason: 'invalid' };
  const payload = {
    user: String(match.username || ''),
    blocks: Array.isArray(match.blocks) ? match.blocks : [],
    exp: Date.now() + SESSION_TTL_MS,
  };
  const token = sign(payload);
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const setCookie =
    `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
  return { ok: true, session: payload, setCookie };
}

/** Cookie header that clears the session. */
export function clearCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

/**
 * Gate helper for API routes. Returns the session payload, or null after
 * sending a 401. Caller checks for null and returns early.
 */
export function requireAuth(req, res) {
  const session = readSession(req);
  if (!session) {
    res.status(401).json({ error: 'auth required' });
    return null;
  }
  return session;
}
