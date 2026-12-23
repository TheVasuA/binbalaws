import { NextResponse } from 'next/server';
import { get24hrTickers, getFuturesMarkPricesForSymbols } from '@/lib/binance';
import { redis, getBanUntilMs, recordBanIfRateLimited, readStale } from '@/lib/binance-ban';

const PRICE_CACHE_TTL_SEC = 5;

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const symbolsParam = searchParams.get('symbols');
    const mode = searchParams.get('mode') === 'mark' ? 'mark' : '24hr';
    const symbols = symbolsParam
      ? symbolsParam.split(',').map((s) => s.replace('/', '').trim().toUpperCase()).filter(Boolean)
      : ['BTCUSDT', 'ETHUSDT', 'BNBUSDT'];

    const cacheKey = `cache:prices:${mode}:${[...symbols].sort().join(',')}`;
    const staleKey = `stale:prices:${mode}:${[...symbols].sort().join(',')}`;

    // 1. Serve fresh shared cache if available.
    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null && cached !== undefined) {
        return NextResponse.json({
          success: true,
          data: cached,
          cached: true,
          lastUpdated: new Date().toISOString(),
        });
      }
    } catch { /* ignore redis errors */ }

    // 2. Respect shared Binance IP-ban circuit breaker — never hammer during a ban.
    const banUntil = await getBanUntilMs();
    if (banUntil > Date.now()) {
      const stale = await readStale(staleKey);
      return NextResponse.json({
        success: true,
        data: stale || {},
        rateLimited: true,
        banUntil,
        lastUpdated: new Date().toISOString(),
      });
    }

    // 3. Call Binance and record any rate-limit ban immediately.
    let prices;
    try {
      prices = mode === 'mark'
        ? await getFuturesMarkPricesForSymbols(symbols)
        : await get24hrTickers(symbols);
    } catch (err) {
      await recordBanIfRateLimited(err);
      const stale = await readStale(staleKey);
      if (stale !== null) {
        return NextResponse.json({
          success: true,
          data: stale,
          stale: true,
          lastUpdated: new Date().toISOString(),
        });
      }
      throw err;
    }

    try {
      await redis.set(cacheKey, prices, { ex: PRICE_CACHE_TTL_SEC });
      await redis.set(staleKey, prices, { ex: 60 * 60 });
    } catch { /* ignore redis errors */ }

    return NextResponse.json({
      success: true,
      data: prices,
      lastUpdated: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Prices API error:', error);
    return NextResponse.json({
      error: error.message,
    }, { status: 500 });
  }
}
