// Server-Sent Events (SSE) price proxy backed by a single shared Binance
// Futures WebSocket (!markPrice@arr@1s).
//
// The browser cannot reliably receive Binance WebSocket data frames in some
// networks (a proxy/firewall lets the WS handshake through but drops the frames),
// which freezes live PnL / portfolio value. This endpoint sidesteps that: the
// Next.js server maintains ONE shared WebSocket to Binance Futures (0 REST
// weight) and fans out the live mark prices to all connected SSE viewers.
//
// Usage (client): new EventSource('/api/futures/stream?symbols=btcusdt,ethusdt')
// Each message is JSON: { "BTCUSDT": 77210.6, "ETHUSDT": 3123.4, ... }

export const dynamic = 'force-dynamic';

const WS_URL =
  process.env.BINANCE_TESTNET === 'true' || process.env.NEXT_PUBLIC_BINANCE_TESTNET === 'true'
    ? 'wss://stream.binancefuture.com/ws/!markPrice@arr@1s'
    : 'wss://fstream.binance.com/ws/!markPrice@arr@1s';

const IDLE_CLOSE_MS = 30_000;
const STALE_WS_MS = 15_000;
const MAX_BACKOFF_MS = 30_000;

// Persist singleton state across Next.js route module reloads.
const g = globalThis;
if (!g.__binanceMarkPriceStream) {
  g.__binanceMarkPriceStream = {
    ws: null,
    prices: Object.create(null), // { [symbol]: markPrice }
    subscribers: new Set(),      // Set<() => void>
    reconnectTimer: null,
    idleTimer: null,
    watchdogTimer: null,
    backoffMs: 1000,
    lastMessageAt: 0,
  };
}
const state = g.__binanceMarkPriceStream;

function notifySubscribers() {
  for (const cb of state.subscribers) {
    try {
      cb();
    } catch {
      // Ignore subscriber errors; cleanup handles closed streams.
    }
  }
}

function clearTimers() {
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
  if (state.watchdogTimer) {
    clearInterval(state.watchdogTimer);
    state.watchdogTimer = null;
  }
}

function closeSharedWs() {
  clearTimers();
  if (state.ws) {
    try {
      state.ws.close();
    } catch {
      // ignore
    }
    state.ws = null;
  }
}

function scheduleReconnect() {
  if (state.subscribers.size === 0 || state.reconnectTimer) return;
  const delay = state.backoffMs;
  state.backoffMs = Math.min(state.backoffMs * 2, MAX_BACKOFF_MS);
  state.reconnectTimer = setTimeout(() => {
    state.reconnectTimer = null;
    ensureSharedWs();
  }, delay);
}

function ensureSharedWs() {
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }

  if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  if (typeof WebSocket === 'undefined') {
    console.error('[MarkPriceWS] Global WebSocket is not available in this Node runtime.');
    return;
  }

  clearTimers();

  let ws;
  try {
    ws = new WebSocket(WS_URL);
  } catch (err) {
    console.error('[MarkPriceWS] Failed to create WebSocket:', err.message);
    scheduleReconnect();
    return;
  }

  state.ws = ws;
  state.lastMessageAt = Date.now();

  ws.addEventListener('open', () => {
    state.backoffMs = 1000;
    state.lastMessageAt = Date.now();
    console.log('[MarkPriceWS] Connected to', WS_URL);
  });

  ws.addEventListener('message', (event) => {
    state.lastMessageAt = Date.now();
    let payload;
    try {
      payload = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
    } catch {
      return;
    }

    if (!Array.isArray(payload)) return;

    let updated = false;
    for (const item of payload) {
      if (!item?.s) continue;
      const markPrice = parseFloat(item.p);
      if (Number.isFinite(markPrice)) {
        state.prices[item.s] = markPrice;
        updated = true;
      }
    }

    if (updated) {
      notifySubscribers();
    }
  });

  ws.addEventListener('error', () => {
    // 'close' event will handle reconnect.
  });

  ws.addEventListener('close', () => {
    if (state.ws === ws) {
      state.ws = null;
    }
    clearTimers();
    if (state.subscribers.size > 0) {
      scheduleReconnect();
    }
  });

  // Watchdog: reconnect if Binance stops sending frames for >15s while viewers are connected.
  state.watchdogTimer = setInterval(() => {
    if (state.subscribers.size === 0) return;
    if (state.ws && state.ws.readyState === WebSocket.OPEN && Date.now() - state.lastMessageAt > STALE_WS_MS) {
      console.warn('[MarkPriceWS] Stale stream (>15s without frames), reconnecting…');
      closeSharedWs();
      scheduleReconnect();
    }
  }, 5000);
}

function addSubscriber(cb) {
  state.subscribers.add(cb);
  ensureSharedWs();
  return () => {
    state.subscribers.delete(cb);
    if (state.subscribers.size === 0 && !state.idleTimer) {
      state.idleTimer = setTimeout(() => {
        state.idleTimer = null;
        if (state.subscribers.size === 0) {
          closeSharedWs();
        }
      }, IDLE_CLOSE_MS);
    }
  };
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const symbolsParam = (searchParams.get('symbols') || '').trim();
  const wanted = symbolsParam
    ? new Set(symbolsParam.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean))
    : null; // null = all symbols

  const encoder = new TextEncoder();
  let unsubscribe = null;
  let keepaliveTimer = null;
  let closed = false;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    if (keepaliveTimer) {
      clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
  };

  const stream = new ReadableStream({
    start(controller) {
      const send = (obj) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {
          cleanup();
        }
      };

      const lastSent = Object.create(null);

      const pushPrices = () => {
        if (closed) return;
        const out = {};
        if (wanted) {
          for (const sym of wanted) {
            const p = state.prices[sym];
            if (Number.isFinite(p) && lastSent[sym] !== p) {
              lastSent[sym] = p;
              out[sym] = p;
            }
          }
        } else {
          for (const [sym, p] of Object.entries(state.prices)) {
            if (Number.isFinite(p) && lastSent[sym] !== p) {
              lastSent[sym] = p;
              out[sym] = p;
            }
          }
        }
        if (Object.keys(out).length) send(out);
      };

      send({ connected: true });
      pushPrices();

      unsubscribe = addSubscriber(pushPrices);

      // Periodic SSE comment keeps proxies from timing out idle streams.
      keepaliveTimer = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          cleanup();
        }
      }, 15_000);
    },
    cancel() {
      cleanup();
    },
  });

  // Abort cleanup when the client disconnects.
  request.signal?.addEventListener('abort', cleanup);

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
