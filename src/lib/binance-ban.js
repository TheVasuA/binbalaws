import { Redis } from '@upstash/redis';

export const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

const BAN_KEY = 'binance:ban_until';
const DEFAULT_COOLDOWN_MS = 60_000;
let _banUntilMs = 0;

export function isRateLimitError(err) {
  const status = err?.response?.status;
  const msg = String(err?.message || '');
  return (
    status === 418 ||
    status === 429 ||
    /-1003|Way too many requests|banned until|status code (418|429)/i.test(msg)
  );
}

export async function getBanUntilMs() {
  const now = Date.now();
  if (_banUntilMs > now) return _banUntilMs;
  try {
    const raw = await redis.get(BAN_KEY);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > now) {
      _banUntilMs = parsed;
      return parsed;
    }
  } catch { /* ignore redis errors */ }
  return 0;
}

export async function recordBanIfRateLimited(err) {
  if (!isRateLimitError(err)) return 0;

  const msg = String(err?.message || '');
  let untilMs = Date.now() + DEFAULT_COOLDOWN_MS;
  const match = msg.match(/banned until (\d{10,13})/i);
  if (match) {
    const rawTs = Number(match[1]);
    if (Number.isFinite(rawTs) && rawTs > 0) {
      untilMs = match[1].length <= 10 ? rawTs * 1000 : rawTs;
    }
  }

  if (untilMs > _banUntilMs) {
    _banUntilMs = untilMs;
  }

  const ttlSec = Math.max(5, Math.min(24 * 60 * 60, Math.ceil((untilMs - Date.now()) / 1000) + 5));
  try {
    await redis.set(BAN_KEY, String(untilMs), { ex: ttlSec });
  } catch { /* ignore */ }

  console.warn(`[Binance Circuit Breaker] Pausing REST calls until ${new Date(untilMs).toISOString()}`);
  return untilMs;
}

export async function readStale(staleKey) {
  try {
    const stale = await redis.get(staleKey);
    if (stale !== null && stale !== undefined) return stale;
  } catch { /* ignore */ }
  return null;
}
