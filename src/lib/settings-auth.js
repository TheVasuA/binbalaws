import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { Redis } from '@upstash/redis';

// Server-side auth + session logic for the website and Settings lock.
// Only a salted scrypt hash is stored in Redis.
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

const AUTH_KEY = 'site_auth_v2';
const SESSION_PREFIX = 'site_session:';
const MAX_SESSION_TTL = 7 * 24 * 60 * 60; // 1 week (7 days) in seconds

const DEFAULT_USERNAME = 'bala';
const DEFAULT_PASSWORD = 'Bala@1994';

function deriveHash(password, saltHex) {
  return scryptSync(String(password || ''), saltHex, 64);
}

// Compute the upcoming Sunday 00:00:00 (at most 7 days from now).
// If today is Sunday, returns next Sunday (7 days later).
export function getNextSundayExpiryMs(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const daysUntilSunday = (7 - d.getDay()) % 7 || 7;
  d.setDate(d.getDate() + daysUntilSunday);
  d.setHours(0, 0, 0, 0);
  return Math.min(d.getTime(), nowMs + MAX_SESSION_TTL * 1000);
}

// Load the auth record, seeding default credentials (bala / Bala@1994) on first access.
export async function getAuth() {
  const rec = await redis.get(AUTH_KEY);
  if (rec && rec.salt && rec.hash) return rec;

  const salt = randomBytes(16).toString('hex');
  const hashHex = deriveHash(DEFAULT_PASSWORD, salt).toString('hex');
  const seeded = {
    username: DEFAULT_USERNAME,
    salt,
    hash: hashHex,
    createdAt: new Date().toISOString(),
  };
  try { await redis.set(AUTH_KEY, seeded); } catch { /* ignore write error */ }
  return seeded;
}

export function verifyUsername(username, rec) {
  const expected = String(rec?.username || DEFAULT_USERNAME).trim().toLowerCase();
  const actual = String(username || '').trim().toLowerCase();
  return actual.length > 0 && actual === expected;
}

export function verifyPassword(password, rec) {
  const computed = deriveHash(password, rec.salt);
  const stored = Buffer.from(rec.hash, 'hex');
  return computed.length === stored.length && timingSafeEqual(computed, stored);
}

export async function setNewPassword(newPassword) {
  const rec = await getAuth();
  const salt = randomBytes(16).toString('hex');
  const hashHex = deriveHash(newPassword, salt).toString('hex');
  await redis.set(AUTH_KEY, {
    username: rec?.username || DEFAULT_USERNAME,
    salt,
    hash: hashHex,
    updatedAt: new Date().toISOString(),
  });
}

// Issue a session token that expires at the next Sunday midnight (max 1 week).
export async function issueSession(clientExpiresAtMs = null) {
  const nowMs = Date.now();
  const maxExpiryMs = nowMs + MAX_SESSION_TTL * 1000;
  let expiresAt = getNextSundayExpiryMs(nowMs);

  const parsedClient = Number(clientExpiresAtMs);
  if (Number.isFinite(parsedClient) && parsedClient > nowMs + 60_000 && parsedClient <= maxExpiryMs) {
    expiresAt = parsedClient;
  }

  const ttlSeconds = Math.max(60, Math.min(MAX_SESSION_TTL, Math.ceil((expiresAt - nowMs) / 1000)));
  const token = randomBytes(32).toString('hex');
  await redis.set(
    SESSION_PREFIX + token,
    { createdAt: new Date(nowMs).toISOString(), expiresAt },
    { ex: ttlSeconds },
  );
  return { token, expiresAt };
}

export async function verifySession(token) {
  if (!token || typeof token !== 'string') return false;
  try {
    const v = await redis.get(SESSION_PREFIX + token);
    if (!v) return false;
    if (v.expiresAt && Date.now() >= Number(v.expiresAt)) {
      await revokeSession(token);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function revokeSession(token) {
  if (!token) return;
  try { await redis.del(SESSION_PREFIX + token); } catch { /* ignore */ }
}
