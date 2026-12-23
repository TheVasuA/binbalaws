// Pure helpers to turn a flat list of realized-PnL trades into the shapes the
// History page charts need. A trade = { id, symbol, income, timestamp, ... }.

export const PERIODS = [
  { id: '1d', label: '1D', days: 1 },
  { id: '1w', label: '1W', days: 7 },
  { id: '1m', label: '1M', days: 30 },
  { id: 'all', label: 'All', days: null },
];

// Binance emits one REALIZED_PNL record per FILL, so a single position close
// can appear as many rows for the same symbol at the same timestamp (partial
// fills). Merge those into one logical trade: same symbol + same second.
export function mergeFills(trades) {
  const map = new Map();
  for (const t of trades || []) {
    // Round to the second to group fills of one close together.
    const sec = Math.floor((Number(t.timestamp) || 0) / 1000) * 1000;
    const key = `${t.symbol}:${sec}`;
    if (!map.has(key)) {
      map.set(key, {
        id: t.id || key,
        symbol: t.symbol,
        income: 0,
        grossIncome: 0,
        commission: 0,
        fills: 0,
        timestamp: sec,
        datetime: t.datetime,
        asset: t.asset,
      });
    }
    const g = map.get(key);
    const net = Number(t.income) || 0;
    const gross = t.grossIncome !== undefined ? (Number(t.grossIncome) || 0) : net;
    const fee = Number(t.commission) || 0;
    g.income += net;
    g.grossIncome += gross;
    g.commission += fee;
    g.fills += 1;
  }
  return [...map.values()]
    .map((g) => ({
      ...g,
      income: Number(g.income.toFixed(8)),
      grossIncome: Number(g.grossIncome.toFixed(8)),
      commission: Number(g.commission.toFixed(8)),
    }))
    .sort((a, b) => b.timestamp - a.timestamp);
}

// Filter trades to a period window (from now going back `days`). null = all.
export function filterByPeriod(trades, periodId) {
  const period = PERIODS.find((p) => p.id === periodId) || PERIODS[2];
  if (!period.days) return [...(trades || [])];
  const cutoff = Date.now() - period.days * 24 * 60 * 60 * 1000;
  return (trades || []).filter((t) => t.timestamp >= cutoff);
}

// Headline stats for a set of trades.
export function summarize(trades) {
  const list = trades || [];
  let profit = 0;
  let loss = 0;
  let wins = 0;
  let losses = 0;
  for (const t of list) {
    const v = Number(t.income) || 0;
    if (v >= 0) { profit += v; wins += 1; } else { loss += v; losses += 1; }
  }
  const net = profit + loss;
  const count = list.length;
  const winRate = count > 0 ? (wins / count) * 100 : 0;
  const avgWin = wins > 0 ? profit / wins : 0;
  const avgLoss = losses > 0 ? loss / losses : 0;
  const best = list.reduce((m, t) => (Number(t.income) > (m?.income ?? -Infinity) ? t : m), null);
  const worst = list.reduce((m, t) => (Number(t.income) < (m?.income ?? Infinity) ? t : m), null);
  const profitFactor = loss !== 0 ? profit / Math.abs(loss) : (profit > 0 ? Infinity : 0);

  return {
    net, profit, loss, count, wins, losses, winRate,
    avgWin, avgLoss, profitFactor, best, worst,
  };
}

// Bucket key for a timestamp given the period granularity:
//  - 1d  → hourly buckets
//  - 1w  → daily buckets
//  - else→ daily buckets
function bucketMeta(periodId) {
  if (periodId === '1d') {
    return {
      key: (ts) => {
        const d = new Date(ts);
        d.setMinutes(0, 0, 0);
        return d.getTime();
      },
      label: (ts) => new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit' }),
    };
  }
  return {
    key: (ts) => {
      const d = new Date(ts);
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    },
    label: (ts) => new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
  };
}

// Time series: per-bucket PnL + running cumulative PnL. Sorted ascending.
export function buildTimeSeries(trades, periodId) {
  const { key, label } = bucketMeta(periodId);
  const buckets = new Map();

  for (const t of trades || []) {
    const k = key(t.timestamp);
    if (!buckets.has(k)) buckets.set(k, { t: k, pnl: 0, count: 0 });
    const b = buckets.get(k);
    b.pnl += Number(t.income) || 0;
    b.count += 1;
  }

  const sorted = [...buckets.values()].sort((a, b) => a.t - b.t);
  let cumulative = 0;
  let peak = 0;
  return sorted.map((b) => {
    cumulative += b.pnl;
    if (cumulative > peak) peak = cumulative;
    const drawdown = -(peak - cumulative);
    return {
      t: b.t,
      label: label(b.t),
      pnl: Number(b.pnl.toFixed(2)),
      cumulative: Number(cumulative.toFixed(2)),
      drawdown: Number(drawdown.toFixed(2)),
      count: b.count,
    };
  });
}

// Max drawdown from the cumulative-PnL equity curve (peak-to-trough).
// Returns { maxDrawdown (>=0), peak, trough }.
export function maxDrawdown(series) {
  let peak = 0;
  let maxDD = 0;
  for (const pt of series || []) {
    const eq = pt.cumulative;
    if (eq > peak) peak = eq;
    const dd = peak - eq;
    if (dd > maxDD) maxDD = dd;
  }
  return { maxDrawdown: Number(maxDD.toFixed(2)) };
}

// Extended stats: expectancy per trade + streaks.
export function advancedStats(trades) {
  const list = [...(trades || [])].sort((a, b) => a.timestamp - b.timestamp);
  const s = summarize(list);
  // Expectancy = (winRate * avgWin) + (lossRate * avgLoss). avgLoss is negative.
  const winRate = s.count ? s.wins / s.count : 0;
  const lossRate = s.count ? s.losses / s.count : 0;
  const expectancy = winRate * s.avgWin + lossRate * s.avgLoss;

  // Longest win / loss streaks.
  let curW = 0, curL = 0, maxW = 0, maxL = 0;
  for (const t of list) {
    if ((Number(t.income) || 0) >= 0) { curW += 1; curL = 0; if (curW > maxW) maxW = curW; }
    else { curL += 1; curW = 0; if (curL > maxL) maxL = curL; }
  }
  return { ...s, expectancy, maxWinStreak: maxW, maxLossStreak: maxL };
}

// PnL grouped by day of the week, rotated so the most recent trade day is on the right.
export function buildByWeekday(trades) {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const acc = names.map((name, idx) => ({ name, dayIdx: idx, pnl: 0, count: 0, wins: 0, lastTs: 0 }));
  let latestDayIdx = new Date().getDay();
  let maxTs = 0;

  for (const t of trades || []) {
    const ts = Number(t.timestamp) || 0;
    const d = new Date(ts).getDay();
    const v = Number(t.income) || 0;
    acc[d].pnl += v;
    acc[d].count += 1;
    if (v >= 0) acc[d].wins += 1;
    if (ts > acc[d].lastTs) acc[d].lastTs = ts;
    if (ts > maxTs) {
      maxTs = ts;
      latestDayIdx = d;
    }
  }

  // Rotate so latestDayIdx appears last (far right).
  const ordered = [];
  for (let i = 1; i <= 7; i += 1) {
    ordered.push(acc[(latestDayIdx + i) % 7]);
  }

  return ordered.map((a) => ({
    name: a.name,
    pnl: Number(a.pnl.toFixed(2)),
    count: a.count,
    wins: a.wins,
    winRate: a.count ? Number(((a.wins / a.count) * 100).toFixed(0)) : 0,
    lastTs: a.lastTs,
    lastDate: a.lastTs
      ? new Date(a.lastTs).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      : null,
  }));
}

function getSessionForHour(h) {
  if (h >= 6 && h < 13) return 'Asia (06:00–13:00)';
  if (h >= 13 && h < 18) return 'London / EU (13:00–18:00)';
  if (h >= 18 && h < 24) return 'US / NY (18:00–00:00)';
  return 'Overnight (00:00–06:00)';
}

function formatHourShort(h) {
  if (h === 0) return '12a';
  if (h < 12) return `${h}a`;
  if (h === 12) return '12p';
  return `${h - 12}p`;
}

// PnL grouped by hour of day (0..23), rotated so the most recent trade hour is on the right.
export function buildByHour(trades) {
  const acc = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    label: formatHourShort(h),
    timeRange: `${String(h).padStart(2, '0')}:00 – ${String(h).padStart(2, '0')}:59`,
    session: getSessionForHour(h),
    pnl: 0,
    count: 0,
    wins: 0,
    lastTs: 0,
  }));
  let latestHour = new Date().getHours();
  let maxTs = 0;

  for (const t of trades || []) {
    const ts = Number(t.timestamp) || 0;
    const h = new Date(ts).getHours();
    const v = Number(t.income) || 0;
    acc[h].pnl += v;
    acc[h].count += 1;
    if (v >= 0) acc[h].wins += 1;
    if (ts > acc[h].lastTs) acc[h].lastTs = ts;
    if (ts > maxTs) {
      maxTs = ts;
      latestHour = h;
    }
  }

  // Rotate so latestHour appears last (far right).
  const ordered = [];
  for (let i = 1; i <= 24; i += 1) {
    ordered.push(acc[(latestHour + i) % 24]);
  }

  return ordered.map((a) => ({
    ...a,
    pnl: Number(a.pnl.toFixed(2)),
    winRate: a.count > 0 ? Number(((a.wins / a.count) * 100).toFixed(0)) : 0,
    lastDate: a.lastTs
      ? new Date(a.lastTs).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      : null,
  }));
}

// PnL grouped by market time session, ordered so the most recently traded session is on the right.
export function buildBySession(trades) {
  const defs = [
    { id: 'overnight', name: 'Overnight', window: '00:00 – 06:00', match: (h) => h >= 0 && h < 6 },
    { id: 'asia', name: 'Asia', window: '06:00 – 13:00', match: (h) => h >= 6 && h < 13 },
    { id: 'london', name: 'London / EU', window: '13:00 – 18:00', match: (h) => h >= 13 && h < 18 },
    { id: 'us', name: 'US / NY', window: '18:00 – 00:00', match: (h) => h >= 18 && h < 24 },
  ];
  return defs
    .map((d) => {
      let pnl = 0;
      let count = 0;
      let wins = 0;
      let minTs = Infinity;
      let maxTs = -Infinity;
      for (const t of trades || []) {
        const ts = Number(t.timestamp) || 0;
        const h = new Date(ts).getHours();
        if (!d.match(h)) continue;
        const v = Number(t.income) || 0;
        pnl += v;
        count += 1;
        if (v >= 0) wins += 1;
        if (ts < minTs) minTs = ts;
        if (ts > maxTs) maxTs = ts;
      }
      const fmt = (ts) => new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      return {
        id: d.id,
        name: d.name,
        window: d.window,
        pnl: Number(pnl.toFixed(2)),
        count,
        wins,
        winRate: count > 0 ? Number(((wins / count) * 100).toFixed(0)) : 0,
        lastTs: maxTs > 0 ? maxTs : 0,
        dateSpan: count > 0 ? (fmt(minTs) === fmt(maxTs) ? fmt(minTs) : `${fmt(minTs)} – ${fmt(maxTs)}`) : 'No trades',
      };
    })
    .sort((a, b) => a.lastTs - b.lastTs);
}

// Best / worst single day by net PnL (uses daily buckets).
export function bestWorstDay(trades) {
  const byDay = new Map();
  for (const t of trades || []) {
    const d = new Date(t.timestamp); d.setHours(0, 0, 0, 0);
    const k = d.getTime();
    byDay.set(k, (byDay.get(k) || 0) + (Number(t.income) || 0));
  }
  let best = null; let worst = null;
  for (const [k, v] of byDay) {
    if (!best || v > best.pnl) best = { day: k, pnl: v };
    if (!worst || v < worst.pnl) worst = { day: k, pnl: v };
  }
  const green = [...byDay.values()].filter((v) => v >= 0).length;
  const red = [...byDay.values()].filter((v) => v < 0).length;
  return { best, worst, greenDays: green, redDays: red, tradingDays: byDay.size };
}

// Net PnL per coin, split into profit/loss/fees/winRate, sorted by net descending.
export function buildByCoin(trades) {
  const map = new Map();
  for (const t of trades || []) {
    const sym = (t.symbol || '').replace(/USDT$/, '');
    if (!map.has(sym)) {
      map.set(sym, { symbol: sym, net: 0, gross: 0, commission: 0, profit: 0, loss: 0, count: 0, wins: 0 });
    }
    const c = map.get(sym);
    const v = Number(t.income) || 0;
    const g = t.grossIncome !== undefined ? (Number(t.grossIncome) || 0) : v;
    const f = Number(t.commission) || 0;
    c.net += v;
    c.gross += g;
    c.commission += f;
    if (v >= 0) { c.profit += v; c.wins += 1; } else { c.loss += v; }
    c.count += 1;
  }
  return [...map.values()]
    .map((c) => ({
      ...c,
      net: Number(c.net.toFixed(2)),
      gross: Number(c.gross.toFixed(2)),
      commission: Number(c.commission.toFixed(2)),
      profit: Number(c.profit.toFixed(2)),
      loss: Number(c.loss.toFixed(2)),
      winRate: c.count > 0 ? Number(((c.wins / c.count) * 100).toFixed(1)) : 0,
      avgTrade: c.count > 0 ? Number((c.net / c.count).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.net - a.net);
}

// Institutional / Pro-journal metrics (Sharpe, Sortino, Payoff, Recovery, Fees).
export function proAnalytics(trades, series) {
  const adv = advancedStats(trades);
  const dd = maxDrawdown(series);
  const list = trades || [];

  let grossTotal = 0;
  let commissionTotal = 0;
  for (const t of list) {
    grossTotal += t.grossIncome !== undefined ? (Number(t.grossIncome) || 0) : (Number(t.income) || 0);
    commissionTotal += Number(t.commission) || 0;
  }

  const values = list.map((t) => Number(t.income) || 0);
  const n = values.length;
  const mean = n > 0 ? values.reduce((a, b) => a + b, 0) / n : 0;
  const variance = n > 1 ? values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) : 0;
  const stdDev = Math.sqrt(variance);
  const negValues = values.filter((v) => v < 0);
  const downVar = negValues.length > 0 ? negValues.reduce((s, v) => s + v ** 2, 0) / negValues.length : 0;
  const downDev = Math.sqrt(downVar);

  const sharpeRatio = stdDev > 0 ? mean / stdDev : 0;
  const sortinoRatio = downDev > 0 ? mean / downDev : (mean > 0 ? Infinity : 0);
  const payoffRatio = adv.avgLoss !== 0 ? adv.avgWin / Math.abs(adv.avgLoss) : (adv.avgWin > 0 ? Infinity : 0);
  const recoveryFactor = dd.maxDrawdown > 0 ? adv.net / dd.maxDrawdown : (adv.net > 0 ? Infinity : 0);
  const feeDragPct = grossTotal > 0 ? (Math.abs(commissionTotal) / grossTotal) * 100 : 0;

  // Kelly Criterion: W - (1 - W) / R
  const w = adv.count > 0 ? adv.wins / adv.count : 0;
  const rawKelly = payoffRatio > 0 && payoffRatio !== Infinity
    ? (w - (1 - w) / payoffRatio) * 100
    : (w > 0 ? w * 100 : 0);
  const kellyPct = Number(Math.max(0, Math.min(rawKelly, 100)).toFixed(1));
  const halfKellyPct = Number((kellyPct / 2).toFixed(1));

  // Current active streak (sorted chronological)
  const chron = [...list].sort((a, b) => a.timestamp - b.timestamp);
  let currentStreak = 0;
  if (chron.length > 0) {
    const lastWin = (Number(chron[chron.length - 1].income) || 0) >= 0;
    for (let i = chron.length - 1; i >= 0; i--) {
      const isWin = (Number(chron[i].income) || 0) >= 0;
      if (isWin === lastWin) currentStreak += lastWin ? 1 : -1;
      else break;
    }
  }

  return {
    ...adv,
    maxDrawdown: dd.maxDrawdown,
    grossTotal: Number(grossTotal.toFixed(2)),
    commissionTotal: Number(commissionTotal.toFixed(2)),
    feeDragPct: Number(feeDragPct.toFixed(2)),
    avgTrade: Number(mean.toFixed(2)),
    payoffRatio,
    recoveryFactor,
    sharpeRatio: Number(sharpeRatio.toFixed(2)),
    sortinoRatio: sortinoRatio === Infinity ? Infinity : Number(sortinoRatio.toFixed(2)),
    kellyPct,
    halfKellyPct,
    currentStreak,
  };
}

// Rolling N-trade win rate (%) and expectancy ($) in chronological order.
export function buildRollingMetrics(trades, windowSize = 10) {
  const chron = [...(trades || [])].sort((a, b) => a.timestamp - b.timestamp);
  if (chron.length === 0) return [];
  const win = Math.max(2, Math.min(windowSize, chron.length));
  const out = [];
  for (let i = 0; i < chron.length; i++) {
    const start = Math.max(0, i - win + 1);
    const slice = chron.slice(start, i + 1);
    const wins = slice.filter((t) => (Number(t.income) || 0) >= 0).length;
    const sum = slice.reduce((a, t) => a + (Number(t.income) || 0), 0);
    out.push({
      trade: `#${i + 1}`,
      winRate: Number(((wins / slice.length) * 100).toFixed(1)),
      expectancy: Number((sum / slice.length).toFixed(2)),
    });
  }
  return out;
}

// Deterministic, data-driven coaching insights from real trade stats.
export function generateCoachingInsights({ stats, byCoin, byWeekday, byHour, days }) {
  const insights = [];
  if (!stats || stats.count === 0) return insights;

  if (stats.expectancy > 0) {
    insights.push({
      tone: 'positive',
      title: 'Positive Mathematical Edge',
      detail: `Your system averages +$${stats.expectancy.toFixed(2)} per trade with a ${stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2)} profit factor.`,
    });
  } else {
    insights.push({
      tone: 'warning',
      title: 'Negative Expectancy Alert',
      detail: `Current expectancy is $${stats.expectancy.toFixed(2)}/trade. Tighten stop-losses or raise your ${stats.payoffRatio.toFixed(2)}x payoff ratio.`,
    });
  }

  if (byCoin && byCoin.length > 0) {
    const top = byCoin[0];
    const bottom = byCoin[byCoin.length - 1];
    if (top.net > 0) {
      insights.push({
        tone: 'positive',
        title: `Strongest Symbol: ${top.symbol}`,
        detail: `${top.symbol} generated +$${top.net.toFixed(2)} across ${top.count} trades (${top.winRate}% win rate).`,
      });
    }
    if (bottom.net < 0 && bottom.symbol !== top.symbol) {
      insights.push({
        tone: 'warning',
        title: `Leak Symbol: ${bottom.symbol}`,
        detail: `${bottom.symbol} lost $${Math.abs(bottom.net).toFixed(2)} over ${bottom.count} trades (${bottom.winRate}% win rate).`,
      });
    }
  }

  const activeHours = (byHour || []).filter((h) => h.count > 0);
  if (activeHours.length > 1) {
    const bestH = activeHours.reduce((a, b) => (b.pnl > a.pnl ? b : a));
    const worstH = activeHours.reduce((a, b) => (b.pnl < a.pnl ? b : a));
    if (bestH.pnl > 0) {
      insights.push({
        tone: 'info',
        title: `Peak Trading Hour: ${bestH.label}:00`,
        detail: `Best hourly performance (+$${bestH.pnl.toFixed(2)} over ${bestH.count} trades).${worstH.pnl < 0 ? ` Weakest hour is ${worstH.label}:00 ($${worstH.pnl.toFixed(2)}).` : ''}`,
      });
    }
  }

  if (stats.feeDragPct >= 15) {
    insights.push({
      tone: 'warning',
      title: `High Fee Drag (${stats.feeDragPct.toFixed(1)}%)`,
      detail: `Exit fees consumed $${Math.abs(stats.commissionTotal).toFixed(2)} of your $${stats.grossTotal.toFixed(2)} gross profit. Consider limit exits over market orders.`,
    });
  } else if (stats.halfKellyPct > 0) {
    insights.push({
      tone: 'info',
      title: `Kelly Position Sizing: ${stats.halfKellyPct}% Risk`,
      detail: `Full Kelly is ${stats.kellyPct}%; Half-Kelly (${stats.halfKellyPct}% risk/trade) maximizes compounding while limiting drawdown.`,
    });
  }

  if (days && days.tradingDays > 0) {
    const consistency = ((days.greenDays / days.tradingDays) * 100).toFixed(0);
    insights.push({
      tone: Number(consistency) >= 55 ? 'positive' : 'info',
      title: `Daily Consistency: ${consistency}%`,
      detail: `${days.greenDays} green days vs ${days.redDays} red days across ${days.tradingDays} active trading days.`,
    });
  }

  return insights;
}

// PnL distribution histogram across `bucketCount` equal-width bins.
export function buildPnlDistribution(trades, bucketCount = 8) {
  const values = (trades || []).map((t) => Number(t.income) || 0);
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min === max) {
    return [{ range: `$${min.toFixed(1)}`, count: values.length, isPositive: min >= 0 }];
  }
  const step = (max - min) / bucketCount;
  const bins = Array.from({ length: bucketCount }, (_, i) => {
    const lo = min + i * step;
    const hi = lo + step;
    const mid = (lo + hi) / 2;
    return {
      range: `${lo >= 0 ? '+' : ''}${lo.toFixed(0)}..${hi >= 0 ? '+' : ''}${hi.toFixed(0)}`,
      count: 0,
      isPositive: mid >= 0,
    };
  });
  for (const v of values) {
    const idx = Math.min(Math.floor((v - min) / step), bucketCount - 1);
    bins[idx].count += 1;
  }
  return bins;
}
