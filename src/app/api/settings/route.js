import { Redis } from '@upstash/redis';
import { NextResponse } from 'next/server';
import { verifySettingsSession } from '@/lib/settings-auth';

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

const KV_KEY = 'portfolio_settings';

// Defaults — kept in sync with src/lib/settings.js DEFAULT_SETTINGS.
const DEFAULTS = {
  startingBalance: 0,     // USD starting balance for Goal Tracker (0 = auto)
  goalTarget: 25000,      // USD target for the compound goal
  compoundPercent: 2,      // % gain aimed per trade
  defaultLeverage: 15,     // leverage pre-filled on new orders
  inrRate: 100,            // USD → INR multiplier used for PnL display
  maxLeverageWarn: 20,       // warn/flag when a position leverage is >= this
  riskPerTradePercent: 2,    // % of wallet risked per trade (SL sizing helper)
  maxOpenPositions: 3,       // max concurrent positions before a danger badge shows
  orderAlertMinutes: 15,     // new-order alarm stays active this many minutes
  orderAlertBeep: 1,         // 1 = beep when a new order is placed
  maxOpenOrders: 5,          // max concurrent orders before a warning is shown
  dailyLossLimitPercent: 10, // circuit breaker: block new orders once today's
                             // realized loss reaches this % of margin balance
  alarmLossPercent: 8,       // beep + alert when daily loss reaches this % of margin
  autoCloseOnBreaker: 0,     // 1 = auto-close all positions (except >=20x) when
                             // the daily loss limit is hit; 0 = only block
  allowOrdersAfterBreach: 0, // 1 = allow new orders even after the daily loss
                             // limit is breached (override the circuit breaker)
  baseBalance: 0,             // base balance protection target (close all when overall reaches this)
  baseBalanceAlarmPercent: 10, // alarm at this % before base balance
  baseBalanceAutoClose: 1,    // 1 = auto-close all when base balance reached
  baseBalanceProfitPercent: 10, // today profit % added to base balance next day
  continuousAlarmEnabled: 1,  // 1 = sound the repeating 15-min alarm on alerts
  continuousAlarmMinutes: 15, // how long the repeating alarm sounds (minutes)
  alarmTone: 'classic',       // selected alarm tone id (string, see ALARM_TONES)
  alarmMuted: 0,              // 1 = mute all alarm & beep sounds globally
};

// Keys whose values are strings (not coerced to Number on save).
const STRING_KEYS = new Set(['alarmTone']);

export async function GET() {
  try {
    const data = await redis.get(KV_KEY);
    return NextResponse.json({ ...DEFAULTS, ...(data || {}) });
  } catch (error) {
    console.error('Settings GET error:', error);
    return NextResponse.json(DEFAULTS);
  }
}

export async function POST(request) {
  try {
    const body = await request.json();

    // Writes require an unlock session token (issued by /api/settings-auth on
    // verify). This makes the Settings lock protect the API too, not just the UI.
    if (!(await verifySettingsSession(request.headers.get('x-settings-token')))) {
      return NextResponse.json({ success: false, error: 'Settings are locked — unlock first' }, { status: 401 });
    }

    // Whitelist + coerce to numbers (string keys pass through) so we never
    // persist junk.
    const clean = {};
    for (const key of Object.keys(DEFAULTS)) {
      if (body[key] !== undefined && body[key] !== null && body[key] !== '') {
        if (STRING_KEYS.has(key)) {
          clean[key] = String(body[key]);
        } else {
          const num = Number(body[key]);
          if (Number.isFinite(num)) clean[key] = num;
        }
      }
    }

    const existing = (await redis.get(KV_KEY)) || {};
    const data = { ...DEFAULTS, ...existing, ...clean, updatedAt: new Date().toISOString() };

    await redis.set(KV_KEY, data);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Settings POST error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    if (!(await verifySettingsSession(request.headers.get('x-settings-token')))) {
      return NextResponse.json({ success: false, error: 'Settings are locked — unlock first' }, { status: 401 });
    }
    await redis.del(KV_KEY);
    return NextResponse.json({ success: true, data: DEFAULTS });
  } catch (error) {
    console.error('Settings DELETE error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
