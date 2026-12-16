'use client';

import { useState, useMemo, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { fetchTrades } from '@/store/slices/tradesSlice';
import StatCard from '@/components/ui/StatCard';
import {
  ResponsiveContainer,
  AreaChart, Area,
  BarChart, Bar,
  LineChart, Line,
  PieChart, Pie, Cell,
  LabelList,
  XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
} from 'recharts';
import { formatCurrency } from '@/lib/utils';
import {
  PERIODS,
  mergeFills,
  filterByPeriod,
  buildTimeSeries,
  buildByCoin,
  proAnalytics,
  buildPnlDistribution,
  buildRollingMetrics,
  generateCoachingInsights,
  buildByWeekday,
  buildByHour,
  buildBySession,
  bestWorstDay,
} from '@/lib/tradeAnalytics';
import { downloadTradeAnalysisExcel } from '@/lib/exportExcel';

const VIEWS = [
  { id: 'overview', label: '📊 Overview' },
  { id: 'insights', label: '🧠 Pro Insights' },
  { id: 'coins', label: '🪙 By Coin' },
  { id: 'log', label: '📜 Trade Log' },
];

const fmtDate = (ts) =>
  new Date(ts).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const formatCurrencyBarLabel = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num) || num === 0) return '';
  return `${num >= 0 ? '+' : '-'}$${Math.abs(num).toFixed(Math.abs(num) >= 100 ? 0 : 1)}`;
};

const formatCountBarLabel = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num) || num === 0) return '';
  return `${num}`;
};

function HourTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  return (
    <div className="rounded-lg border border-gray-600 bg-gray-900/95 px-3 py-2 text-xs shadow-xl space-y-0.5">
      <p className="text-white font-semibold">{d.timeRange}</p>
      <p className="text-cyan-300 text-[11px]">{d.session}</p>
      <p className={`tabular-nums font-bold ${d.pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
        Net PnL: {d.pnl >= 0 ? '+' : ''}{formatCurrency(d.pnl)}
      </p>
      <p className="text-gray-300 tabular-nums">
        {d.count} trade{d.count === 1 ? '' : 's'} · {d.winRate}% Win Rate
      </p>
      {d.lastDate && (
        <p className="text-gray-400 text-[11px]">Last trade: {d.lastDate}</p>
      )}
    </div>
  );
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-gray-600 bg-gray-900/95 px-3 py-2 text-xs shadow-xl">
      <p className="text-gray-300 mb-1 font-medium">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="tabular-nums" style={{ color: p.color }}>
          {p.name}: {typeof p.value === 'number' && p.dataKey !== 'count' ? formatCurrency(p.value) : p.value}
        </p>
      ))}
    </div>
  );
}

export default function HistoryPage() {
  const dispatch = useDispatch();
  const [view, setView] = useState('insights');
  const [period, setPeriod] = useState('1m');
  const [symbolFilter, setSymbolFilter] = useState('ALL');

  const { items: trades, loading, error, loaded } = useSelector((s) => s.trades);
  const refetch = useCallback(() => dispatch(fetchTrades({ force: true })), [dispatch]);

  const merged = useMemo(() => mergeFills(trades || []), [trades]);

  const availableSymbols = useMemo(() => {
    const set = new Set(merged.map((t) => t.symbol).filter(Boolean));
    return ['ALL', ...[...set].sort()];
  }, [merged]);

  const scoped = useMemo(() => {
    const byPeriod = filterByPeriod(merged, period);
    if (symbolFilter === 'ALL') return byPeriod;
    return byPeriod.filter((t) => t.symbol === symbolFilter);
  }, [merged, period, symbolFilter]);

  const series = useMemo(() => buildTimeSeries(scoped, period), [scoped, period]);
  const stats = useMemo(() => proAnalytics(scoped, series), [scoped, series]);
  const byCoin = useMemo(() => buildByCoin(scoped), [scoped]);
  const distribution = useMemo(() => buildPnlDistribution(scoped, 8), [scoped]);
  const rolling = useMemo(() => buildRollingMetrics(scoped, 10), [scoped]);
  const byWeekday = useMemo(() => buildByWeekday(scoped), [scoped]);
  const byHour = useMemo(() => buildByHour(scoped), [scoped]);
  const bySession = useMemo(() => buildBySession(scoped), [scoped]);
  const days = useMemo(() => bestWorstDay(scoped), [scoped]);
  const insights = useMemo(
    () => generateCoachingInsights({ stats, byCoin, byWeekday, byHour, days }),
    [stats, byCoin, byWeekday, byHour, days],
  );

  const periodLabel = PERIODS.find((p) => p.id === period)?.label || '';
  const winData = [
    { name: 'Wins', value: stats.wins, color: '#22c55e' },
    { name: 'Losses', value: stats.losses, color: '#ef4444' },
  ];

  const handleExportExcel = () => {
    downloadTradeAnalysisExcel({
      periodLabel,
      symbolFilter,
      stats,
      days,
      trades: scoped,
      byCoin,
      series,
      byWeekday,
      byHour,
    });
  };

  return (
    <div className="max-w-screen-2xl mx-auto px-3 sm:px-6 lg:px-8 py-5 space-y-5">
      {/* ═══ Top Bar & Controls ═══════════════════════════════════════════════ */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            Reports
          </h1>
          <p className="text-xs sm:text-sm text-gray-400 mt-0.5">
            Real net exit PnL (after fees) · {periodLabel} window · {scoped.length} trades
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Period Selector */}
          <div className="flex gap-1 bg-gray-900/80 border border-gray-700 rounded-xl p-1">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                onClick={() => setPeriod(p.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  period === p.id ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Symbol Filter */}
          <select
            value={symbolFilter}
            onChange={(e) => setSymbolFilter(e.target.value)}
            aria-label="Filter by symbol"
            className="bg-gray-900/80 border border-gray-700 rounded-xl px-3 py-1.5 text-xs font-medium text-gray-200 focus:outline-none focus:border-blue-500"
          >
            {availableSymbols.map((s) => (
              <option key={s} value={s}>
                {s === 'ALL' ? 'All Symbols' : s}
              </option>
            ))}
          </select>

          {/* Excel Export */}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={scoped.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white transition-colors shadow"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            Export Excel (.xlsx)
          </button>

          {/* Refresh */}
          <button
            onClick={refetch}
            disabled={loading}
            className="p-2 bg-gray-900/80 hover:bg-gray-800 border border-gray-700 disabled:opacity-50 rounded-xl transition-colors"
            title="Refresh"
          >
            <svg className={`w-4 h-4 text-white ${loading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-red-400 text-sm">
          Error: {error}
        </div>
      )}

      {/* ═══ Navigation Tabs ══════════════════════════════════════════════════ */}
      <div className="flex gap-1.5 overflow-x-auto bg-gray-900/70 border border-gray-700/70 rounded-xl p-1.5">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            onClick={() => setView(v.id)}
            className={`whitespace-nowrap px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
              view === v.id ? 'bg-blue-600 text-white shadow' : 'text-gray-400 hover:text-white hover:bg-gray-800'
            }`}
          >
            {v.label}
          </button>
        ))}
      </div>

      {loading && !loaded ? (
        <div className="flex justify-center py-16">
          <div className="w-10 h-10 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : scoped.length === 0 ? (
        <div className="bg-gray-900/80 rounded-2xl border border-gray-700 p-10 text-center text-gray-500">
          No closed trades in the {periodLabel} window{symbolFilter !== 'ALL' ? ` for ${symbolFilter}` : ''}.
        </div>
      ) : (
        <>
          {/* ═══ 6-Card Executive KPI Strip ═══════════════════════════════════ */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <StatCard
              label="Net Exit PnL"
              value={`${stats.net >= 0 ? '+' : ''}${formatCurrency(stats.net)}`}
              color={stats.net >= 0 ? 'text-green-400' : 'text-red-400'}
              sub={`Gross ${formatCurrency(stats.grossTotal)}`}
            />
            <StatCard
              label="Win Rate"
              value={`${stats.winRate.toFixed(1)}%`}
              color="text-blue-400"
              sub={`${stats.wins}W / ${stats.losses}L (${stats.count})`}
            />
            <StatCard
              label="Profit Factor"
              value={stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2)}
              color="text-purple-400"
              sub={`Payoff ${stats.payoffRatio === Infinity ? '∞' : stats.payoffRatio.toFixed(2)}x`}
            />
            <StatCard
              label="Expectancy"
              value={`${stats.expectancy >= 0 ? '+' : ''}${formatCurrency(stats.expectancy)}`}
              color={stats.expectancy >= 0 ? 'text-emerald-400' : 'text-red-400'}
              sub={`Avg ${formatCurrency(stats.avgTrade)} / trade`}
            />
            <StatCard
              label="Max Drawdown"
              value={`-${formatCurrency(stats.maxDrawdown)}`}
              color="text-orange-400"
              sub={`Recovery ${stats.recoveryFactor === Infinity ? '∞' : stats.recoveryFactor.toFixed(2)}x`}
            />
            <StatCard
              label="Exit Fees Paid"
              value={formatCurrency(stats.commissionTotal)}
              color="text-yellow-400"
              sub={`Fee drag ${stats.feeDragPct.toFixed(1)}%`}
            />
          </div>

          {/* ── OVERVIEW ───────────────────────────────────────────────────── */}
          {view === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Cumulative Equity Curve */}
                <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4">
                  <h3 className="text-sm font-semibold text-white mb-3">Cumulative Net Equity</h3>
                  <ResponsiveContainer width="100%" height={240}>
                    <AreaChart data={series} margin={{ top: 5, right: 8, left: -10, bottom: 0 }}>
                      <defs>
                        <linearGradient id="pnlFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.45} />
                          <stop offset="100%" stopColor="#3b82f6" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                      <XAxis dataKey="label" tick={{ fill: '#9ca3af', fontSize: 11 }} minTickGap={20} />
                      <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} width={52} />
                      <Tooltip content={<ChartTooltip />} />
                      <ReferenceLine y={0} stroke="#6b7280" />
                      <Area type="monotone" dataKey="cumulative" name="Equity" stroke="#3b82f6" strokeWidth={2} fill="url(#pnlFill)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                {/* Underwater Drawdown */}
                <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4">
                  <h3 className="text-sm font-semibold text-white mb-3">Underwater Drawdown</h3>
                  <ResponsiveContainer width="100%" height={240}>
                    <AreaChart data={series} margin={{ top: 5, right: 8, left: -10, bottom: 0 }}>
                      <defs>
                        <linearGradient id="ddFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#ef4444" stopOpacity={0.05} />
                          <stop offset="100%" stopColor="#ef4444" stopOpacity={0.45} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                      <XAxis dataKey="label" tick={{ fill: '#9ca3af', fontSize: 11 }} minTickGap={20} />
                      <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} width={52} />
                      <Tooltip content={<ChartTooltip />} />
                      <ReferenceLine y={0} stroke="#6b7280" />
                      <Area type="monotone" dataKey="drawdown" name="Drawdown" stroke="#ef4444" strokeWidth={2} fill="url(#ddFill)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Per-bucket PnL bars */}
                <div className="lg:col-span-2 bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4">
                  <h3 className="text-sm font-semibold text-white mb-3">
                    Net PnL per {period === '1d' ? 'Hour' : 'Day'}
                  </h3>
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={series} margin={{ top: 5, right: 8, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                      <XAxis dataKey="label" tick={{ fill: '#9ca3af', fontSize: 11 }} minTickGap={20} />
                      <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} width={52} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: '#ffffff10' }} />
                      <ReferenceLine y={0} stroke="#6b7280" />
                      <Bar dataKey="pnl" name="Net PnL" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                        {series.map((d, i) => (
                          <Cell key={i} fill={d.pnl >= 0 ? '#22c55e' : '#ef4444'} />
                        ))}
                        <LabelList
                          dataKey="pnl"
                          position="center"
                          angle={-90}
                          fill="#ffffff"
                          fontSize={13}
                          fontWeight={700}
                          zIndex={2000}
                          formatter={formatCurrencyBarLabel}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Win/Loss Donut */}
                <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4 flex flex-col justify-between">
                  <h3 className="text-sm font-semibold text-white mb-2">Win / Loss Split</h3>
                  <ResponsiveContainer width="100%" height={170}>
                    <PieChart>
                      <Pie data={winData} dataKey="value" innerRadius={48} outerRadius={72} paddingAngle={3}>
                        {winData.map((d, i) => (
                          <Cell key={i} fill={d.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-gray-800">
                    <div>
                      <span className="text-gray-400">Avg Win: </span>
                      <span className="text-green-400 font-semibold tabular-nums">+{formatCurrency(stats.avgWin)}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-gray-400">Avg Loss: </span>
                      <span className="text-red-400 font-semibold tabular-nums">{formatCurrency(stats.avgLoss)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Daily Scorecard & Top/Bottom Symbols */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-white">Daily Scorecard</h3>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-2.5 rounded-xl bg-gray-800/60 border border-gray-700/50">
                      <p className="text-gray-400">Best Day</p>
                      <p className="text-green-400 font-bold text-sm tabular-nums mt-0.5">
                        {days.best ? `+${formatCurrency(days.best.pnl)}` : '—'}
                      </p>
                      <p className="text-gray-500 text-[10px] mt-0.5">
                        {days.best ? new Date(days.best.day).toLocaleDateString() : ''}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-gray-800/60 border border-gray-700/50">
                      <p className="text-gray-400">Worst Day</p>
                      <p className="text-red-400 font-bold text-sm tabular-nums mt-0.5">
                        {days.worst ? formatCurrency(days.worst.pnl) : '—'}
                      </p>
                      <p className="text-gray-500 text-[10px] mt-0.5">
                        {days.worst ? new Date(days.worst.day).toLocaleDateString() : ''}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-gray-800/60 border border-gray-700/50">
                      <p className="text-gray-400">Consistency</p>
                      <p className="text-blue-400 font-bold text-sm tabular-nums mt-0.5">
                        {days.tradingDays > 0 ? `${((days.greenDays / days.tradingDays) * 100).toFixed(0)}%` : '0%'}
                      </p>
                      <p className="text-gray-500 text-[10px] mt-0.5">
                        {days.greenDays}G / {days.redDays}R days
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-gray-800/60 border border-gray-700/50">
                      <p className="text-gray-400">Active Streak</p>
                      <p className={`font-bold text-sm tabular-nums mt-0.5 ${stats.currentStreak >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                        {stats.currentStreak > 0 ? `${stats.currentStreak}W` : stats.currentStreak < 0 ? `${Math.abs(stats.currentStreak)}L` : '—'}
                      </p>
                      <p className="text-gray-500 text-[10px] mt-0.5">
                        Max: {stats.maxWinStreak}W / {stats.maxLossStreak}L
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4">
                  <h3 className="text-sm font-semibold text-white mb-3">Top Winning Symbols</h3>
                  <div className="space-y-2.5">
                    {byCoin.filter((c) => c.net > 0).slice(0, 4).map((c) => (
                      <div key={c.symbol} className="flex items-center justify-between text-xs">
                        <div>
                          <span className="text-white font-semibold">{c.symbol}</span>
                          <span className="text-gray-500 ml-2">{c.count} trades · {c.winRate}% WR</span>
                        </div>
                        <span className="text-green-400 font-bold tabular-nums">+{formatCurrency(c.net)}</span>
                      </div>
                    ))}
                    {byCoin.filter((c) => c.net > 0).length === 0 && (
                      <p className="text-xs text-gray-500">No profitable symbols in this window.</p>
                    )}
                  </div>
                </div>

                <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4">
                  <h3 className="text-sm font-semibold text-white mb-3">Biggest Losing Symbols</h3>
                  <div className="space-y-2.5">
                    {[...byCoin].filter((c) => c.net < 0).sort((a, b) => a.net - b.net).slice(0, 4).map((c) => (
                      <div key={c.symbol} className="flex items-center justify-between text-xs">
                        <div>
                          <span className="text-white font-semibold">{c.symbol}</span>
                          <span className="text-gray-500 ml-2">{c.count} trades · {c.winRate}% WR</span>
                        </div>
                        <span className="text-red-400 font-bold tabular-nums">{formatCurrency(c.net)}</span>
                      </div>
                    ))}
                    {byCoin.filter((c) => c.net < 0).length === 0 && (
                      <p className="text-xs text-gray-500">No losing symbols in this window.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── PRO INSIGHTS ───────────────────────────────────────────────── */}
          {view === 'insights' && (
            <div className="space-y-5">
              {/* Top Distribution & Time Charts (2-column layout) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* PnL Distribution Histogram */}
                <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4">
                  <h3 className="text-sm font-semibold text-white mb-3">Trade PnL Distribution</h3>
                  <ResponsiveContainer width="100%" height={210}>
                    <BarChart data={distribution} margin={{ top: 5, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                      <XAxis dataKey="range" tick={{ fill: '#9ca3af', fontSize: 10 }} />
                      <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} allowDecimals={false} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: '#ffffff10' }} />
                      <Bar dataKey="count" name="Trades" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                        {distribution.map((d, i) => (
                          <Cell key={i} fill={d.isPositive ? '#22c55e' : '#ef4444'} />
                        ))}
                        <LabelList
                          dataKey="count"
                          position="center"
                          angle={-90}
                          fill="#ffffff"
                          fontSize={13}
                          fontWeight={700}
                          zIndex={2000}
                          formatter={formatCountBarLabel}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Weekday PnL */}
                <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4">
                  <h3 className="text-sm font-semibold text-white mb-3">Performance by Weekday</h3>
                  <ResponsiveContainer width="100%" height={210}>
                    <BarChart data={byWeekday} margin={{ top: 5, right: 8, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                      <XAxis dataKey="name" tick={{ fill: '#9ca3af', fontSize: 11 }} />
                      <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} width={52} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: '#ffffff10' }} />
                      <ReferenceLine y={0} stroke="#6b7280" />
                      <Bar dataKey="pnl" name="Net PnL" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                        {byWeekday.map((d, i) => (
                          <Cell key={i} fill={d.pnl >= 0 ? '#22c55e' : '#ef4444'} />
                        ))}
                        <LabelList
                          dataKey="pnl"
                          position="center"
                          angle={-90}
                          fill="#ffffff"
                          fontSize={13}
                          fontWeight={700}
                          zIndex={2000}
                          formatter={formatCurrencyBarLabel}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Hour of Day PnL + Time Session Break */}
                <div className="lg:col-span-2 bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                    <h3 className="text-sm font-semibold text-white">Performance by Hour of Day &amp; Session Break</h3>
                    <span className="text-[11px] text-gray-400">
                      Local time · Hover any bar for date, time &amp; session details
                    </span>
                  </div>
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={byHour} margin={{ top: 5, right: 8, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                      <XAxis dataKey="label" tick={{ fill: '#9ca3af', fontSize: 10 }} interval={0} />
                      <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} width={52} />
                      <Tooltip content={<HourTooltip />} cursor={{ fill: '#ffffff10' }} />
                      <ReferenceLine y={0} stroke="#6b7280" />
                      <Bar dataKey="pnl" name="Net PnL" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                        {byHour.map((d, i) => (
                          <Cell key={i} fill={d.pnl >= 0 ? '#22c55e' : '#ef4444'} />
                        ))}
                        <LabelList
                          dataKey="pnl"
                          position="center"
                          angle={-90}
                          fill="#ffffff"
                          fontSize={13}
                          fontWeight={700}
                          zIndex={2000}
                          formatter={formatCurrencyBarLabel}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>

                  {/* 4 Time Session Breakdown Cards */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-gray-800">
                    {bySession.map((s) => (
                      <div key={s.id} className="rounded-xl bg-gray-800/50 border border-gray-700/50 p-3">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-white">{s.name}</span>
                          <span className="text-[10px] text-gray-400 tabular-nums">{s.window}</span>
                        </div>
                        <p className={`text-base font-bold tabular-nums mt-1 ${s.pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {s.pnl >= 0 ? '+' : ''}{formatCurrency(s.pnl)}
                        </p>
                        <div className="flex items-center justify-between text-[11px] text-gray-400 mt-1 tabular-nums">
                          <span>{s.count} trades · {s.winRate}% WR</span>
                        </div>
                        <p className="text-[10px] text-gray-500 mt-0.5 truncate">{s.dateSpan}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
                <StatCard
                  label="Sharpe Ratio"
                  value={stats.sharpeRatio.toFixed(2)}
                  color={stats.sharpeRatio >= 1 ? 'text-green-400' : 'text-blue-400'}
                  sub="Per-trade risk-adjusted"
                />
                <StatCard
                  label="Sortino Ratio"
                  value={stats.sortinoRatio === Infinity ? '∞' : stats.sortinoRatio.toFixed(2)}
                  color="text-cyan-400"
                  sub="Downside-risk adjusted"
                />
                <StatCard
                  label="Half-Kelly Risk"
                  value={`${stats.halfKellyPct}%`}
                  color="text-emerald-400"
                  sub={`Full Kelly ${stats.kellyPct}%`}
                />
                <StatCard
                  label="Win / Loss Streaks"
                  value={`${stats.maxWinStreak}W / ${stats.maxLossStreak}L`}
                  color="text-purple-400"
                  sub={`Active: ${stats.currentStreak > 0 ? `${stats.currentStreak}W` : stats.currentStreak < 0 ? `${Math.abs(stats.currentStreak)}L` : '—'}`}
                />
                <StatCard
                  label="Best Trade"
                  value={stats.best ? `+${formatCurrency(stats.best.income)}` : '—'}
                  color="text-green-400"
                  sub={stats.best ? stats.best.symbol : ''}
                />
                <StatCard
                  label="Worst Trade"
                  value={stats.worst ? formatCurrency(stats.worst.income) : '—'}
                  color="text-red-400"
                  sub={stats.worst ? stats.worst.symbol : ''}
                />
              </div>

              {/* Rolling 10-Trade Win Rate & Expectancy */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4">
                  <h3 className="text-sm font-semibold text-white mb-3">Rolling 10-Trade Win Rate (%)</h3>
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={rolling} margin={{ top: 5, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                      <XAxis dataKey="trade" tick={{ fill: '#9ca3af', fontSize: 10 }} minTickGap={20} />
                      <YAxis domain={[0, 100]} tick={{ fill: '#9ca3af', fontSize: 11 }} />
                      <Tooltip />
                      <ReferenceLine y={50} stroke="#6b7280" strokeDasharray="3 3" />
                      <Line type="monotone" dataKey="winRate" name="Win Rate %" stroke="#3b82f6" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>

                <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4">
                  <h3 className="text-sm font-semibold text-white mb-3">Rolling 10-Trade Expectancy ($)</h3>
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={rolling} margin={{ top: 5, right: 8, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                      <XAxis dataKey="trade" tick={{ fill: '#9ca3af', fontSize: 10 }} minTickGap={20} />
                      <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} width={52} />
                      <Tooltip content={<ChartTooltip />} />
                      <ReferenceLine y={0} stroke="#6b7280" />
                      <Line type="monotone" dataKey="expectancy" name="Expectancy" stroke="#22c55e" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Coaching Insights */}
              {insights.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {insights.map((ins, idx) => (
                    <div
                      key={idx}
                      className={`rounded-2xl border p-3.5 ${
                        ins.tone === 'positive'
                          ? 'bg-green-500/10 border-green-500/30'
                          : ins.tone === 'warning'
                          ? 'bg-yellow-500/10 border-yellow-500/30'
                          : 'bg-blue-500/10 border-blue-500/30'
                      }`}
                    >
                      <p className={`text-xs font-bold mb-1 ${
                        ins.tone === 'positive' ? 'text-green-300' : ins.tone === 'warning' ? 'text-yellow-300' : 'text-blue-300'
                      }`}>
                        {ins.title}
                      </p>
                      <p className="text-xs text-gray-300 leading-relaxed">{ins.detail}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── BY COIN ────────────────────────────────────────────────────── */}
          {view === 'coins' && (
            <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-800/70 text-gray-400 text-xs uppercase tracking-wider">
                    <tr>
                      <th className="text-left px-4 py-3">Symbol</th>
                      <th className="text-right px-4 py-3">Trades</th>
                      <th className="text-right px-4 py-3">Win Rate</th>
                      <th className="text-right px-4 py-3">Gross PnL</th>
                      <th className="text-right px-4 py-3">Exit Fees</th>
                      <th className="text-right px-4 py-3">Net PnL</th>
                      <th className="text-right px-4 py-3">Avg Trade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800">
                    {byCoin.map((c) => (
                      <tr key={c.symbol} className="hover:bg-gray-800/40">
                        <td className="px-4 py-3 font-semibold text-white">{c.symbol}</td>
                        <td className="px-4 py-3 text-right text-gray-300 tabular-nums">{c.count}</td>
                        <td className="px-4 py-3 text-right text-blue-400 tabular-nums">{c.winRate}%</td>
                        <td className="px-4 py-3 text-right text-gray-300 tabular-nums">{formatCurrency(c.gross)}</td>
                        <td className="px-4 py-3 text-right text-yellow-400 tabular-nums">{formatCurrency(c.commission)}</td>
                        <td className={`px-4 py-3 text-right font-semibold tabular-nums ${c.net >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {c.net >= 0 ? '+' : ''}{formatCurrency(c.net)}
                        </td>
                        <td className={`px-4 py-3 text-right tabular-nums ${c.avgTrade >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {c.avgTrade >= 0 ? '+' : ''}{formatCurrency(c.avgTrade)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── TRADE LOG ──────────────────────────────────────────────────── */}
          {view === 'log' && (
            <div className="bg-gray-900/80 rounded-2xl border border-gray-700/60 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-gray-800 text-gray-400 text-xs uppercase tracking-wider">
                    <tr>
                      <th className="text-left px-4 py-3">Time</th>
                      <th className="text-left px-4 py-3">Symbol</th>
                      <th className="text-right px-4 py-3">Fills</th>
                      <th className="text-right px-4 py-3">Gross PnL</th>
                      <th className="text-right px-4 py-3">Exit Fee</th>
                      <th className="text-right px-4 py-3">Net Exit PnL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800">
                    {scoped.map((t) => {
                      const net = Number(t.income) || 0;
                      const gross = Number(t.grossIncome ?? t.income) || 0;
                      const fee = Number(t.commission) || 0;
                      return (
                        <tr key={t.id} className="hover:bg-gray-800/40">
                          <td className="px-4 py-2.5 text-gray-400 text-xs whitespace-nowrap">{fmtDate(t.timestamp)}</td>
                          <td className="px-4 py-2.5 font-semibold text-white">{t.symbol}</td>
                          <td className="px-4 py-2.5 text-right text-gray-400 tabular-nums">{t.fills || 1}</td>
                          <td className="px-4 py-2.5 text-right text-gray-300 tabular-nums">{formatCurrency(gross)}</td>
                          <td className="px-4 py-2.5 text-right text-yellow-400 tabular-nums">{formatCurrency(fee)}</td>
                          <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${net >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                            {net >= 0 ? '+' : ''}{formatCurrency(net)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
