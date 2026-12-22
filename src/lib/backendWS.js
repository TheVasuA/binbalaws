'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useDispatch } from 'react-redux';
import { setFuturesLive } from '@/store/slices/futuresSlice';

/**
 * Live Futures Portfolio Hook
 *
 * How it works:
 *   - Full snapshot (positions + SL/TP algo orders) ONCE on load, then every 5 min
 *   - Public @miniTicker WebSocket → live price → live PnL / portfolio value
 *   - Authenticated User Data Stream → LIVE wallet balance + open orders (pushed
 *     instantly by Binance via ACCOUNT_UPDATE / ORDER_TRADE_UPDATE)
 *   - A 60s REST poll remains only as a fallback if a stream is briefly down
 *
 * SL/TP stay on the slow 5-min cycle (they rarely change and the algo-order
 * fetch is heavier).
 */

const REST_REFRESH_MS = 15_000;      // 15s — safety fallback poll for positions + SL/TP
const BALANCE_REFRESH_MS = 60_000;   // 60s — balance/orders/dailyPnl safety poll

const WS_URL = process.env.NEXT_PUBLIC_BINANCE_TESTNET === 'true'
  ? 'wss://stream.binancefuture.com'
  : 'wss://fstream.binance.com';

function calcPnl(side, positionAmt, entryPrice, markPrice) {
  if (!markPrice || !entryPrice || !positionAmt) return 0;
  return side === 'LONG'
    ? (markPrice - entryPrice) * positionAmt
    : (entryPrice - markPrice) * positionAmt;
}

export function useBackendFuturesStream() {
  const dispatch = useDispatch();
  const [account, setAccount] = useState(null);
  const [positions, setPositions] = useState([]);
  const [openOrders, setOpenOrders] = useState([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [dailyPnl, setDailyPnl] = useState(null); // { realizedPnl, ... }

  const positionsRef = useRef(positions);
  positionsRef.current = positions;

  const wsRef = useRef(null); // holds the price EventSource (SSE)
  const symbolsRef = useRef('');

  // ─── REST: fetch account + positions + orders ─────────────────────────────
  const fetchAccount = useCallback(async (fresh = false) => {
    try {
      const res = await fetch(`/api/futures?type=positions${fresh ? '&fresh=1' : ''}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'API error');

      const d = json.data;
      setAccount(d.account || null);
      setOpenOrders(d.openOrders || []);
      setError(null);
      setLoaded(true);

      // Today's realized PnL for the circuit-breaker badge (best-effort).
      fetch('/api/futures?type=dailyPnl', { cache: 'no-store' })
        .then((r) => r.json())
        .then((j) => { if (j.success && j.data) setDailyPnl(j.data); })
        .catch(() => { /* ignore */ });

      // Update positions (clear immediately if none open)
      if (Array.isArray(d.positions)) {
        setPositions(d.positions.map(p => ({
          ...p,
          positionAmt: Math.abs(parseFloat(p.positionAmt || 0)),
          entryPrice: parseFloat(p.entryPrice || 0),
          markPrice: parseFloat(p.markPrice || 0),
          unrealizedProfit: parseFloat(p.unrealizedProfit || 0),
          leverage: parseInt(p.leverage || 0),
          side: p.side || (parseFloat(p.positionAmt) > 0 ? 'LONG' : 'SHORT'),
        })));
      }
    } catch (err) {
      console.error('[REST] Fetch error:', err.message);
      setError(err.message);
    }
  }, []);

  // ─── Light REST poll: wallet balance + open orders only ───────────────────
  // Keeps live balance, total portfolio value and the pending-orders list fresh
  // without re-fetching positions/SL-TP (which stay on the slow 5-min cycle).
  const fetchBalanceAndOrders = useCallback(async () => {
    try {
      const [accRes, ordRes, pnlRes] = await Promise.all([
        fetch('/api/futures?type=account', { cache: 'no-store' }),
        fetch('/api/futures?type=orders', { cache: 'no-store' }),
        fetch('/api/futures?type=dailyPnl', { cache: 'no-store' }),
      ]);
      const accJson = await accRes.json();
      const ordJson = await ordRes.json();
      const pnlJson = await pnlRes.json();

      if (accJson.success && accJson.data) {
        // Merge only the balance fields; keep everything else the snapshot set.
        setAccount(prev => ({ ...(prev || {}), ...accJson.data }));
      }
      if (ordJson.success && Array.isArray(ordJson.data)) {
        setOpenOrders(ordJson.data);
      }
      // Today's realized PnL — drives the target / loss-limit bars.
      if (pnlJson.success && pnlJson.data) {
        setDailyPnl(pnlJson.data);
      }
      setError(null);
    } catch (err) {
      console.error('[REST balance] Fetch error:', err.message);
    }
  }, []);

  // ─── Full snapshot on load, on tab focus/return, and every 15s fallback ──
  useEffect(() => {
    fetchAccount(); // immediate first fetch on browser load
    const id = setInterval(() => fetchAccount(false), REST_REFRESH_MS);

    let lastFocusSync = 0;
    const syncOnReturn = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFocusSync < 2000) return; // debounce rapid focus+visibility events
      lastFocusSync = now;
      fetchAccount(true);
    };

    window.addEventListener('focus', syncOnReturn);
    document.addEventListener('visibilitychange', syncOnReturn);

    return () => {
      clearInterval(id);
      window.removeEventListener('focus', syncOnReturn);
      document.removeEventListener('visibilitychange', syncOnReturn);
    };
  }, [fetchAccount]);

  // ─── Balance + orders safety refresh ──────────────────────────────────────
  // The User Data Stream (below) pushes balance/orders live. This slow poll is
  // only a fallback in case the stream is briefly down; it runs every 60s.
  useEffect(() => {
    if (!account) return; // wait for the first full snapshot
    const id = setInterval(fetchBalanceAndOrders, BALANCE_REFRESH_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!account, fetchBalanceAndOrders]);

  // ─── Compute live balance from positions ──────────────────────────────────
  const liveAccount = useMemo(() => {
    if (!account) return null;
    const totalUnrealizedProfit = positions.reduce(
      (sum, p) => sum + (p.unrealizedProfit || 0), 0
    );
    const totalWalletBalance = Number(account.totalWalletBalance || 0);
    const totalMarginBalance = totalWalletBalance + totalUnrealizedProfit;
    const availableBalance = Number(account.availableBalance || 0);

    return {
      ...account,
      totalWalletBalance,
      totalUnrealizedProfit,
      totalMarginBalance,
      availableBalance,
      currentBalance: totalMarginBalance,
    };
  }, [account, positions]);

  // Keep shared Redux store (header Margin Balance, goal tracker, etc.) in sync
  // with live WebSocket & 2s mark-price updates.
  useEffect(() => {
    if (!liveAccount) return;
    dispatch(setFuturesLive({
      account: liveAccount,
      positions,
      openOrders,
    }));
  }, [dispatch, liveAccount, positions, openOrders]);

  // ─── Live prices via 2s REST API poll for opened positions only ──────────
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (positions.length === 0) {
      symbolsRef.current = '';
      setWsConnected(false);
      return;
    }

    const symbols = [...new Set(positions.map(p => p.symbol.toUpperCase()))].sort();
    symbolsRef.current = symbols.join(',');
    const url = `/api/prices?symbols=${encodeURIComponent(symbols.join(','))}&mode=mark`;
    let cancelled = false;

    const pollPrices = async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (cancelled || !json?.success || !json?.data) return;

        setWsConnected(true);
        const priceMap = json.data;
        setPositions(prev => {
          let changed = false;
          const next = prev.map(p => {
            const price = Number(priceMap[p.symbol]?.price);
            if (!Number.isFinite(price) || price <= 0) return p;
            if (Math.abs((p.markPrice || 0) - price) < 1e-9) return p;
            changed = true;
            return {
              ...p,
              markPrice: price,
              unrealizedProfit: calcPnl(p.side, p.positionAmt, p.entryPrice, price),
            };
          });
          return changed ? next : prev;
        });
      } catch {
        if (!cancelled) setWsConnected(false);
      }
    };

    pollPrices();
    const id = setInterval(pollPrices, 2000);

    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [positions.map(p => p.symbol).sort().join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── User Data Stream: LIVE wallet balance + open orders (authenticated) ──
  // Binance pushes ACCOUNT_UPDATE (balances) and ORDER_TRADE_UPDATE (orders)
  // the instant they change. This replaces the need to poll for them.
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let stopped = false;
    let ws = null;
    let listenKey = null;
    let reconnectTimer = null;
    let keepaliveTimer = null;

    async function fetchOrdersNow() {
      try {
        const res = await fetch('/api/futures?type=orders', { cache: 'no-store' });
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) setOpenOrders(json.data);
      } catch { /* ignore */ }
    }

    async function start() {
      if (stopped) return;
      try {
        const res = await fetch('/api/listenkey?type=futures');
        const json = await res.json();
        listenKey = json.listenKey;
        if (!listenKey) throw new Error('No listenKey');
      } catch (err) {
        console.error('[UserWS] listenKey failed:', err.message);
        reconnectTimer = setTimeout(start, 5000);
        return;
      }
      if (stopped) return;

      const url = `${WS_URL}/ws/${listenKey}`;
      try {
        ws = new WebSocket(url);
      } catch {
        reconnectTimer = setTimeout(start, 5000);
        return;
      }

      ws.onopen = () => {
        console.log('[UserWS] ✅ Connected (live balance + orders)');
        // Catch up immediately in case any exit/entry happened while disconnected.
        fetchAccount(true);
        // Keepalive the listenKey every 30 min (Binance expires it after 60).
        clearInterval(keepaliveTimer);
        keepaliveTimer = setInterval(() => {
          fetch(`/api/listenkey?type=futures&listenKey=${listenKey}`, { method: 'PUT' })
            .catch(() => { /* ignore */ });
        }, 30 * 60_000);
      };

      ws.onmessage = (e) => {
        if (stopped) return;
        let msg;
        try { msg = JSON.parse(e.data); } catch { return; }

        // Live wallet balance from ACCOUNT_UPDATE (event: 'ACCOUNT_UPDATE').
        if (msg.e === 'ACCOUNT_UPDATE') {
          const balances = msg.a?.B || [];
          const usdt = balances.find(b => b.a === 'USDT');
          if (usdt) {
            const wallet = parseFloat(usdt.wb); // wallet balance
            const crossWallet = parseFloat(usdt.cw);
            setAccount(prev => ({
              ...(prev || {}),
              totalWalletBalance: Number.isFinite(wallet) ? wallet : prev?.totalWalletBalance,
              availableBalance: Number.isFinite(crossWallet) ? crossWallet : prev?.availableBalance,
            }));
          }

          // Apply live position amount/entry changes immediately so a new/closed
          // position shows up right away (keyed by symbol+side for Hedge mode).
          const posUpdates = msg.a?.P || [];
          if (posUpdates.length) {
            let needsSnapshotRefresh = false;
            setPositions(prev => {
              const map = new Map(prev.map(p => [`${p.symbol}:${p.side}`, p]));
              posUpdates.forEach(u => {
                const amt = parseFloat(u.pa);
                const ps = String(u.ps || '').toUpperCase();
                if (!amt) {
                  if (ps === 'LONG' || ps === 'SHORT') {
                    map.delete(`${u.s}:${ps}`);
                  } else {
                    // One-way mode (BOTH) — remove any entry for this symbol.
                    for (const [key, val] of map.entries()) {
                      if (val.symbol === u.s) map.delete(key);
                    }
                  }
                  needsSnapshotRefresh = true;
                  return;
                }
                const side = (ps === 'LONG' || ps === 'SHORT') ? ps : (amt > 0 ? 'LONG' : 'SHORT');
                const key = `${u.s}:${side}`;
                const existing = map.get(key) || {};
                if (!existing.symbol) needsSnapshotRefresh = true;
                map.set(key, {
                  ...existing,
                  symbol: u.s,
                  positionAmt: Math.abs(amt),
                  entryPrice: parseFloat(u.ep) || existing.entryPrice || 0,
                  unrealizedProfit: Number.isFinite(parseFloat(u.up)) ? parseFloat(u.up) : (existing.unrealizedProfit || 0),
                  side,
                  markPrice: existing.markPrice || parseFloat(u.ep) || 0,
                  leverage: existing.leverage || 0,
                });
              });
              return [...map.values()];
            });
            // Fetch fresh snapshot right away so leverage, liqPrice, SL/TP and orders sync.
            if (needsSnapshotRefresh) {
              fetchAccount(true);
            }
          }
        }

        // Live open-orders & position refresh on any order lifecycle event.
        if (msg.e === 'ORDER_TRADE_UPDATE') {
          const status = msg.o?.X;
          if (status === 'FILLED' || status === 'PARTIALLY_FILLED') {
            fetchAccount(true);
          } else {
            fetchOrdersNow();
          }
        }
      };

      ws.onerror = () => { /* onclose handles reconnect */ };

      ws.onclose = () => {
        clearInterval(keepaliveTimer);
        if (stopped) return;
        console.log('[UserWS] Closed, reconnecting…');
        reconnectTimer = setTimeout(start, 2000);
      };
    }

    start();

    return () => {
      stopped = true;
      clearTimeout(reconnectTimer);
      clearInterval(keepaliveTimer);
      if (ws) { try { ws.close(1000); } catch { /* noop */ } }
      // Best-effort close of the listenKey server-side.
      if (listenKey) {
        fetch(`/api/listenkey?type=futures&listenKey=${listenKey}`, { method: 'DELETE' })
          .catch(() => { /* ignore */ });
      }
    };
  }, []); // once per mount

  return {
    account: liveAccount,
    positions,
    openOrders,
    wsConnected,
    error,
    loaded,
    dailyPnl,
    refetch: () => fetchAccount(true),
  };
}
