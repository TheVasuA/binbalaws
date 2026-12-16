'use client';

import * as XLSX from 'xlsx';

function fitColumns(rows) {
  if (!rows || rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((k) => {
    const maxLen = Math.max(
      k.length,
      ...rows.map((r) => String(r[k] ?? '').length),
    );
    return { wch: Math.min(Math.max(maxLen + 3, 10), 36) };
  });
}

function appendSheet(wb, name, rows) {
  const safeRows = rows && rows.length > 0 ? rows : [{ Info: 'No data' }];
  const ws = XLSX.utils.json_to_sheet(safeRows);
  ws['!cols'] = fitColumns(safeRows);
  XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
}

export function downloadTradeAnalysisExcel({
  periodLabel,
  symbolFilter,
  stats,
  days,
  trades,
  byCoin,
  series,
  byWeekday,
  byHour,
}) {
  const wb = XLSX.utils.book_new();

  // 1. Executive Summary
  const summaryRows = [
    { Metric: 'Report Period', Value: periodLabel },
    { Metric: 'Symbol Filter', Value: symbolFilter === 'ALL' ? 'All Symbols' : symbolFilter },
    { Metric: 'Generated At', Value: new Date().toISOString() },
    { Metric: 'Total Trades', Value: stats.count },
    { Metric: 'Wins / Losses', Value: `${stats.wins} / ${stats.losses}` },
    { Metric: 'Win Rate (%)', Value: Number(stats.winRate.toFixed(2)) },
    { Metric: 'Gross PnL ($)', Value: stats.grossTotal },
    { Metric: 'Exit Fees ($)', Value: stats.commissionTotal },
    { Metric: 'Net PnL ($)', Value: Number(stats.net.toFixed(2)) },
    { Metric: 'Fee Drag (%)', Value: stats.feeDragPct },
    { Metric: 'Avg Trade ($)', Value: stats.avgTrade },
    { Metric: 'Avg Win ($)', Value: Number(stats.avgWin.toFixed(2)) },
    { Metric: 'Avg Loss ($)', Value: Number(stats.avgLoss.toFixed(2)) },
    { Metric: 'Expectancy / Trade ($)', Value: Number(stats.expectancy.toFixed(2)) },
    { Metric: 'Profit Factor', Value: stats.profitFactor === Infinity ? 'Infinity' : Number(stats.profitFactor.toFixed(2)) },
    { Metric: 'Payoff Ratio', Value: stats.payoffRatio === Infinity ? 'Infinity' : Number(stats.payoffRatio.toFixed(2)) },
    { Metric: 'Max Drawdown ($)', Value: stats.maxDrawdown },
    { Metric: 'Recovery Factor', Value: stats.recoveryFactor === Infinity ? 'Infinity' : Number(stats.recoveryFactor.toFixed(2)) },
    { Metric: 'Sharpe Ratio (Per Trade)', Value: stats.sharpeRatio },
    { Metric: 'Sortino Ratio (Per Trade)', Value: stats.sortinoRatio === Infinity ? 'Infinity' : stats.sortinoRatio },
    { Metric: 'Max Win Streak', Value: stats.maxWinStreak },
    { Metric: 'Max Loss Streak', Value: stats.maxLossStreak },
    { Metric: 'Green / Red Days', Value: `${days.greenDays} / ${days.redDays}` },
  ];
  appendSheet(wb, 'Summary', summaryRows);

  // 2. Trade Log
  const logRows = (trades || []).map((t) => ({
    DateTime: t.datetime || new Date(t.timestamp).toISOString(),
    Symbol: t.symbol,
    Fills: t.fills || 1,
    'Gross PnL ($)': Number((t.grossIncome ?? t.income ?? 0).toFixed(4)),
    'Exit Fee ($)': Number((t.commission ?? 0).toFixed(4)),
    'Net PnL ($)': Number((t.income ?? 0).toFixed(4)),
    Result: (Number(t.income) || 0) >= 0 ? 'WIN' : 'LOSS',
  }));
  appendSheet(wb, 'Trade Log', logRows);

  // 3. By Coin
  const coinRows = (byCoin || []).map((c) => ({
    Symbol: c.symbol,
    Trades: c.count,
    Wins: c.wins,
    'Win Rate (%)': c.winRate,
    'Gross PnL ($)': c.gross,
    'Exit Fees ($)': c.commission,
    'Net PnL ($)': c.net,
    'Avg Trade ($)': c.avgTrade,
  }));
  appendSheet(wb, 'By Coin', coinRows);

  // 4. Daily / Equity Curve
  const equityRows = (series || []).map((s) => ({
    Period: s.label,
    Trades: s.count,
    'Period PnL ($)': s.pnl,
    'Cumulative Equity ($)': s.cumulative,
    'Drawdown ($)': s.drawdown ?? 0,
  }));
  appendSheet(wb, 'Equity Curve', equityRows);

  // 5. Weekday & Hour
  const timeRows = [
    ...(byWeekday || []).map((w) => ({
      Type: 'Weekday',
      Bucket: w.name,
      Trades: w.count,
      'Win Rate (%)': w.winRate,
      'Net PnL ($)': w.pnl,
    })),
    ...(byHour || [])
      .filter((h) => h.count > 0)
      .map((h) => ({
        Type: 'Hour',
        Bucket: `${h.label}:00`,
        Trades: h.count,
        'Win Rate (%)': '-',
        'Net PnL ($)': h.pnl,
      })),
  ];
  appendSheet(wb, 'Time Analysis', timeRows);

  const dateTag = new Date().toISOString().slice(0, 10);
  const symTag = symbolFilter === 'ALL' ? 'all' : symbolFilter.toLowerCase();
  XLSX.writeFile(wb, `binance-trade-analysis-${symTag}-${dateTag}.xlsx`);
}
