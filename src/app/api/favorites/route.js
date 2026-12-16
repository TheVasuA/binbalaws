import { Redis } from '@upstash/redis';
import { NextResponse } from 'next/server';

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

const KV_KEY = 'bindash_fav_symbols';

function normalizeFavorites(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const sym = String(item || '').trim().toUpperCase();
    if (!sym || seen.has(sym)) continue;
    seen.add(sym);
    out.push(sym);
  }
  return out;
}

export async function GET() {
  try {
    const raw = await redis.get(KV_KEY);
    if (raw === null || raw === undefined) {
      return NextResponse.json({ success: true, exists: false, favorites: [] });
    }
    const favorites = normalizeFavorites(raw);
    return NextResponse.json({ success: true, exists: true, favorites });
  } catch (error) {
    console.error('Favorites GET error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const favorites = normalizeFavorites(body?.favorites);
    await redis.set(KV_KEY, favorites);
    return NextResponse.json({ success: true, favorites });
  } catch (error) {
    console.error('Favorites POST error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
