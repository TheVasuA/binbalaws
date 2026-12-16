import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { Redis } from '@upstash/redis';

// Server-side auth + session logic for both:
//   1. Website login (`scope = 'site'`): username `bala`, default `Bala@1994`, expires next Sunday (max 1 week)
//   2. Settings lock (`scope = 'settings'`): default `Suba@1994`, 8-hour session
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

const SITE_AUTH_KEY = 'site_auth_v2';
const SITE_SESSION_PREFIX = 'site_session:';
const MAX_SITE_TTL = 7 * 24 * 60 * 60; // 1 week (7 days)
const DEFAULT_USERNAME = 'bala';
const DEFAULT_SITE_PASSWORD = 'Bala@1994';

const SETTINGS_AUTH_KEY = 'settings_lock_auth';
const SETTINGS_SESSION_PREFIX = 'settings_lock_session:';
const SETTINGS_SESSION_TTL = 8 * 60 * 60; // 8 hours
const DEFAULT_SETTINGS_PASSWORD = 'Suba@1994';

function getScopeConfig(scope) {
  if (scope === 'settings') {
    return {
      authKey: SETTINGS_AUTH_KEY,
      sessionPrefix: SETTINGS_SESSION_PREFIX,
      defaultPassword: DEFAULT_SETTINGS_PASSWORD,
      isSettings: true,
    };
  }
  return {
    authKey: SITE_AUTH_KEY,
    sessionPrefix: SITE_SESSION_PREFIX,
    defaultPassword: DEFAULT_SITE_PASSWORD,
    isSettings: false,
  };
}

function deriveHash(password, saltHex) {
  return scryptSync(String(password || ''), saltHex, 64);
}

// Compute the upcoming Sunday 00:00:00 (at most 7 days from now).
export function getNextSundayExpiryMs(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const daysUntilSunday = (7 - d.getDay()) % 7 || 7;
  d.setDate(d.getDate() + daysUntilSunday);
  d.setHours(0, 0, 0, 0);
  return Math.min(d.getTime(), nowMs + MAX_SITE_TTL * 1000);
}

export async function getAuth(scope = 'site') {
  const cfg = getScopeConfig(scope);
  const rec = await redis.get(cfg.authKey);
  if (rec && rec.salt && rec.hash) return rec;

  const salt = randomBytes(16).toString('hex');
  const hashHex = deriveHash(cfg.defaultPassword, salt).toString('hex');
  const seeded = {
    ...(cfg.isSettings ? {} : { username: DEFAULT_USERNAME }),
    salt,
    hash: hashHex,
    createdAt: new Date().toISOString(),
  };
  try { await redis.set(cfg.authKey, seeded); } catch { /* ignore write error */ }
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

export async function setNewPassword(newPassword, scope = 'site') {
  const cfg = getScopeConfig(scope);
  const rec = await getAuth(scope);
  const salt = randomBytes(16).toString('hex');
  const hashHex = deriveHash(newPassword, salt).toString('hex');
  await redis.set(cfg.authKey, {
    ...(cfg.isSettings ? {} : { username: rec?.username || DEFAULT_USERNAME }),
    salt,
    hash: hashHex,
    updatedAt: new Date().toISOString(),
  });
}

export async function issueSession(clientExpiresAtMs = null, scope = 'site') {
  const cfg = getScopeConfig(scope);
  const nowMs = Date.now();

  if (cfg.isSettings) {
    const expiresAt = nowMs + SETTINGS_SESSION_TTL * 1000;
    const token = randomBytes(32).toString('hex');
    await redis.set(
      cfg.sessionPrefix + token,
      { createdAt: new Date(nowMs).toISOString(), expiresAt },
      { ex: SETTINGS_SESSION_TTL },
    );
    return { token, expiresAt };
  }

  const maxExpiryMs = nowMs + MAX_SITE_TTL * 1000;
  let expiresAt = getNextSundayExpiryMs(nowMs);
  const parsedClient = Number(clientExpiresAtMs);
  if (Number.isFinite(parsedClient) && parsedClient > nowMs + 60_000 && parsedClient <= maxExpiryMs) {
    expiresAt = parsedClient;
  }

  const ttlSeconds = Math.max(60, Math.min(MAX_SITE_TTL, Math.ceil((expiresAt - nowMs) / 1000)));
  const token = randomBytes(32).toString('hex');
  await redis.set(
    cfg.sessionPrefix + token,
    { createdAt: new Date(nowMs).toISOString(), expiresAt },
    { ex: ttlSeconds },
  );
  return { token, expiresAt };
}

export async function verifySession(token, scope = 'site') {
  if (!token || typeof token !== 'string') return false;
  const cfg = getScopeConfig(scope);
  try {
    const v = await redis.get(cfg.sessionPrefix + token);
    if (!v) return false;
    if (v.expiresAt && Date.now() >= Number(v.expiresAt)) {
      await revokeSession(token, scope);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function verifySettingsSession(token) {
  return verifySession(token, 'settings');
}

export async function revokeSession(token, scope = 'site') {
  if (!token) return;
  const cfg = getScopeConfig(scope);
  try { await redis.del(cfg.sessionPrefix + token); } catch { /* ignore */ }
}
