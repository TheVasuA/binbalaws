'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFetch, formatCurrency } from '@/lib/utils';
import { useBackendFuturesStream } from '@/lib/backendWS';
import { TRADIFI_NAMES, TRADIFI_COMMODITY_NAMES } from '@/lib/tradfi';
import { useNotify } from '@/lib/notify';
import { usePortfolioSettings } from '@/lib/settings';
import FuturesPositions from '@/components/FuturesPositions';
import PendingOrders from '@/components/PendingOrders';

// ─── Constants ────────────────────────────────────────────────────────────────
const CHART_TIMEFRAMES = [
  { label: '1m', value: '1' },
  { label: '5m', value: '5' },
  { label: '15m', value: '15' },
  { label: '1h', value: '60' },
  { label: '4h', value: '240' },
  { label: '1D', value: 'D' },
  { label: '3D', value: '3D' },
];

const LEVERAGE_PRESETS = [3, 5, 10, 20, 50, 100];
const BALANCE_PCT_PRESETS = [10, 25, 50, 75, 100];
const TP_NOTIONAL_PRESETS = [2, 5, 10, 20];
const SL_NOTIONAL_PRESETS = [5, 10, 15, 25];

const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const PRICE_REFRESH_MS = 15 * 1000;

// ─── TradingView Chart ────────────────────────────────────────────────────────
function TradingViewChart({ symbol, interval }) {
  const containerRef = useRef(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !symbol) return;
    el.innerHTML = '';

    const script = document.createElement('script');
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.async = true;
    script.innerHTML = JSON.stringify({
      symbol: `BINANCE:${symbol}.P`,
      width: '100%',
      height: '100%',
      interval,
      timezone: 'Etc/UTC',
      theme: 'dark',
      style: '1',
      locale: 'en',
      backgroundColor: '#161A1E',
      gridColor: 'rgba(43, 49, 57, 0.35)',
      allow_symbol_change: false,
      hide_top_toolbar: false,
      hide_legend: false,
      withdateranges: true,
      save_image: false,
      hide_volume: true,
      studies: [
        { id: 'MAExp@tv-basicstudies', inputs: { length: 21 } },
        { id: 'MAExp@tv-basicstudies', inputs: { length: 50 } },
        { id: 'MAExp@tv-basicstudies', inputs: { length: 100 } },
        'STD;MACD',
        'STD;Stochastic_RSI',
      ],
      support_host: 'https://www.tradingview.com',
    });
    el.appendChild(script);
  }, [symbol, interval]);

  return <div ref={containerRef} className="h-full w-full" />;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function normalizeOrderQuantity(rawQty, symbolInfo) {
  let quantity = Number(rawQty);
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;

  const stepSize = Number(symbolInfo?.stepSize);
  if (Number.isFinite(stepSize) && stepSize > 0) {
    quantity = Math.floor(quantity / stepSize) * stepSize;
  }

  const quantityPrecision = symbolInfo?.quantityPrecision ?? 3;
  return Number(quantity.toFixed(quantityPrecision));
}

function getSafePricePrecision(symbolInfo) {
  const parsed = parseInt(symbolInfo?.pricePrecision, 10);
  if (!Number.isFinite(parsed)) return 4;
  return Math.min(Math.max(parsed, 0), 8);
}

function formatSmartPrice(value, precision) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '--';
  if (Number.isFinite(precision)) {
    return num.toLocaleString('en-US', {
      minimumFractionDigits: Math.min(precision, 6),
      maximumFractionDigits: Math.min(precision, 6),
    });
  }
  if (num >= 1000) return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (num >= 1) return num.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 4 });
  return num.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 6 });
}

function formatCompactVolume(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '--';
  if (num >= 1e9) return `$${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `$${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `$${(num / 1e3).toFixed(1)}K`;
  return `$${num.toFixed(0)}`;
}

function computeTriggerPriceFromUsdt({ riskUsdt, side, quantity, markPrice, type }) {
  const pnlUsdt = Number(riskUsdt);
  const qty = Number(quantity);
  const price = Number(markPrice);
  const normalizedSide = String(side || '').toUpperCase();

  if (
    !Number.isFinite(pnlUsdt) ||
    pnlUsdt <= 0 ||
    !Number.isFinite(qty) ||
    qty <= 0 ||
    !Number.isFinite(price) ||
    price <= 0 ||
    !['BUY', 'SELL'].includes(normalizedSide)
  ) {
    return null;
  }

  const delta = pnlUsdt / qty;
  if (!Number.isFinite(delta) || delta <= 0) return null;

  if (normalizedSide === 'BUY') {
    return type === 'sl' ? price - delta : price + delta;
  }
  return type === 'sl' ? price + delta : price - delta;
}

function getMaintenanceTier(notionalUsdt) {
  const n = Number(notionalUsdt);
  if (n < 50000) return { mmr: 0.004, maintAmt: 0 };
  if (n < 250000) return { mmr: 0.005, maintAmt: 50 };
  if (n < 1000000) return { mmr: 0.01, maintAmt: 1300 };
  if (n < 10000000) return { mmr: 0.025, maintAmt: 16300 };
  if (n < 20000000) return { mmr: 0.05, maintAmt: 266300 };
  return { mmr: 0.1, maintAmt: 1266300 };
}

function buildCompoundMilestoneSummary({
  startingBalance,
  completedTradesCount,
  targetAmount = 25000,
  profitPercent = 2,
}) {
  const baseBalance = Number(startingBalance);
  const completedTrades = Math.max(0, Number.parseInt(completedTradesCount, 10) || 0);
  const rate = Number(profitPercent) / 100;
  const growthFactor = 1 + rate;

  if (!Number.isFinite(baseBalance) || baseBalance <= 0 || !Number.isFinite(rate) || rate <= 0) {
    return null;
  }

  let milestoneStartBalance = baseBalance;
  for (let i = 0; i < completedTrades; i += 1) {
    milestoneStartBalance *= growthFactor;
  }

  const milestoneProfit = milestoneStartBalance * rate;
  const milestoneEndBalance = milestoneStartBalance + milestoneProfit;

  let projectedBalance = milestoneStartBalance;
  let tradesRemaining = 0;
  while (projectedBalance < targetAmount && tradesRemaining < 1000) {
    projectedBalance *= growthFactor;
    tradesRemaining += 1;
  }

  return {
    targetAmount,
    profitPercent,
    completedTrades,
    nextTradeNumber: completedTrades + 1,
    milestoneStartBalance,
    milestoneProfit,
    milestoneEndBalance,
    tradesRemaining,
    progressPercent: Math.min((milestoneStartBalance / targetAmount) * 100, 100),
  };
}

function normalizeCryptoBase(baseAsset) {
  return String(baseAsset || '')
    .toUpperCase()
    .replace(/^(1000000|1000|100)/, '');
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function NewOrderPage() {
  // Market & coin selection state
  const [search, setSearch] = useState('');
  const [assetClass, setAssetClass] = useState('crypto'); // 'crypto' | 'stocks' | 'commodities'
  const [coinsTab, setCoinsTab] = useState('all'); // 'all' | 'favorites'
  const [favorites, setFavorites] = useState([]);
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [chartInterval, setChartInterval] = useState('60');

  // Order ticket state
  const [side, setSide] = useState('BUY');
  const [orderType, setOrderType] = useState('MARKET'); // 'MARKET' | 'LIMIT'
  const [limitPrice, setLimitPrice] = useState('');
  const [isLimitPriceEdited, setIsLimitPriceEdited] = useState(false);
  const [usdtAmount, setUsdtAmount] = useState('100');
  const [leverage, setLeverage] = useState(3);

  // Risk / TP / SL state (manual only — never auto-filled)
  const [riskMode, setRiskMode] = useState('usdt'); // 'usdt' | 'price'
  const [stopLossUsdt, setStopLossUsdt] = useState('');
  const [takeProfitUsdt, setTakeProfitUsdt] = useState('');
  const [stopLossPriceInput, setStopLossPriceInput] = useState('');
  const [takeProfitPriceInput, setTakeProfitPriceInput] = useState('');

  // Submission & compound state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitResult, setSubmitResult] = useState(null);
  const [compoundData, setCompoundData] = useState({ startingBalance: null, completedTrades: [] });
  const [compoundLoading, setCompoundLoading] = useState(true);
  const [goalTarget, setGoalTarget] = useState(25000);
  const [runningTab, setRunningTab] = useState('positions'); // 'positions' | 'orders'

  const { settings } = usePortfolioSettings();
  const { notify } = useNotify();
  const orderAlertTimer = useRef(null);

  const orderAlertMinutes = Number(settings?.orderAlertMinutes) || 15;
  const orderAlertBeep = Number(settings?.orderAlertBeep) === 1;
  const maxOpenOrders = Number(settings?.maxOpenOrders) || 5;

  // Hydrate URL ?symbol=, localStorage favorites, and sync with database
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const s = params.get('symbol');
    if (s) setSymbol(s.toUpperCase());

    let localFavs = [];
    try {
      const savedFavs = JSON.parse(localStorage.getItem('bindash_fav_symbols') || '[]');
      if (Array.isArray(savedFavs)) {
        localFavs = savedFavs;
        setFavorites(savedFavs);
      }
    } catch {
      // ignore storage errors
    }

    let cancelled = false;
    const syncFavorites = async () => {
      try {
        const res = await fetch('/api/favorites');
        if (!res.ok) return;
        const json = await res.json();
        if (cancelled || !json?.success) return;

        if (json.exists && Array.isArray(json.favorites)) {
          setFavorites(json.favorites);
          try {
            localStorage.setItem('bindash_fav_symbols', JSON.stringify(json.favorites));
          } catch {
            // ignore storage errors
          }
        } else if (!json.exists && localFavs.length > 0) {
          await fetch('/api/favorites', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ favorites: localFavs }),
          });
        }
      } catch {
        // ignore network/db errors and keep localStorage copy
      }
    };
    syncFavorites();

    return () => {
      cancelled = true;
    };
  }, []);

  const toggleFavorite = useCallback((sym, e) => {
    e?.stopPropagation();
    setFavorites((prev) => {
      const next = prev.includes(sym) ? prev.filter((item) => item !== sym) : [...prev, sym];
      try {
        localStorage.setItem('bindash_fav_symbols', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      fetch('/api/favorites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ favorites: next }),
      }).catch(() => {
        // ignore network/db errors; localStorage already updated
      });
      return next;
    });
  }, []);

  // ─── Data Fetching ──────────────────────────────────────────────────────────
  const {
    data: symbolsData,
    loading: symbolsLoading,
    refetch: refetchSymbols,
  } = useFetch('/api/futures?type=symbols');

  const {
    data: marketOverviewData,
    loading: marketOverviewLoading,
    refetch: refetchMarketOverview,
  } = useFetch('/api/futures?type=marketoverview', { refreshInterval: 60 * 1000 });

  // Reuse the single shared WebSocket stream mounted in DashboardLayout
  // (1s live mark prices + instant ACCOUNT_UPDATE, zero extra REST polling weight).
  const {
    account: accountData,
    positions: streamPositions,
    openOrders: streamOpenOrders,
    loaded: streamLoaded,
    refetch: refetchPositions,
  } = useBackendFuturesStream();

  const positionsData = useMemo(
    () => ({ account: accountData, positions: streamPositions, openOrders: streamOpenOrders }),
    [accountData, streamPositions, streamOpenOrders],
  );
  const accountLoading = !streamLoaded;
  const refetchAccount = refetchPositions;
  const openOrdersData = streamOpenOrders;
  const refetchOpenOrders = refetchPositions;

  const {
    data: priceData,
    loading: priceLoading,
    refetch: refetchPrice,
  } = useFetch(`/api/prices?symbols=${symbol || 'BTCUSDT'}`, { refreshInterval: PRICE_REFRESH_MS });

  // Load settings goalTarget
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const res = await fetch('/api/settings');
        const data = await res.json();
        if (data && data.goalTarget !== undefined) {
          setGoalTarget(Number(data.goalTarget) || 25000);
        }
      } catch (err) {
        console.error('Failed to load settings:', err);
      }
    };
    loadSettings();
  }, []);

  // Load compound milestones
  const fetchCompoundData = useCallback(async (isBackground = false) => {
    try {
      if (!isBackground) setCompoundLoading(true);
      const response = await fetch('/api/compound');
      const data = await response.json();
      const rawStarting = Number(data?.startingBalance);
      setCompoundData({
        startingBalance: Number.isFinite(rawStarting) && rawStarting > 0 ? rawStarting : null,
        completedTrades: Array.isArray(data?.completedTrades) ? data.completedTrades : [],
      });
    } catch (err) {
      console.error('Failed to load compound data:', err);
    } finally {
      if (!isBackground) setCompoundLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCompoundData();
    const interval = setInterval(() => fetchCompoundData(true), REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [fetchCompoundData]);

  // ─── Derived Market Lists ───────────────────────────────────────────────────
  const symbols = useMemo(() => symbolsData || [], [symbolsData]);
  const marketCaps = useMemo(() => marketOverviewData?.marketCaps || {}, [marketOverviewData]);
  const stockMarketCaps = useMemo(() => marketOverviewData?.stockMarketCaps || {}, [marketOverviewData]);
  const tickers24h = useMemo(() => marketOverviewData?.tickers || {}, [marketOverviewData]);
  const openPositionCount = positionsData?.positions?.length || 0;

  useEffect(() => {
    if (symbols.length === 0) return;
    if (!symbols.some((item) => item.symbol === symbol)) {
      const fallback = symbols.find((item) => item.symbol === 'BTCUSDT')?.symbol || symbols[0].symbol;
      setSymbol(fallback);
    }
  }, [symbols, symbol]);

  const selectedSymbol = useMemo(
    () => symbols.find((item) => item.symbol === symbol),
    [symbols, symbol],
  );

  const assetClassSymbols = useMemo(() => {
    if (assetClass === 'stocks') {
      return symbols
        .filter((s) => s.category === 'tradfi')
        .map((item) => {
          const capInfo = stockMarketCaps[item.baseAsset] || null;
          const ticker = tickers24h[item.symbol] || null;
          return {
            ...item,
            marketCap: capInfo?.marketCap ?? 0,
            quoteVolume: ticker?.quoteVolume ?? 0,
          };
        })
        .sort((a, b) => {
          if (b.marketCap !== a.marketCap) return b.marketCap - a.marketCap;
          if (b.quoteVolume !== a.quoteVolume) return b.quoteVolume - a.quoteVolume;
          return a.symbol.localeCompare(b.symbol);
        });
    }
    if (assetClass === 'commodities') {
      return symbols
        .filter((s) => s.category === 'commodity')
        .sort((a, b) => a.symbol.localeCompare(b.symbol));
    }

    // Crypto: all futures coins ordered from largest market cap to smallest.
    // Deduplicate by normalized baseAsset (preferring USDT pairs) so BTCUSDT & BTCUSDC don't double-count.
    const cryptoOnly = symbols.filter((s) => !s.category || s.category === 'crypto');
    const byBase = new Map();
    for (const s of cryptoOnly) {
      const normBase = normalizeCryptoBase(s.baseAsset);
      const existing = byBase.get(normBase);
      if (!existing || (s.quoteAsset === 'USDT' && existing.quoteAsset !== 'USDT')) {
        byBase.set(normBase, s);
      }
    }

    return Array.from(byBase.values())
      .map((item) => {
        const normBase = normalizeCryptoBase(item.baseAsset);
        const capInfo = marketCaps[normBase] || marketCaps[item.baseAsset] || null;
        const ticker = tickers24h[item.symbol] || null;
        return {
          ...item,
          marketCap: capInfo?.marketCap ?? 0,
          quoteVolume: ticker?.quoteVolume ?? 0,
        };
      })
      .sort((a, b) => {
        if (b.marketCap !== a.marketCap) return b.marketCap - a.marketCap;
        if (b.quoteVolume !== a.quoteVolume) return b.quoteVolume - a.quoteVolume;
        return a.symbol.localeCompare(b.symbol);
      });
  }, [assetClass, symbols, marketCaps, stockMarketCaps, tickers24h]);

  const allSearchableSymbols = useMemo(() => {
    const stocks = symbols
      .filter((s) => s.category === 'tradfi')
      .map((item) => {
        const capInfo = stockMarketCaps[item.baseAsset] || null;
        const ticker = tickers24h[item.symbol] || null;
        return {
          ...item,
          sectionLabel: 'Stock',
          marketCap: capInfo?.marketCap ?? 0,
          quoteVolume: ticker?.quoteVolume ?? 0,
        };
      })
      .sort((a, b) => {
        if (b.marketCap !== a.marketCap) return b.marketCap - a.marketCap;
        if (b.quoteVolume !== a.quoteVolume) return b.quoteVolume - a.quoteVolume;
        return a.symbol.localeCompare(b.symbol);
      });

    const commodities = symbols
      .filter((s) => s.category === 'commodity')
      .map((item) => ({
        ...item,
        sectionLabel: 'Commodity',
        marketCap: 0,
        quoteVolume: tickers24h[item.symbol]?.quoteVolume ?? 0,
      }))
      .sort((a, b) => a.symbol.localeCompare(b.symbol));

    const cryptoOnly = symbols.filter((s) => !s.category || s.category === 'crypto');
    const byBase = new Map();
    for (const s of cryptoOnly) {
      const normBase = normalizeCryptoBase(s.baseAsset);
      const existing = byBase.get(normBase);
      if (!existing || (s.quoteAsset === 'USDT' && existing.quoteAsset !== 'USDT')) {
        byBase.set(normBase, s);
      }
    }

    const crypto = Array.from(byBase.values())
      .map((item) => {
        const normBase = normalizeCryptoBase(item.baseAsset);
        const capInfo = marketCaps[normBase] || marketCaps[item.baseAsset] || null;
        const ticker = tickers24h[item.symbol] || null;
        return {
          ...item,
          sectionLabel: 'Crypto',
          marketCap: capInfo?.marketCap ?? 0,
          quoteVolume: ticker?.quoteVolume ?? 0,
        };
      })
      .sort((a, b) => {
        if (b.marketCap !== a.marketCap) return b.marketCap - a.marketCap;
        if (b.quoteVolume !== a.quoteVolume) return b.quoteVolume - a.quoteVolume;
        return a.symbol.localeCompare(b.symbol);
      });

    return [...crypto, ...stocks, ...commodities];
  }, [symbols, marketCaps, stockMarketCaps, tickers24h]);

  const isGlobalSearch = search.trim().length > 0 && coinsTab === 'all';

  const filteredSymbols = useMemo(() => {
    const keyword = search.trim().toUpperCase();
    if (!keyword) return assetClassSymbols;
    const matches = allSearchableSymbols.filter((item) => (
      item.symbol.includes(keyword) ||
      item.baseAsset.includes(keyword) ||
      (TRADIFI_NAMES[item.baseAsset] || '').toUpperCase().includes(keyword) ||
      (TRADIFI_COMMODITY_NAMES[item.baseAsset] || '').toUpperCase().includes(keyword) ||
      item.quoteAsset.includes(keyword) ||
      (item.sectionLabel || '').toUpperCase().includes(keyword)
    ));
    // Prefer exact/prefix baseAsset matches at the top of search results.
    return matches.sort((a, b) => {
      const aExact = a.baseAsset === keyword ? 2 : (a.baseAsset.startsWith(keyword) || a.symbol.startsWith(keyword) ? 1 : 0);
      const bExact = b.baseAsset === keyword ? 2 : (b.baseAsset.startsWith(keyword) || b.symbol.startsWith(keyword) ? 1 : 0);
      if (bExact !== aExact) return bExact - aExact;
      if (b.marketCap !== a.marketCap) return b.marketCap - a.marketCap;
      if (b.quoteVolume !== a.quoteVolume) return b.quoteVolume - a.quoteVolume;
      return a.symbol.localeCompare(b.symbol);
    });
  }, [search, assetClassSymbols, allSearchableSymbols]);

  const coinsListRows = useMemo(() => {
    return filteredSymbols.map((item) => {
      const ticker = tickers24h[item.symbol] || null;
      const capRank = !isGlobalSearch && (assetClass === 'crypto' || assetClass === 'stocks')
        ? assetClassSymbols.findIndex((s) => s.symbol === item.symbol) + 1
        : null;
      const sectionLabel = item.sectionLabel || (
        item.category === 'tradfi'
          ? 'Stock'
          : item.category === 'commodity'
            ? 'Commodity'
            : 'Crypto'
      );
      return {
        symbol: item.symbol,
        baseAsset: item.baseAsset,
        quoteAsset: item.quoteAsset,
        category: item.category,
        sectionLabel,
        displayName: TRADIFI_COMMODITY_NAMES[item.baseAsset] || TRADIFI_NAMES[item.baseAsset] || null,
        capRank: capRank && capRank > 0 ? capRank : null,
        lastPrice: ticker?.lastPrice ?? null,
        change24hPercent: ticker?.change24hPercent ?? null,
      };
    });
  }, [assetClass, assetClassSymbols, filteredSymbols, isGlobalSearch, tickers24h]);

  const activeCoinRows = useMemo(() => {
    if (coinsTab === 'favorites') {
      const keyword = search.trim().toUpperCase();
      return symbols
        .filter((s) => favorites.includes(s.symbol))
        .filter((s) => (
          !keyword ||
          s.symbol.includes(keyword) ||
          s.baseAsset.includes(keyword) ||
          (TRADIFI_NAMES[s.baseAsset] || '').toUpperCase().includes(keyword) ||
          (TRADIFI_COMMODITY_NAMES[s.baseAsset] || '').toUpperCase().includes(keyword)
        ))
        .map((s) => {
          const ticker = tickers24h[s.symbol] || null;
          return {
            symbol: s.symbol,
            baseAsset: s.baseAsset,
            quoteAsset: s.quoteAsset,
            category: s.category,
            displayName: TRADIFI_COMMODITY_NAMES[s.baseAsset] || TRADIFI_NAMES[s.baseAsset] || null,
            capRank: null,
            lastPrice: ticker?.lastPrice ?? null,
            change24hPercent: ticker?.change24hPercent ?? null,
          };
        });
    }

    return coinsListRows;
  }, [coinsTab, coinsListRows, search, favorites, symbols, tickers24h]);

  const coinsListLoading = coinsTab === 'favorites'
    ? symbolsLoading
    : (symbolsLoading || marketOverviewLoading);

  // ─── Selected Ticker & Price ────────────────────────────────────────────────
  const tickerInfo = priceData?.[symbol] || null;
  const currentPrice = Number(tickerInfo?.price || 0);
  const priceChange24h = Number(tickerInfo?.change24h ?? tickerInfo?.priceChangePercent);
  const high24h = Number(tickerInfo?.high24h ?? tickerInfo?.highPrice);
  const low24h = Number(tickerInfo?.low24h ?? tickerInfo?.lowPrice);
  const quoteVol24h = Number(tickerInfo?.volume24h ?? tickerInfo?.quoteVolume);
  const pricePrecision = getSafePricePrecision(selectedSymbol);

  useEffect(() => {
    if (!isLimitPriceEdited && currentPrice > 0) {
      setLimitPrice(String(currentPrice));
    }
  }, [currentPrice, symbol, isLimitPriceEdited]);

  useEffect(() => {
    setIsLimitPriceEdited(false);
    setSubmitError('');
    setSubmitResult(null);
  }, [symbol]);

  // ─── Order Sizing & Risk Calculations ───────────────────────────────────────
  const availableBalance = Number(accountData?.availableBalance || 0);
  const totalWalletBalance = Number(accountData?.totalWalletBalance || 0);
  const totalUnrealizedProfit = Number(accountData?.totalUnrealizedProfit || 0);
  const totalMarginBalance = Number(accountData?.totalMarginBalance || 0);

  const notionalValue = useMemo(() => {
    const amount = Number(usdtAmount);
    const lev = Number(leverage);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(lev) || lev <= 0) return 0;
    return amount * lev;
  }, [usdtAmount, leverage]);

  const sizingReferencePrice = useMemo(() => {
    if (orderType === 'LIMIT') {
      const lp = Number(limitPrice);
      if (Number.isFinite(lp) && lp > 0) return lp;
    }
    return currentPrice;
  }, [orderType, limitPrice, currentPrice]);

  const estimatedQuantity = useMemo(() => {
    if (!Number.isFinite(sizingReferencePrice) || sizingReferencePrice <= 0 || notionalValue <= 0) {
      return 0;
    }
    return normalizeOrderQuantity(notionalValue / sizingReferencePrice, selectedSymbol);
  }, [sizingReferencePrice, notionalValue, selectedSymbol]);

  const completedMilestonesCount = useMemo(
    () => (Array.isArray(compoundData?.completedTrades) ? compoundData.completedTrades.length : 0),
    [compoundData],
  );

  const compoundStartingBalance = useMemo(() => {
    const stored = Number(compoundData?.startingBalance);
    if (Number.isFinite(stored) && stored > 0) return stored;
    return Number.isFinite(totalWalletBalance) && totalWalletBalance > 0 ? totalWalletBalance : 0;
  }, [compoundData?.startingBalance, totalWalletBalance]);

  const compoundMilestone = useMemo(
    () => buildCompoundMilestoneSummary({
      startingBalance: compoundStartingBalance,
      completedTradesCount: completedMilestonesCount,
      targetAmount: goalTarget,
      profitPercent: 2,
    }),
    [compoundStartingBalance, completedMilestonesCount, goalTarget],
  );

  const compoundMilestoneTargetUsdt = useMemo(() => {
    const val = Number(compoundMilestone?.milestoneProfit);
    return Number.isFinite(val) && val > 0 ? val : null;
  }, [compoundMilestone]);

  const setAmountByPercent = (percent) => {
    if (!Number.isFinite(availableBalance) || availableBalance <= 0) return;
    setUsdtAmount(((availableBalance * percent) / 100).toFixed(2));
  };

  const applyCompoundMilestoneTarget = () => {
    if (!compoundMilestoneTargetUsdt) return;
    setRiskMode('usdt');
    setTakeProfitUsdt(compoundMilestoneTargetUsdt.toFixed(2));
  };

  const setRiskUsdtByPercent = (type, percent) => {
    if (!Number.isFinite(notionalValue) || notionalValue <= 0) return;
    const val = (notionalValue * (Number(percent) / 100)).toFixed(2);
    if (type === 'sl') {
      setStopLossUsdt(val);
    } else {
      setTakeProfitUsdt(val);
    }
  };

  const usdtSliderPct = useMemo(() => {
    if (!availableBalance || availableBalance <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((Number(usdtAmount) / availableBalance) * 100)));
  }, [usdtAmount, availableBalance]);

  const liquidationTier = useMemo(() => getMaintenanceTier(notionalValue), [notionalValue]);

  const liquidationPrice = useMemo(() => {
    const ep = sizingReferencePrice;
    const lev = Number(leverage);
    const usdt = Number(usdtAmount);
    const balance = availableBalance;
    const { mmr } = liquidationTier;
    if (!ep || ep <= 0 || !lev || lev <= 0 || !usdt || usdt <= 0 || !balance || balance <= 0) {
      return null;
    }
    const balanceFactor = balance / (usdt * lev);
    if (side === 'BUY') {
      const liq = ep * (1 + mmr - balanceFactor);
      return liq > 0 && liq < ep ? liq : null;
    }
    const liq = ep * (1 - mmr + balanceFactor);
    return liq > ep ? liq : null;
  }, [sizingReferencePrice, leverage, usdtAmount, availableBalance, side, liquidationTier]);

  const stopLossTriggerPreview = useMemo(() => {
    if (riskMode === 'price') {
      const p = Number(stopLossPriceInput);
      return Number.isFinite(p) && p > 0 ? p : null;
    }
    if (stopLossUsdt.trim() === '') return null;
    return computeTriggerPriceFromUsdt({
      riskUsdt: stopLossUsdt,
      side,
      quantity: estimatedQuantity,
      markPrice: sizingReferencePrice,
      type: 'sl',
    });
  }, [riskMode, stopLossPriceInput, stopLossUsdt, side, estimatedQuantity, sizingReferencePrice]);

  const takeProfitTriggerPreview = useMemo(() => {
    if (riskMode === 'price') {
      const p = Number(takeProfitPriceInput);
      return Number.isFinite(p) && p > 0 ? p : null;
    }
    if (takeProfitUsdt.trim() === '') return null;
    return computeTriggerPriceFromUsdt({
      riskUsdt: takeProfitUsdt,
      side,
      quantity: estimatedQuantity,
      markPrice: sizingReferencePrice,
      type: 'tp',
    });
  }, [riskMode, takeProfitPriceInput, takeProfitUsdt, side, estimatedQuantity, sizingReferencePrice]);

  const riskRewardRatio = useMemo(() => {
    if (riskMode === 'usdt') {
      const tp = Number(takeProfitUsdt);
      const sl = Number(stopLossUsdt);
      if (tp > 0 && sl > 0) return (tp / sl).toFixed(2);
      return null;
    }
    if (takeProfitTriggerPreview && stopLossTriggerPreview && sizingReferencePrice > 0) {
      const reward = Math.abs(takeProfitTriggerPreview - sizingReferencePrice);
      const risk = Math.abs(sizingReferencePrice - stopLossTriggerPreview);
      if (risk > 0) return (reward / risk).toFixed(2);
    }
    return null;
  }, [riskMode, takeProfitUsdt, stopLossUsdt, takeProfitTriggerPreview, stopLossTriggerPreview, sizingReferencePrice]);

  // ─── Submit Order ───────────────────────────────────────────────────────────
  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError('');
    setSubmitResult(null);

    if (openPositionCount >= maxOpenOrders) {
      setSubmitError(`Max open orders reached (${openPositionCount} / ${maxOpenOrders}). Close a position first.`);
      return;
    }
    if (!symbol) {
      setSubmitError('Please select a futures symbol.');
      return;
    }

    const parsedLeverage = parseInt(leverage, 10);
    if (!Number.isFinite(parsedLeverage) || parsedLeverage < 1 || parsedLeverage > 125) {
      setSubmitError('Leverage must be between 1x and 125x.');
      return;
    }

    const parsedUsdtAmount = Number(usdtAmount);
    if (!Number.isFinite(parsedUsdtAmount) || parsedUsdtAmount <= 0) {
      setSubmitError('Margin amount must be a positive number.');
      return;
    }

    const isPriceMode = riskMode === 'price';
    const parsedStopLossUsdt = isPriceMode || stopLossUsdt.trim() === '' ? null : Number(stopLossUsdt);
    const parsedTakeProfitUsdt = isPriceMode || takeProfitUsdt.trim() === '' ? null : Number(takeProfitUsdt);
    const parsedStopLossPriceInput = !isPriceMode || stopLossPriceInput.trim() === '' ? null : Number(stopLossPriceInput);
    const parsedTakeProfitPriceInput = !isPriceMode || takeProfitPriceInput.trim() === '' ? null : Number(takeProfitPriceInput);

    if (parsedStopLossUsdt !== null && (!Number.isFinite(parsedStopLossUsdt) || parsedStopLossUsdt <= 0)) {
      setSubmitError('Stop loss USDT must be positive or empty.');
      return;
    }
    if (parsedTakeProfitUsdt !== null && (!Number.isFinite(parsedTakeProfitUsdt) || parsedTakeProfitUsdt <= 0)) {
      setSubmitError('Take profit USDT must be positive or empty.');
      return;
    }
    if (parsedStopLossPriceInput !== null && (!Number.isFinite(parsedStopLossPriceInput) || parsedStopLossPriceInput <= 0)) {
      setSubmitError('Stop loss price must be positive or empty.');
      return;
    }
    if (parsedTakeProfitPriceInput !== null && (!Number.isFinite(parsedTakeProfitPriceInput) || parsedTakeProfitPriceInput <= 0)) {
      setSubmitError('Take profit price must be positive or empty.');
      return;
    }

    if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
      setSubmitError('Live price unavailable for selected symbol. Please retry.');
      return;
    }

    const isLimit = orderType === 'LIMIT';
    const parsedLimitPrice = Number(limitPrice);
    if (isLimit && (!Number.isFinite(parsedLimitPrice) || parsedLimitPrice <= 0)) {
      setSubmitError('Enter a valid limit price.');
      return;
    }

    const sizingPrice = isLimit ? parsedLimitPrice : currentPrice;
    const rawQuantity = (parsedUsdtAmount * parsedLeverage) / sizingPrice;
    const normalizedQuantity = normalizeOrderQuantity(rawQuantity, selectedSymbol);

    if (!Number.isFinite(normalizedQuantity) || normalizedQuantity <= 0) {
      setSubmitError('Calculated quantity is too small. Increase margin or leverage.');
      return;
    }

    const minQty = Number(selectedSymbol?.minQty);
    if (Number.isFinite(minQty) && minQty > 0 && normalizedQuantity < minQty) {
      setSubmitError(`Quantity ${normalizedQuantity} is below minimum ${minQty} for ${symbol}.`);
      return;
    }

    const computedStopLossPrice = isPriceMode
      ? parsedStopLossPriceInput
      : (parsedStopLossUsdt === null
          ? null
          : computeTriggerPriceFromUsdt({
              riskUsdt: parsedStopLossUsdt,
              side,
              quantity: normalizedQuantity,
              markPrice: sizingPrice,
              type: 'sl',
            }));

    const computedTakeProfitPrice = isPriceMode
      ? parsedTakeProfitPriceInput
      : (parsedTakeProfitUsdt === null
          ? null
          : computeTriggerPriceFromUsdt({
              riskUsdt: parsedTakeProfitUsdt,
              side,
              quantity: normalizedQuantity,
              markPrice: sizingPrice,
              type: 'tp',
            }));

    if (parsedStopLossUsdt !== null && (!Number.isFinite(computedStopLossPrice) || computedStopLossPrice <= 0)) {
      setSubmitError('Stop loss USDT is too large for this position size.');
      return;
    }
    if (parsedTakeProfitUsdt !== null && (!Number.isFinite(computedTakeProfitPrice) || computedTakeProfitPrice <= 0)) {
      setSubmitError('Take profit USDT is too large for this position size.');
      return;
    }

    if (isPriceMode && computedStopLossPrice !== null) {
      const slWrong = side === 'BUY' ? computedStopLossPrice >= sizingPrice : computedStopLossPrice <= sizingPrice;
      if (slWrong) {
        setSubmitError(`Stop loss price must be ${side === 'BUY' ? 'below' : 'above'} entry (${sizingPrice}).`);
        return;
      }
    }
    if (isPriceMode && computedTakeProfitPrice !== null) {
      const tpWrong = side === 'BUY' ? computedTakeProfitPrice <= sizingPrice : computedTakeProfitPrice >= sizingPrice;
      if (tpWrong) {
        setSubmitError(`Take profit price must be ${side === 'BUY' ? 'above' : 'below'} entry (${sizingPrice}).`);
        return;
      }
    }

    const normalizedStopLossPrice = computedStopLossPrice === null
      ? null
      : Number(computedStopLossPrice.toFixed(pricePrecision));
    const normalizedTakeProfitPrice = computedTakeProfitPrice === null
      ? null
      : Number(computedTakeProfitPrice.toFixed(pricePrecision));

    try {
      setSubmitting(true);
      const response = await fetch('/api/futures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'openPosition',
          symbol,
          side,
          quantity: normalizedQuantity,
          leverage: parsedLeverage,
          orderType,
          limitPrice: isLimit ? parsedLimitPrice : undefined,
          stopLossPrice: normalizedStopLossPrice,
          takeProfitPrice: normalizedTakeProfitPrice,
          pricePrecision: selectedSymbol?.pricePrecision,
        }),
      });

      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Failed to place futures order');
      }

      setSubmitResult(result.data);
      refetchAccount();
      refetchPositions();

      if (orderAlertTimer.current) clearTimeout(orderAlertTimer.current);
      notify({
        level: 'info',
        beep: orderAlertBeep,
        title: 'New Order Placed',
        message: `${side} ${symbol} × ${normalizedQuantity} @ ${sizingPrice.toFixed(4)} — alarm active for ${orderAlertMinutes} min`,
        duration: orderAlertMinutes * 60 * 1000,
        sticky: false,
      });
    } catch (error) {
      setSubmitError(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshAll = () => {
    refetchSymbols();
    refetchMarketOverview();
    refetchAccount();
    refetchPositions();
    refetchOpenOrders();
    refetchPrice();
    fetchCompoundData(true);
  };

  const handleRefreshRunning = () => {
    refetchPositions();
    refetchOpenOrders();
    refetchAccount();
  };

  const handleSelectSymbolFromRunning = useCallback((sym) => {
    if (!sym) return;
    setSymbol(sym);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const openOrdersList = Array.isArray(openOrdersData) ? openOrdersData : [];
  const runningPositions = positionsData?.positions || [];

  const isPositive24h = Number.isFinite(priceChange24h) && priceChange24h >= 0;

  return (
    <div className="min-h-screen bg-[#0B0E11] text-[#EAECEF] px-2 sm:px-4 py-3">
      <div className="max-w-[2200px] w-full mx-auto px-2 sm:px-3 lg:px-4 2xl:px-6 flex flex-col gap-2 2xl:gap-3">
        {/* ── TOP BINANCE TICKER HEADER BAR ──────────────────────────────────── */}
        <header className="bg-[#161A1E] border border-[#2B3139] rounded-lg px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          {/* Left: Selected Pair + Live Price */}
          <div className="flex flex-wrap items-center gap-4 sm:gap-6">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#F0B90B]/15 border border-[#F0B90B]/40 flex items-center justify-center text-xs font-bold text-[#F0B90B]">
                {(selectedSymbol?.baseAsset || symbol.replace('USDT', '')).slice(0, 3)}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => toggleFavorite(symbol, e)}
                    className={`text-base leading-none cursor-pointer transition-colors ${
                      favorites.includes(symbol) ? 'text-[#F0B90B]' : 'text-[#5E6673] hover:text-[#EAECEF]'
                    }`}
                    title={favorites.includes(symbol) ? 'Remove from favorites' : 'Add to favorites'}
                  >
                    {favorites.includes(symbol) ? '★' : '☆'}
                  </button>
                  <h1 className="text-base sm:text-lg font-bold tracking-tight text-white">
                    {symbol}
                  </h1>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#2B3139] text-[#F0B90B]">
                    PERP
                  </span>
                  {selectedSymbol?.category && selectedSymbol.category !== 'crypto' && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 uppercase">
                      {selectedSymbol.category}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#848E9C]">
                  {TRADIFI_COMMODITY_NAMES[selectedSymbol?.baseAsset] || TRADIFI_NAMES[selectedSymbol?.baseAsset] || `${selectedSymbol?.baseAsset || ''} / ${selectedSymbol?.quoteAsset || 'USDT'} Perpetual`}
                </p>
              </div>
            </div>

            <div className="h-8 w-px bg-[#2B3139] hidden sm:block" />

            {/* Live Mark Price */}
            <div className="flex flex-col">
              <span className={`text-lg sm:text-xl font-bold tabular-nums leading-tight ${
                priceLoading && !currentPrice
                  ? 'text-[#848E9C]'
                  : isPositive24h
                    ? 'text-[#0ECB81]'
                    : 'text-[#F6465D]'
              }`}>
                {currentPrice > 0 ? formatSmartPrice(currentPrice, pricePrecision) : '--'}
              </span>
              <span className={`text-[11px] font-medium tabular-nums ${
                !Number.isFinite(priceChange24h)
                  ? 'text-[#848E9C]'
                  : isPositive24h
                    ? 'text-[#0ECB81]'
                    : 'text-[#F6465D]'
              }`}>
                {Number.isFinite(priceChange24h)
                  ? `${isPositive24h ? '+' : ''}${priceChange24h.toFixed(2)}% (24h)`
                  : '24h --'}
              </span>
            </div>

            {/* Market Metrics */}
            <div className="hidden md:flex items-center gap-5 text-xs">
              <div>
                <div className="text-[10px] text-[#848E9C]">24h High</div>
                <div className="font-medium tabular-nums text-[#EAECEF]">
                  {Number.isFinite(high24h) && high24h > 0 ? formatSmartPrice(high24h, pricePrecision) : '--'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#848E9C]">24h Low</div>
                <div className="font-medium tabular-nums text-[#EAECEF]">
                  {Number.isFinite(low24h) && low24h > 0 ? formatSmartPrice(low24h, pricePrecision) : '--'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#848E9C]">24h Vol (USDT)</div>
                <div className="font-medium tabular-nums text-[#EAECEF]">
                  {formatCompactVolume(quoteVol24h)}
                </div>
              </div>
            </div>
          </div>

          {/* Right: Wallet & Refresh */}
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-4 text-xs bg-[#0B0E11] border border-[#2B3139] rounded-md px-3 py-1.5">
              <div>
                <span className="text-[#848E9C] mr-1.5">Avail:</span>
                <span className="font-semibold text-white tabular-nums">
                  {accountLoading && !availableBalance ? '...' : formatCurrency(availableBalance, 2)}
                </span>
              </div>
              <div className="h-3.5 w-px bg-[#2B3139]" />
              <div>
                <span className="text-[#848E9C] mr-1.5">Positions:</span>
                <span className={`font-semibold tabular-nums ${
                  openPositionCount >= maxOpenOrders ? 'text-[#F6465D]' : 'text-[#F0B90B]'
                }`}>
                  {openPositionCount}/{maxOpenOrders}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleRefreshAll}
              className="px-3 py-1.5 rounded-md bg-[#2B3139] hover:bg-[#363D47] text-xs font-medium text-[#EAECEF] transition-colors cursor-pointer"
            >
              Refresh
            </button>
          </div>
        </header>

        {/* ── FAVORITES QUICK-BAR ────────────────────────────────────────────── */}
        <div className="bg-[#161A1E] border border-[#2B3139] rounded-lg px-3 py-1.5 flex items-center gap-2 overflow-x-auto">
          <span className="text-[11px] font-semibold text-[#F0B90B] shrink-0 flex items-center gap-1">
            <span>★</span> Favorites:
          </span>
          {favorites.length === 0 ? (
            <span className="text-[11px] text-[#848E9C]">
              Click ☆ next to any coin to pin quick-access favorites here.
            </span>
          ) : (
            <div className="flex items-center gap-1.5">
              {favorites.map((favSym) => {
                const isActive = favSym === symbol;
                const favTicker = tickers24h[favSym];
                const chg24 = favTicker?.change24hPercent;
                return (
                  <div
                    key={favSym}
                    onClick={() => setSymbol(favSym)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setSymbol(favSym);
                    }}
                    className={`group flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors shrink-0 border ${
                      isActive
                        ? 'bg-[#F0B90B]/15 text-[#F0B90B] border-[#F0B90B]/40'
                        : 'bg-[#0B0E11] text-[#EAECEF] border-[#2B3139] hover:border-[#5E6673]'
                    }`}
                  >
                    <span>{favSym.replace('USDT', '')}</span>
                    {Number.isFinite(chg24) && (
                      <span className={`text-[10px] tabular-nums ${
                        chg24 >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                      }`}>
                        {chg24 >= 0 ? '+' : ''}{chg24}%
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => toggleFavorite(favSym, e)}
                      className="text-[#5E6673] hover:text-[#F6465D] text-[10px] ml-0.5 cursor-pointer"
                      title="Remove favorite"
                      aria-label={`Remove ${favSym} from favorites`}
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ── MAIN 3-COLUMN TERMINAL GRID ─────────────────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 2xl:gap-3">
          {/* ── LEFT PANEL: MARKETS LIST (CRYPTO / US STOCKS / COMMODITIES) ── */}
          <aside className="lg:col-span-3 xl:col-span-3 2xl:col-span-2 bg-[#161A1E] border border-[#2B3139] rounded-lg flex flex-col h-[340px] sm:h-[420px] lg:h-[680px] xl:h-[740px] 2xl:h-[820px] overflow-hidden">
            {/* Asset Class Tabs */}
            <div className="px-2.5 pt-2.5 pb-2 border-b border-[#2B3139] flex items-center justify-between gap-1">
              <div className="flex items-center gap-1 bg-[#0B0E11] p-1 rounded-md w-full">
                {[
                  { id: 'crypto', label: 'Crypto' },
                  { id: 'stocks', label: 'US Stocks' },
                  { id: 'commodities', label: 'Commodities' },
                ].map((cls) => (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => setAssetClass(cls.id)}
                    className={`flex-1 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                      assetClass === cls.id
                        ? 'bg-[#2B3139] text-[#F0B90B]'
                        : 'text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    {cls.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Search Input */}
            <div className="px-2.5 py-2 border-b border-[#2B3139]">
              <div className="relative">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search coin, ticker or name..."
                  className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-md pl-3 pr-8 py-1.5 text-xs text-white placeholder-[#5E6673] outline-none transition-colors"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#848E9C] hover:text-white text-xs cursor-pointer"
                    aria-label="Clear search"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* List Filter Tabs (All vs Favorites) */}
              <div className="mt-2 flex items-center gap-1 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setCoinsTab('all')}
                  className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    coinsTab === 'all'
                      ? 'bg-[#F0B90B]/15 text-[#F0B90B] border border-[#F0B90B]/30'
                      : 'text-[#848E9C] hover:text-white bg-[#0B0E11]'
                  }`}
                >
                  {isGlobalSearch ? `Results (${activeCoinRows.length})` : `All (${assetClassSymbols.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setCoinsTab('favorites')}
                  className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    coinsTab === 'favorites'
                      ? 'bg-[#F0B90B]/15 text-[#F0B90B] border border-[#F0B90B]/30'
                      : 'text-[#848E9C] hover:text-white bg-[#0B0E11]'
                  }`}
                >
                  ★ ({favorites.length})
                </button>
              </div>
            </div>

            {/* Table Header */}
            <div className="grid grid-cols-12 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#848E9C] border-b border-[#2B3139] bg-[#161A1E]">
              <div className="col-span-5">Pair</div>
              <div className="col-span-3 text-right">Price</div>
              <div className="col-span-4 text-right">24h %</div>
            </div>

            {/* Scrollable Coin Rows */}
            <div className="flex-1 overflow-y-auto divide-y divide-[#2B3139]/40">
              {coinsListLoading ? (
                <div className="p-6 text-center text-xs text-[#848E9C]">
                  Loading Binance futures markets...
                </div>
              ) : activeCoinRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#848E9C]">
                  No matching futures pairs found.
                </div>
              ) : (
                activeCoinRows.map((row) => {
                  const isSelected = row.symbol === symbol;
                  const isFav = favorites.includes(row.symbol);
                  const has24h = Number.isFinite(row.change24hPercent);

                  return (
                    <div
                      key={row.symbol}
                      onClick={() => setSymbol(row.symbol)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setSymbol(row.symbol);
                      }}
                      className={`grid grid-cols-12 items-center px-3 py-2 text-xs cursor-pointer transition-colors border-l-2 ${
                        isSelected
                          ? 'bg-[#2B3139]/75 border-l-[#F0B90B]'
                          : 'border-l-transparent hover:bg-[#1E2329]'
                      }`}
                    >
                      {/* Pair + Star + Cap Rank / Name */}
                      <div className="col-span-5 flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={(e) => toggleFavorite(row.symbol, e)}
                          className={`text-xs shrink-0 cursor-pointer ${
                            isFav ? 'text-[#F0B90B]' : 'text-[#5E6673] hover:text-[#EAECEF]'
                          }`}
                          title={isFav ? 'Remove favorite' : 'Add favorite'}
                        >
                          {isFav ? '★' : '☆'}
                        </button>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className={`font-semibold truncate ${isSelected ? 'text-[#F0B90B]' : 'text-white'}`}>
                              {row.baseAsset}
                            </span>
                            <span className="text-[10px] text-[#848E9C]">/{row.quoteAsset}</span>
                          </div>
                          <div className="flex items-center gap-1 text-[10px] text-[#848E9C] truncate">
                            {isGlobalSearch && row.sectionLabel && (
                              <span className="px-1 py-0.2 rounded bg-[#2B3139] text-[#F0B90B]/90 font-medium text-[9px] shrink-0">
                                {row.sectionLabel}
                              </span>
                            )}
                            {row.capRank && row.displayName ? (
                              <span className="truncate">
                                <span className="text-[#F0B90B]/90 font-medium">#{row.capRank}</span> · {row.displayName}
                              </span>
                            ) : row.capRank ? (
                              <span className="text-[#F0B90B]/90 font-medium">#{row.capRank}</span>
                            ) : row.displayName ? (
                              <span className="truncate">{row.displayName}</span>
                            ) : (
                              <span>Perp</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Last Price */}
                      <div className="col-span-3 text-right tabular-nums font-medium text-[#EAECEF]">
                        {row.lastPrice ? formatSmartPrice(row.lastPrice) : '--'}
                      </div>

                      {/* 24h Change */}
                      <div className="col-span-4 text-right tabular-nums">
                        <span className={`font-semibold ${
                          !has24h
                            ? 'text-[#5E6673]'
                            : row.change24hPercent >= 0
                              ? 'text-[#0ECB81]'
                              : 'text-[#F6465D]'
                        }`}>
                          {has24h ? `${row.change24hPercent >= 0 ? '+' : ''}${row.change24hPercent}%` : '--'}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* ── CENTER PANEL: TRADINGVIEW CHART + ACCOUNT / MILESTONE STRIP ───── */}
          <section className="lg:col-span-6 xl:col-span-6 2xl:col-span-7 flex flex-col gap-2">
            {/* Chart Container */}
            <div className="bg-[#161A1E] border border-[#2B3139] rounded-lg flex flex-col overflow-hidden">
              {/* Timeframe Toolbar */}
              <div className="px-3 py-2 border-b border-[#2B3139] flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 overflow-x-auto">
                  <span className="text-[11px] text-[#848E9C] mr-1.5 font-medium">Time</span>
                  {CHART_TIMEFRAMES.map((tf) => (
                    <button
                      key={tf.value}
                      type="button"
                      onClick={() => setChartInterval(tf.value)}
                      className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                        chartInterval === tf.value
                          ? 'bg-[#2B3139] text-[#F0B90B]'
                          : 'text-[#848E9C] hover:text-white'
                      }`}
                    >
                      {tf.label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-[#848E9C] hidden sm:inline">
                  BINANCE:{symbol}.P
                </span>
              </div>

              {/* TradingView Embed */}
              <div className="h-[340px] sm:h-[460px] lg:h-[500px] xl:h-[520px] 2xl:h-[640px] w-full bg-[#161A1E]">
                <TradingViewChart symbol={symbol} interval={chartInterval} />
              </div>
            </div>

            {/* Bottom Cards: Compound Milestone + Futures Account Snapshot */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {/* Compound Milestone Card */}
              <div className="bg-[#161A1E] border border-[#2B3139] rounded-lg p-3.5 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#F0B90B]" />
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-[#EAECEF]">
                      Compound Milestone
                    </h2>
                  </div>
                  {compoundMilestone && (
                    <span className="text-[11px] font-semibold text-[#F0B90B]">
                      Trade #{compoundMilestone.nextTradeNumber}
                    </span>
                  )}
                </div>

                {compoundLoading ? (
                  <p className="text-xs text-[#848E9C]">Loading milestone target...</p>
                ) : compoundMilestone ? (
                  <>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="bg-[#0B0E11] rounded p-2 border border-[#2B3139]/60">
                        <div className="text-[10px] text-[#848E9C]">Start</div>
                        <div className="font-semibold tabular-nums text-white">
                          {formatCurrency(compoundMilestone.milestoneStartBalance, 2)}
                        </div>
                      </div>
                      <div className="bg-[#0B0E11] rounded p-2 border border-[#2B3139]/60">
                        <div className="text-[10px] text-[#848E9C]">+2% Target</div>
                        <div className="font-semibold tabular-nums text-[#0ECB81]">
                          +{formatCurrency(compoundMilestone.milestoneProfit, 2)}
                        </div>
                      </div>
                      <div className="bg-[#0B0E11] rounded p-2 border border-[#2B3139]/60">
                        <div className="text-[10px] text-[#848E9C]">Goal End</div>
                        <div className="font-semibold tabular-nums text-[#F0B90B]">
                          {formatCurrency(compoundMilestone.milestoneEndBalance, 2)}
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="h-1.5 w-full rounded-full bg-[#0B0E11] overflow-hidden">
                        <div
                          className="h-full bg-[#F0B90B] transition-all"
                          style={{ width: `${compoundMilestone.progressPercent}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#848E9C]">
                        <span>{compoundMilestone.progressPercent.toFixed(1)}% of {formatCurrency(compoundMilestone.targetAmount, 0)}</span>
                        <span>{compoundMilestone.tradesRemaining} trades left</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={applyCompoundMilestoneTarget}
                      className="w-full py-1.5 rounded bg-[#F0B90B]/15 hover:bg-[#F0B90B]/25 border border-[#F0B90B]/35 text-xs font-semibold text-[#F0B90B] transition-colors cursor-pointer"
                    >
                      Apply Milestone TP (+{formatCurrency(compoundMilestone.milestoneProfit, 2)})
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-[#848E9C]">Configure compound settings to track milestones.</p>
                )}
              </div>

              {/* Futures Account Snapshot */}
              <div className="bg-[#161A1E] border border-[#2B3139] rounded-lg p-3.5 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#0ECB81]" />
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-[#EAECEF]">
                      Margin Account
                    </h2>
                  </div>
                  <span className="text-[11px] text-[#848E9C]">Cross Margin</span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-[#0B0E11] rounded p-2 border border-[#2B3139]/60">
                    <div className="text-[10px] text-[#848E9C]">Wallet Balance</div>
                    <div className="font-semibold tabular-nums text-white">
                      {formatCurrency(totalWalletBalance, 2)}
                    </div>
                  </div>
                  <div className="bg-[#0B0E11] rounded p-2 border border-[#2B3139]/60">
                    <div className="text-[10px] text-[#848E9C]">Available Margin</div>
                    <div className="font-semibold tabular-nums text-[#0ECB81]">
                      {formatCurrency(availableBalance, 2)}
                    </div>
                  </div>
                  <div className="bg-[#0B0E11] rounded p-2 border border-[#2B3139]/60">
                    <div className="text-[10px] text-[#848E9C]">Margin Balance</div>
                    <div className="font-semibold tabular-nums text-white">
                      {formatCurrency(totalMarginBalance, 2)}
                    </div>
                  </div>
                  <div className="bg-[#0B0E11] rounded p-2 border border-[#2B3139]/60">
                    <div className="text-[10px] text-[#848E9C]">Unrealized PnL</div>
                    <div className={`font-semibold tabular-nums ${
                      totalUnrealizedProfit >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                    }`}>
                      {totalUnrealizedProfit >= 0 ? '+' : ''}{formatCurrency(totalUnrealizedProfit, 2)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#848E9C] pt-1 border-t border-[#2B3139]/60">
                  <span>Active Open Positions</span>
                  <span className="font-semibold text-white tabular-nums">
                    {openPositionCount} / {maxOpenOrders}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* ── RIGHT PANEL: BINANCE ORDER TICKET ─────────────────────────────── */}
          <aside className="lg:col-span-3 xl:col-span-3 2xl:col-span-3 bg-[#161A1E] border border-[#2B3139] rounded-lg p-3 sm:p-3.5 flex flex-col justify-between h-fit">
            <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
              {/* Top Header */}
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#EAECEF]">
                  Order Entry
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#2B3139] text-[#F0B90B]">
                  Cross · {leverage}x
                </span>
              </div>

              {/* Buy / Long vs Sell / Short */}
              <div className="grid grid-cols-2 gap-1.5 bg-[#0B0E11] p-1 rounded-md border border-[#2B3139]">
                <button
                  type="button"
                  onClick={() => setSide('BUY')}
                  className={`py-2 rounded text-xs font-bold transition-all cursor-pointer ${
                    side === 'BUY'
                      ? 'bg-[#0ECB81] text-[#0B0E11] shadow-sm'
                      : 'text-[#848E9C] hover:text-white'
                  }`}
                >
                  Buy / Long
                </button>
                <button
                  type="button"
                  onClick={() => setSide('SELL')}
                  className={`py-2 rounded text-xs font-bold transition-all cursor-pointer ${
                    side === 'SELL'
                      ? 'bg-[#F6465D] text-white shadow-sm'
                      : 'text-[#848E9C] hover:text-white'
                  }`}
                >
                  Sell / Short
                </button>
              </div>

              {/* Order Type Tabs */}
              <div className="flex items-center gap-4 border-b border-[#2B3139] text-xs font-semibold">
                {['MARKET', 'LIMIT'].map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setOrderType(type)}
                    className={`pb-2 border-b-2 transition-colors cursor-pointer ${
                      orderType === type
                        ? 'border-[#F0B90B] text-[#F0B90B]'
                        : 'border-transparent text-[#848E9C] hover:text-white'
                    }`}
                  >
                    {type === 'MARKET' ? 'Market' : 'Limit'}
                  </button>
                ))}
              </div>

              {/* Leverage Slider & Presets */}
              <div className="bg-[#0B0E11] border border-[#2B3139] rounded-md p-2.5">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="text-[#848E9C]">Leverage</span>
                  <span className="font-bold text-[#F0B90B] tabular-nums">{leverage}x</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={125}
                  value={leverage}
                  onChange={(e) => setLeverage(Number(e.target.value))}
                  className="w-full accent-[#F0B90B] cursor-pointer"
                />
                <div className="grid grid-cols-6 gap-1 mt-2">
                  {LEVERAGE_PRESETS.map((lev) => (
                    <button
                      key={lev}
                      type="button"
                      onClick={() => setLeverage(lev)}
                      className={`py-1 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                        leverage === lev
                          ? 'bg-[#F0B90B] text-[#0B0E11]'
                          : 'bg-[#1E2329] text-[#848E9C] hover:text-white'
                      }`}
                    >
                      {lev}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Limit Price (if Limit order) */}
              {orderType === 'LIMIT' && (
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#848E9C] mb-1">
                    <span>Limit Price</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (currentPrice > 0) {
                          setIsLimitPriceEdited(false);
                          setLimitPrice(String(currentPrice));
                        }
                      }}
                      className="text-[#F0B90B] hover:underline cursor-pointer"
                    >
                      Last ({currentPrice > 0 ? formatSmartPrice(currentPrice, pricePrecision) : '--'})
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={limitPrice}
                      onChange={(e) => {
                        setIsLimitPriceEdited(true);
                        setLimitPrice(e.target.value);
                      }}
                      placeholder="0.00"
                      className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-md pl-3 pr-14 py-2 text-xs text-white tabular-nums outline-none"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#848E9C]">
                      USDT
                    </span>
                  </div>
                </div>
              )}

              {/* Margin (USDT) Input + % Slider */}
              <div>
                <div className="flex items-center justify-between text-[11px] text-[#848E9C] mb-1">
                  <span>Margin (Cost)</span>
                  <span className="tabular-nums">
                    Avail <strong className="text-white">{formatCurrency(availableBalance, 2)}</strong>
                  </span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={usdtAmount}
                    onChange={(e) => setUsdtAmount(e.target.value)}
                    placeholder="100"
                    className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-md pl-3 pr-14 py-2 text-xs text-white tabular-nums outline-none"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#848E9C]">
                    USDT
                  </span>
                </div>

                {/* Percentage Slider + Pills */}
                <div className="mt-2">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={usdtSliderPct}
                    onChange={(e) => setAmountByPercent(Number(e.target.value))}
                    className="w-full accent-[#F0B90B] cursor-pointer"
                  />
                  <div className="grid grid-cols-5 gap-1 mt-1">
                    {BALANCE_PCT_PRESETS.map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setAmountByPercent(pct)}
                        className="py-1 rounded bg-[#0B0E11] hover:bg-[#2B3139] border border-[#2B3139] text-[10px] font-medium text-[#848E9C] hover:text-white transition-colors cursor-pointer"
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Highlighted Notional Value */}
              <div className="bg-[#F0B90B]/10 border border-[#F0B90B]/35 rounded-md px-3 py-2.5 flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#F0B90B]">
                    Notional Value
                  </div>
                  <div className="text-[10px] text-[#848E9C]">
                    {usdtAmount || 0} USDT × {leverage}x
                  </div>
                </div>
                <div className="text-xl sm:text-2xl font-extrabold text-[#F0B90B] tabular-nums tracking-tight">
                  {formatCurrency(notionalValue, 2)}
                </div>
              </div>

              {/* Error / Success Messages */}
              {submitError && (
                <div className="p-2.5 rounded bg-[#F6465D]/15 border border-[#F6465D]/40 text-xs text-[#F6465D]">
                  {submitError}
                </div>
              )}

              {submitResult && (
                <div className="p-2.5 rounded bg-[#0ECB81]/15 border border-[#0ECB81]/40 text-xs text-[#0ECB81] space-y-1">
                  <div className="font-semibold">Order Placed Successfully</div>
                  <div className="text-[11px] text-[#EAECEF]">
                    ID: {submitResult.order?.orderId} · {submitResult.order?.symbol} · Qty: {submitResult.order?.executedQty} · {submitResult.leverage?.leverage}x
                  </div>
                  {(submitResult.savedOrder?.requestedRisk?.stopLossPrice || submitResult.savedOrder?.requestedRisk?.takeProfitPrice) && (
                    <div className="text-[11px] text-[#848E9C]">
                      {submitResult.savedOrder.requestedRisk.stopLossPrice ? `SL: ${submitResult.savedOrder.requestedRisk.stopLossPrice} ` : ''}
                      {submitResult.savedOrder.requestedRisk.takeProfitPrice ? `TP: ${submitResult.savedOrder.requestedRisk.takeProfitPrice}` : ''}
                    </div>
                  )}
                </div>
              )}

              {/* Submit Button */}
              <button
                type="submit"
                disabled={submitting || openPositionCount >= maxOpenOrders}
                className={`w-full py-2.5 rounded-md text-xs font-bold tracking-wide transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  side === 'BUY'
                    ? 'bg-[#0ECB81] hover:bg-[#0BB574] text-[#0B0E11]'
                    : 'bg-[#F6465D] hover:bg-[#E03B50] text-white'
                }`}
              >
                {submitting
                  ? 'Placing Order...'
                  : openPositionCount >= maxOpenOrders
                    ? `Max Positions (${openPositionCount}/${maxOpenOrders})`
                    : `${side === 'BUY' ? 'Buy / Long' : 'Sell / Short'} ${symbol}`}
              </button>

              <div className="border-t border-[#2B3139] pt-2 flex flex-col gap-1.5 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-[#848E9C]">Est. Quantity</span>
                  <span className="font-semibold text-white tabular-nums">
                    {estimatedQuantity > 0 ? `${estimatedQuantity} ${selectedSymbol?.baseAsset || ''}` : '--'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#848E9C]">Est. Liq. Price</span>
                  <span className="font-semibold text-[#F0B90B] tabular-nums">
                    {liquidationPrice ? formatSmartPrice(liquidationPrice, pricePrecision) : '--'}
                  </span>
                </div>
                {riskRewardRatio && (
                  <div className="flex justify-between">
                    <span className="text-[#848E9C]">Risk / Reward</span>
                    <span className="font-semibold text-[#EAECEF] tabular-nums">1 : {riskRewardRatio}</span>
                  </div>
                )}
              </div>

              {/* TP / SL Section (Optional - Manual) */}
              <div className="bg-[#0B0E11] border border-[#2B3139] rounded-md p-2.5 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#EAECEF]">TP / SL (Optional)</span>
                    {(takeProfitUsdt || stopLossUsdt || takeProfitPriceInput || stopLossPriceInput) && (
                      <button
                        type="button"
                        onClick={() => {
                          setTakeProfitUsdt('');
                          setStopLossUsdt('');
                          setTakeProfitPriceInput('');
                          setStopLossPriceInput('');
                        }}
                        className="text-[10px] text-[#848E9C] hover:text-[#F6465D] underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1 bg-[#161A1E] p-0.5 rounded border border-[#2B3139]">
                    <button
                      type="button"
                      onClick={() => setRiskMode('usdt')}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                        riskMode === 'usdt' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C]'
                      }`}
                    >
                      USDT ($)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRiskMode('price')}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                        riskMode === 'price' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C]'
                      }`}
                    >
                      Price
                    </button>
                  </div>
                </div>

                {/* Take Profit */}
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-[#0ECB81] font-medium">Take Profit</span>
                    <span className="text-[#848E9C] tabular-nums">
                      Trigger: {takeProfitTriggerPreview ? formatSmartPrice(takeProfitTriggerPreview, pricePrecision) : '--'}
                    </span>
                  </div>
                  {riskMode === 'usdt' ? (
                    <>
                      <div className="relative">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={takeProfitUsdt}
                          onChange={(e) => setTakeProfitUsdt(e.target.value)}
                          placeholder="Manual TP in USDT (optional)"
                          className="w-full bg-[#161A1E] border border-[#2B3139] focus:border-[#0ECB81] rounded px-2.5 py-1.5 text-xs text-white tabular-nums outline-none"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-[#848E9C]">USDT</span>
                      </div>
                      <div className="grid grid-cols-4 gap-1 mt-1">
                        {TP_NOTIONAL_PRESETS.map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setRiskUsdtByPercent('tp', pct)}
                            className="py-0.5 rounded bg-[#161A1E] hover:bg-[#2B3139] text-[10px] text-[#0ECB81] cursor-pointer"
                          >
                            +{pct}%
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={takeProfitPriceInput}
                      onChange={(e) => setTakeProfitPriceInput(e.target.value)}
                      placeholder="Manual TP trigger price (optional)"
                      className="w-full bg-[#161A1E] border border-[#2B3139] focus:border-[#0ECB81] rounded px-2.5 py-1.5 text-xs text-white tabular-nums outline-none"
                    />
                  )}
                </div>

                {/* Stop Loss */}
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-[#F6465D] font-medium">Stop Loss</span>
                    <span className="text-[#848E9C] tabular-nums">
                      Trigger: {stopLossTriggerPreview ? formatSmartPrice(stopLossTriggerPreview, pricePrecision) : '--'}
                    </span>
                  </div>
                  {riskMode === 'usdt' ? (
                    <>
                      <div className="relative">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={stopLossUsdt}
                          onChange={(e) => setStopLossUsdt(e.target.value)}
                          placeholder="Manual SL in USDT (optional)"
                          className="w-full bg-[#161A1E] border border-[#2B3139] focus:border-[#F6465D] rounded px-2.5 py-1.5 text-xs text-white tabular-nums outline-none"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-[#848E9C]">USDT</span>
                      </div>
                      <div className="grid grid-cols-4 gap-1 mt-1">
                        {SL_NOTIONAL_PRESETS.map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setRiskUsdtByPercent('sl', pct)}
                            className="py-0.5 rounded bg-[#161A1E] hover:bg-[#2B3139] text-[10px] text-[#F6465D] cursor-pointer"
                          >
                            -{pct}%
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={stopLossPriceInput}
                      onChange={(e) => setStopLossPriceInput(e.target.value)}
                      placeholder="Manual SL trigger price (optional)"
                      className="w-full bg-[#161A1E] border border-[#2B3139] focus:border-[#F6465D] rounded px-2.5 py-1.5 text-xs text-white tabular-nums outline-none"
                    />
                  )}
                </div>
              </div>
            </form>
          </aside>
        </div>

        {/* ── RUNNING ORDERS & POSITIONS BELOW TERMINAL ──────────────────────── */}
        <section className="bg-[#161A1E] border border-[#2B3139] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRunningTab('positions')}
                className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  runningTab === 'positions'
                    ? 'bg-[#2B3139] text-[#F0B90B]'
                    : 'text-[#848E9C] hover:text-white'
                }`}
              >
                Running Positions ({runningPositions.length})
              </button>
              <button
                type="button"
                onClick={() => setRunningTab('orders')}
                className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  runningTab === 'orders'
                    ? 'bg-[#2B3139] text-[#F0B90B]'
                    : 'text-[#848E9C] hover:text-white'
                }`}
              >
                Open Orders ({openOrdersList.length})
              </button>
            </div>
            <button
              type="button"
              onClick={handleRefreshRunning}
              className="px-3 py-1 rounded bg-[#0B0E11] hover:bg-[#2B3139] border border-[#2B3139] text-[11px] font-medium text-[#EAECEF] transition-colors cursor-pointer"
            >
              Refresh Orders
            </button>
          </div>

          <div className="p-3">
            {runningTab === 'positions' ? (
              <FuturesPositions
                positions={runningPositions}
                onRefresh={handleRefreshRunning}
                pendingOrders={openOrdersList}
                onSelectSymbol={handleSelectSymbolFromRunning}
              />
            ) : (
              <PendingOrders
                onRefresh={handleRefreshRunning}
                onSelectSymbol={handleSelectSymbolFromRunning}
              />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
