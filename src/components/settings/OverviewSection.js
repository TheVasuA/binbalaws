'use client';

import { formatCurrency } from '@/lib/utils';
import { SectionHeader } from './SettingsControls';

function formatDuration(ms) {
  if (!ms || ms <= 0) return '00:00:00';
  const totalSec = Math.ceil(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const hms = [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
  return days > 0 ? `${days}d ${hms}` : hms;
}

export default function OverviewSection({
  account,
  positions,
  spotTotal,
  form,
  isTestnet,
  banUntil = 0,
  banRemainingMs = 0,
  onNavigate,
}) {
  const wallet = account?.totalWalletBalance || 0;
  const openPositions = positions?.length || 0;
  const highLevCount = (positions || []).filter(
    (p) => (p.leverage || 0) >= (Number(form.maxLeverageWarn) || 20),
  ).length;
  const riskPerTradeUsd = wallet * ((Number(form.riskPerTradePercent) || 0) / 100);
  const goalTarget = Number(form.goalTarget) || 0;
  const goalPct = goalTarget > 0 ? Math.min(100, Math.round((wallet / goalTarget) * 100)) : 0;

  return (
    <div className="space-y-5">
      {/* Live Account Cards */}
      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6">
        <SectionHeader
          title="Account & Connection Overview"
          description="Live snapshot of your Binance Futures & Spot balances, connection status, and active risk posture."
          badge={
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium border ${
                isTestnet
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : 'border-blue-500/40 bg-blue-500/10 text-blue-300'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${account ? 'bg-emerald-400 animate-pulse' : 'bg-gray-400'}`} />
              {isTestnet ? 'Testnet' : 'Mainnet Live'}
            </span>
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-gray-700/80 bg-gray-900/60 p-4">
            <p className="text-xs text-gray-400 mb-1">Futures Wallet</p>
            <p className="text-xl font-bold text-white tabular-nums">{formatCurrency(wallet)}</p>
            <p className="text-[11px] text-emerald-400 mt-1">
              {account ? 'Stream connected' : 'Connecting…'}
            </p>
          </div>

          <div className="rounded-xl border border-gray-700/80 bg-gray-900/60 p-4">
            <p className="text-xs text-gray-400 mb-1">Spot Balance</p>
            <p className="text-xl font-bold text-emerald-300 tabular-nums">
              {spotTotal === null ? '…' : formatCurrency(spotTotal)}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">Total spot valuation</p>
          </div>

          <div className="rounded-xl border border-gray-700/80 bg-gray-900/60 p-4">
            <p className="text-xs text-gray-400 mb-1">Open Positions</p>
            <p className="text-xl font-bold text-white tabular-nums">{openPositions}</p>
            <p className="text-[11px] mt-1">
              {highLevCount > 0 ? (
                <span className="text-red-400 font-medium">{highLevCount} high-leverage</span>
              ) : (
                <span className="text-gray-500">Max limit: {form.maxOpenPositions || 5}</span>
              )}
            </p>
          </div>

          <div className="rounded-xl border border-gray-700/80 bg-gray-900/60 p-4">
            <p className="text-xs text-gray-400 mb-1">Risk / Trade</p>
            <p className="text-xl font-bold text-red-300 tabular-nums">{formatCurrency(riskPerTradeUsd)}</p>
            <p className="text-[11px] text-gray-500 mt-1">
              {form.riskPerTradePercent || 0}% of wallet
            </p>
          </div>
        </div>

        {/* Binance IP Ban / Rate-Limit Remaining Time */}
        <div
          className={`mt-4 rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
            banRemainingMs > 0
              ? 'border-red-500/40 bg-red-500/10'
              : 'border-emerald-500/30 bg-emerald-500/5'
          }`}
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-300">
              Binance API Rate-Limit / Ban Status
            </p>
            <p className="text-xs text-gray-400 mt-0.5">
              {banRemainingMs > 0
                ? `REST calls paused until ${new Date(banUntil).toLocaleString(undefined, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    timeZoneName: 'short',
                  })} (local time, serving cached data).`
                : 'No active Binance IP ban or rate-limit cooldown.'}
            </p>
          </div>
          <div className="text-right">
            <span className="block text-[10px] uppercase tracking-wider text-gray-400">
              Banned Remaining Time
            </span>
            <span
              className={`text-lg font-bold tabular-nums ${
                banRemainingMs > 0 ? 'text-red-300' : 'text-emerald-300'
              }`}
            >
              {banRemainingMs > 0 ? formatDuration(banRemainingMs) : '00:00:00 (Clear)'}
            </span>
          </div>
        </div>
      </section>

      {/* Active Guardrails Summary + Quick Jump */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-white">Goal Progress</h3>
              <span className="text-xs font-semibold text-emerald-400 tabular-nums">{goalPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-gray-900 overflow-hidden mb-3">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-500"
                style={{ width: `${goalPct}%` }}
              />
            </div>
            <p className="text-xs text-gray-400">
              Target <span className="text-gray-200 font-medium">{formatCurrency(goalTarget)}</span> · compounding{' '}
              <span className="text-blue-300 font-medium">{form.compoundPercent || 0}%</span> per trade
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('trading')}
            className="mt-4 self-start text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors"
          >
            Edit trading &amp; goal settings →
          </button>
        </div>

        <div className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white mb-2">Active Risk Guardrails</h3>
            <div className="space-y-1.5 text-xs text-gray-400">
              <p className="flex justify-between">
                <span>Daily loss breaker</span>
                <span className="text-gray-200 font-medium">{form.dailyLossLimitPercent || 0}% of margin</span>
              </p>
              <p className="flex justify-between">
                <span>Base balance floor</span>
                <span className="text-gray-200 font-medium">
                  {Number(form.baseBalance) > 0 ? formatCurrency(Number(form.baseBalance)) : 'Disabled'}
                </span>
              </p>
              <p className="flex justify-between">
                <span>Auto-close on breaker</span>
                <span className={Number(form.autoCloseOnBreaker) === 1 ? 'text-red-400 font-medium' : 'text-gray-500'}>
                  {Number(form.autoCloseOnBreaker) === 1 ? 'Enabled' : 'Off'}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('risk')}
            className="mt-4 self-start text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors"
          >
            Manage risk &amp; protection →
          </button>
        </div>
      </div>
    </div>
  );
}
