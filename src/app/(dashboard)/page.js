'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { formatCurrency } from '@/lib/utils';
import { useBackendFuturesStream } from '@/lib/backendWS';
import { usePortfolioSettings } from '@/lib/settings';
import { useNotify } from '@/lib/notify';
import { setAlarmTone } from '@/lib/notify';
import { calculateFuturesRiskMetrics } from '@/lib/risk';
import LoadingSpinner from '@/components/LoadingSpinner';
import FuturesPositions from '@/components/FuturesPositions';
import FuturesRiskMetrics from '@/components/FuturesRiskMetrics';
import PositionCharts from '@/components/PositionCharts';

export default function FuturesPage() {
  const [displayError, setDisplayError] = useState(null);

  // ── Live prices for open position coins only + 5m snapshot / 60s fallback ──
  const {
    account: futuresAccount,
    positions: futuresPositions,
    openOrders,
    wsConnected,
    error: wsError,
    refetch: refetchPositions,
    loaded,
    dailyPnl,
  } = useBackendFuturesStream();

  const { settings } = usePortfolioSettings();

  const mergedAccount = futuresAccount;
  const loading = !loaded;
  const hasData = !!futuresAccount;

  // Danger badge when open positions exceed the configured maximum.
  const openPositionCount = futuresPositions?.length || 0;
  const maxOpenPositions = Number(settings?.maxOpenPositions) || 3;
  const positionsOverLimit = openPositionCount > maxOpenPositions;

  // Daily loss circuit breaker status — limit is a % of WALLET balance.
  const dailyLossLimitPercent = Number(settings?.dailyLossLimitPercent) || 10;
  const walletBalance = Number(mergedAccount?.totalWalletBalance) || 0;
  const dailyLossLimitUsd = walletBalance * (dailyLossLimitPercent / 100);
  const todayRealized = Number(dailyPnl?.realizedPnl) || 0;
  // Live unrealized moves every price tick; combined = live "today" PnL.
  const liveUnrealized = Number(mergedAccount?.totalUnrealizedProfit) || 0;
  const todayNet = todayRealized + liveUnrealized;

  // Loss bar reflects the LIVE net drawdown (realized + unrealized) so it moves.
  const todayLoss = Math.max(0, -todayNet);
  // Breaker fires on REALIZED loss only (server enforces on realized), so a
  // floating drawdown that can still recover won't hard-block orders.
  const realizedLoss = Math.max(0, -todayRealized);
  const breakerTripped = dailyLossLimitUsd > 0 && realizedLoss >= dailyLossLimitUsd;
  const breakerNear = !breakerTripped && dailyLossLimitUsd > 0 && realizedLoss >= dailyLossLimitUsd * 0.7;

  // Alarm level: fires the beep when today's loss reaches the configured % of
  // wallet balance (an early warning ahead of the hard block).
  const alarmLossPercent = Number(settings?.alarmLossPercent) || 8;
  const alarmLossUsd = walletBalance * (alarmLossPercent / 100);
  const lossPercentOfMargin = walletBalance > 0 ? (realizedLoss / walletBalance) * 100 : 0;

  // ── Base balance protection (overall portfolio floor) ─────────────────────
  // The base balance is a rising floor that ratchets up with each day's profit
  // (see baseBalanceProfitPercent). When the OVERALL portfolio — wallet balance
  // plus live unrealized PnL (total equity) — drops to this floor, every running
  // order is force-exited with no exceptions (including 20x+ positions), because
  // this is the last line of defence for locked-in capital.
  const baseBalance = Number(settings?.baseBalance) || 0;
  const baseBalanceAlarmPercent = Number(settings?.baseBalanceAlarmPercent) || 0;
  const baseBalanceAutoClose = Number(settings?.baseBalanceAutoClose) === 1;
  // Continuous-alarm preferences from settings.
  const continuousAlarmEnabled = Number(settings?.continuousAlarmEnabled) !== 0; // default on
  const continuousAlarmMinutes = Number(settings?.continuousAlarmMinutes) > 0 ? Number(settings?.continuousAlarmMinutes) : 15;
  const alarmTone = settings?.alarmTone || 'classic';
  // "Overall portfolio" = total equity (wallet + unrealized PnL).
  const overallBalance = Number(mergedAccount?.totalMarginBalance) || 0;
  // Reached the floor: overall equity at or below the base balance.
  const baseBalanceReached = baseBalance > 0 && overallBalance <= baseBalance;
  // Early warning: equity sits within alarmPercent% above the floor.
  const baseBalanceAlarmUsd = baseBalance > 0 ? baseBalance * (1 + baseBalanceAlarmPercent / 100) : 0;
  const baseBalanceNear =
    baseBalance > 0 && overallBalance > baseBalance && overallBalance <= baseBalanceAlarmUsd;

  // Today's target from the compound rule: aim for compoundPercent% of wallet.
  // Progress uses the live net PnL (realized + unrealized) so it moves.
  const compoundPercent = Number(settings?.compoundPercent) || 2;
  const todayTargetUsd = walletBalance * (compoundPercent / 100);
  const todayProfit = Math.max(0, todayNet); // for the target bar (>=0)

  // ── Notifications ──────────────────────────────────────────────────────────
  const { notify, startAlarm, stopAlarm } = useNotify();

  // Keep the alarm engine's selected tone in sync with the saved setting.
  useEffect(() => { setAlarmTone(alarmTone); }, [alarmTone]);
  const notifiedRef = useRef({
    alarm: false,
    breaker: false,
    posLimit: false,
    wsDown: false,
    autoClosed: false,
    baseAlarm: false,
    baseClosed: false,
    baseFloorAlarm: false,
  });

  const autoCloseOnBreaker = Number(settings?.autoCloseOnBreaker) === 1;

  // 8% daily-loss alarm (beep + danger toast). Fires once per crossing.
  useEffect(() => {
    if (walletBalance <= 0) return;
    if (realizedLoss >= alarmLossUsd && !notifiedRef.current.alarm) {
      notifiedRef.current.alarm = true;
      notify({
        level: 'danger',
        beep: true,
        sticky: true,
        title: `⚠ Daily loss alarm — ${lossPercentOfMargin.toFixed(1)}% of wallet`,
        message: `Today's realized loss is ${formatCurrency(realizedLoss)}. Hard block at ${dailyLossLimitPercent}% (${formatCurrency(dailyLossLimitUsd)}).`,
      });
    }
    // Reset the alarm latch if loss recovers back under ~85% of the alarm level.
    if (realizedLoss < alarmLossUsd * 0.85 && notifiedRef.current.alarm) {
      notifiedRef.current.alarm = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realizedLoss, alarmLossUsd, walletBalance]);

  // Circuit breaker tripped (10%): louder danger toast, once.
  useEffect(() => {
    if (breakerTripped && !notifiedRef.current.breaker) {
      notifiedRef.current.breaker = true;
      notify({
        level: 'danger',
        beep: true,
        sticky: true,
        title: '🛑 Circuit breaker tripped — orders blocked',
        message: `Daily realized loss ${formatCurrency(realizedLoss)} reached the ${dailyLossLimitPercent}% limit. New orders under 20x are blocked until tomorrow.`,
      });
    }
    if (!breakerTripped && notifiedRef.current.breaker) {
      notifiedRef.current.breaker = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [breakerTripped]);

  // Auto-close all positions (except >=20x) when the breaker trips, if enabled.
  useEffect(() => {
    if (!autoCloseOnBreaker) return;
    if (breakerTripped && !notifiedRef.current.autoClosed) {
      notifiedRef.current.autoClosed = true;
      (async () => {
        try {
          const res = await fetch('/api/futures', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'closeAll' }),
          });
          const json = await res.json();
          const { closed = 0, skipped = 0, failed = 0 } = json?.data || {};
          notify({
            level: failed > 0 ? 'warning' : 'danger',
            beep: true,
            sticky: true,
            title: '🛑 Auto-close triggered (daily loss limit)',
            message: `Closed ${closed} · skipped ${skipped} (20x+)${failed ? ` · failed ${failed}` : ''}`,
          });
          refetchPositions();
        } catch (err) {
          notify({ level: 'danger', beep: true, title: 'Auto-close failed', message: err.message });
        }
      })();
    }
    if (!breakerTripped && notifiedRef.current.autoClosed) {
      notifiedRef.current.autoClosed = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [breakerTripped, autoCloseOnBreaker]);

  // Base balance alarm: when overall equity enters the zone within
  // baseBalanceAlarmPercent% ABOVE the base balance (e.g. base 600 + 10% = 660),
  // raise a sticky warning and sound a repeating alarm for 15 minutes.
  useEffect(() => {
    if (baseBalance <= 0) return;
    if (baseBalanceNear && !notifiedRef.current.baseAlarm) {
      notifiedRef.current.baseAlarm = true;
      // Sticky toast (the beep comes from the repeating alarm, not the toast).
      notify({
        level: 'warning',
        sticky: true,
        title: `⚠ Approaching base balance floor — ${formatCurrency(baseBalance)}`,
        message: `Overall balance ${formatCurrency(overallBalance)} is within ${baseBalanceAlarmPercent}% of base (alarm at ${formatCurrency(baseBalanceAlarmUsd)}). Positions will be force-closed on contact. Alarm will sound for 15 min.`,
      });
      // Repeating alarm sound for 15 minutes (if enabled in settings).
      if (continuousAlarmEnabled) startAlarm({ durationMs: continuousAlarmMinutes * 60 * 1000, everyMs: 3000, toneId: alarmTone });
    }
    // Re-arm + silence once equity climbs back ~15% past the alarm level.
    if (!baseBalanceNear && overallBalance > baseBalanceAlarmUsd * 1.15 && notifiedRef.current.baseAlarm) {
      notifiedRef.current.baseAlarm = false;
      stopAlarm();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseBalanceNear, baseBalance, overallBalance, baseBalanceAlarmUsd, baseBalanceAlarmPercent]);

  // Base balance FLOOR alarm: the moment overall equity is AT or BELOW the base
  // balance, sound the repeating 15-min alarm — regardless of whether auto-close
  // is on. This also re-fires whenever a NEW position is opened while still at
  // the floor (the latch re-arms when nothing is open), so reopening below the
  // base balance always alarms. Works even if auto-close force-exits instantly.
  useEffect(() => {
    if (baseBalance <= 0) return;

    // Nothing open → re-arm so the next position opened at the floor alarms again.
    if (openPositionCount === 0) {
      if (notifiedRef.current.baseFloorAlarm) {
        notifiedRef.current.baseFloorAlarm = false;
        stopAlarm();
      }
      return;
    }

    if (baseBalanceReached && !notifiedRef.current.baseFloorAlarm) {
      notifiedRef.current.baseFloorAlarm = true;
      notify({
        level: 'danger',
        sticky: true,
        title: `🛑 Base balance reached — ${formatCurrency(baseBalance)}`,
        message: `Overall balance ${formatCurrency(overallBalance)} is at/below the base floor with ${openPositionCount} position${openPositionCount === 1 ? '' : 's'} open. ${baseBalanceAutoClose ? 'Force-closing all now.' : 'Auto-close is OFF — close manually.'}`,
      });
      if (continuousAlarmEnabled) startAlarm({ durationMs: continuousAlarmMinutes * 60 * 1000, everyMs: 3000, toneId: alarmTone });
    }

    // Recovered back above the floor → clear the latch and silence.
    if (!baseBalanceReached && notifiedRef.current.baseFloorAlarm) {
      notifiedRef.current.baseFloorAlarm = false;
      stopAlarm();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseBalanceReached, openPositionCount, baseBalance, overallBalance, baseBalanceAutoClose]);

  // Base balance protection: force-exit EVERY running order (including 20x+)
  // the moment overall equity touches the base balance floor.
  useEffect(() => {
    if (!baseBalanceAutoClose) return;
    // Re-arm the latch whenever nothing is open, so a fresh position opened
    // while still at the floor gets force-exited too.
    if (openPositionCount === 0) {
      notifiedRef.current.baseClosed = false;
      return;
    }
    if (baseBalanceReached && !notifiedRef.current.baseClosed) {
      notifiedRef.current.baseClosed = true;
      // Note: the floor alarm keeps ringing (handled by the floor-alarm effect)
      // so you still hear it after the close and on any reopen at the floor.
      (async () => {
        try {
          const res = await fetch('/api/futures', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'closeAll', includeHuge: true }),
          });
          const json = await res.json();
          const { closed = 0, skipped = 0, failed = 0 } = json?.data || {};
          notify({
            level: failed > 0 ? 'warning' : 'danger',
            beep: true,
            sticky: true,
            title: '🛑 Base balance reached — force-closing all positions',
            message: `Equity ${formatCurrency(overallBalance)} hit the ${formatCurrency(baseBalance)} floor. Closed ${closed}${skipped ? ` · skipped ${skipped}` : ''}${failed ? ` · failed ${failed}` : ''}.`,
          });
          refetchPositions();
        } catch (err) {
          notify({ level: 'danger', beep: true, title: 'Base-balance auto-close failed', message: err.message });
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseBalanceReached, openPositionCount, baseBalanceAutoClose]);

  // Too many open positions.
  useEffect(() => {
    if (positionsOverLimit && !notifiedRef.current.posLimit) {
      notifiedRef.current.posLimit = true;
      notify({
        level: 'warning',
        beep: true,
        title: 'Too many open positions',
        message: `${openPositionCount} open — your max is ${maxOpenPositions}. Consider closing some.`,
      });
    }
    if (!positionsOverLimit && notifiedRef.current.posLimit) {
      notifiedRef.current.posLimit = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positionsOverLimit, openPositionCount, maxOpenPositions]);

  // Live price feed connection lost / restored.
  useEffect(() => {
    if (!loaded || openPositionCount === 0) {
      notifiedRef.current.wsDown = false;
      return;
    }
    if (!wsConnected && !notifiedRef.current.wsDown) {
      notifiedRef.current.wsDown = true;
      notify({
        level: 'warning',
        title: 'Live price feed disconnected',
        message: 'Prices may be delayed. Reconnecting…',
      });
    }
    if (wsConnected && notifiedRef.current.wsDown) {
      notifiedRef.current.wsDown = false;
      notify({ level: 'success', title: 'Live feed reconnected' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsConnected, loaded, openPositionCount]);

  const futuresRiskMetrics = useMemo(
    () => calculateFuturesRiskMetrics(futuresPositions, futuresAccount),
    [futuresPositions, futuresAccount],
  );

  // Error display
  useEffect(() => {
    if (wsError) setDisplayError(wsError);
    else if (displayError) {
      const t = setTimeout(() => setDisplayError(null), 3000);
      return () => clearTimeout(t);
    }
  }, [wsError]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Loading ─────────────────────────────────────────────────────────────────
  if (loading && !hasData) {
    return <LoadingSpinner text="Loading futures data..." />;
  }

  return (
    <div className="max-w-screen-2xl mx-auto px-3 sm:px-6 lg:px-8 py-5 space-y-6">
      {/* ═══ Alert Status Pills ═══════════════════════════════════════════════ */}
      {(positionsOverLimit || breakerTripped || breakerNear) && (
        <div className="flex flex-wrap items-center gap-2">
          {positionsOverLimit && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-red-500/20 text-red-400 border border-red-500/40 animate-pulse">
              <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
              ⚠ {openPositionCount} open · max {maxOpenPositions}
            </span>
          )}
          {breakerTripped && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-red-600/30 text-red-300 border border-red-500/60 animate-pulse">
              <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
              🛑 Daily loss limit hit · orders blocked (−{formatCurrency(todayLoss)})
            </span>
          )}
          {breakerNear && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-yellow-500/20 text-yellow-400 border border-yellow-500/40">
              <span className="w-1.5 h-1.5 rounded-full bg-yellow-400" />
              ⚠ Nearing daily loss limit (−{formatCurrency(todayLoss)} / {formatCurrency(dailyLossLimitUsd)})
            </span>
          )}
        </div>
      )}

      {/* ═══ KPI Summary Grid ═════════════════════════════════════════════════ */}
      <section className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="bg-gray-900/90 rounded-2xl border border-gray-700/60 p-3 sm:p-4 shadow-lg">
          <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider mb-1">Margin Balance</p>
          <p className="text-lg sm:text-2xl xl:text-3xl font-bold tabular-nums text-white truncate">
            {`${(mergedAccount?.totalMarginBalance || 0) < 0 ? '-' : ''}$ ${Math.abs(mergedAccount?.totalMarginBalance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          </p>
          <p className="text-[11px] sm:text-xs text-gray-500 mt-1 tabular-nums truncate">
            Wallet: {formatCurrency(walletBalance, 2)}
          </p>
        </div>

        <div className="bg-gray-900/90 rounded-2xl border border-gray-700/60 p-3 sm:p-4 shadow-lg">
          <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider mb-1">Unrealized PnL</p>
          <p className={`text-lg sm:text-2xl xl:text-3xl font-bold tabular-nums truncate transition-colors duration-300 ${
            liveUnrealized >= 0 ? 'text-green-400' : 'text-red-400'
          }`}>
            {liveUnrealized >= 0 ? '+' : ''}
            {formatCurrency(liveUnrealized)}
          </p>
          <p className="text-[11px] sm:text-xs text-gray-500 mt-1">
            {openPositionCount} open position{openPositionCount === 1 ? '' : 's'}
          </p>
        </div>

        <div className="bg-gray-900/90 rounded-2xl border border-gray-700/60 p-3 sm:p-4 shadow-lg">
          <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider mb-1">Available Margin</p>
          <p className="text-lg sm:text-2xl xl:text-3xl font-bold tabular-nums text-white truncate">
            {formatCurrency(mergedAccount?.availableBalance || 0, 2)}
          </p>
          <p className="text-[11px] sm:text-xs text-gray-500 mt-1 tabular-nums truncate">
            Init: {formatCurrency(mergedAccount?.totalInitialMargin || 0, 2)}
          </p>
        </div>

        <div className="bg-gray-900/90 rounded-2xl border border-gray-700/60 p-3 sm:p-4 shadow-lg">
          <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider mb-1">Today&apos;s Net PnL</p>
          <p className={`text-lg sm:text-2xl xl:text-3xl font-bold tabular-nums truncate ${
            todayNet >= 0 ? 'text-green-400' : 'text-red-400'
          }`}>
            {todayNet >= 0 ? '+' : ''}
            {formatCurrency(todayNet)}
          </p>
          <p className="text-[11px] sm:text-xs text-gray-500 mt-1 tabular-nums truncate">
            Realized: {todayRealized >= 0 ? '+' : ''}{formatCurrency(todayRealized)}
          </p>
        </div>
      </section>

      {/* ═══ Daily Guardrails (Target & Loss Limit) ═══════════════════════════ */}
      <section className="bg-gray-900/80 rounded-2xl border border-gray-700/60 p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
        {/* Today's Target (compound rule) */}
        {(() => {
          const hit = todayTargetUsd > 0 && todayProfit >= todayTargetUsd;
          const pct = todayTargetUsd > 0
            ? Math.min((todayProfit / todayTargetUsd) * 100, 100)
            : 0;
          return (
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-gray-400 font-medium uppercase tracking-wider">
                  Today&apos;s Target ({compoundPercent}%)
                </span>
                <span className={`tabular-nums font-semibold ${hit ? 'text-green-400' : 'text-gray-300'}`}>
                  {formatCurrency(todayProfit)} / {formatCurrency(todayTargetUsd)}
                </span>
              </div>
              <div className="relative w-full bg-gray-700/60 rounded-full h-2.5 overflow-hidden flex justify-end">
                <div
                  className="h-full rounded-full bg-gradient-to-l from-green-500 to-emerald-400 transition-all duration-500"
                  style={{ width: `${Math.max(pct, todayProfit > 0 ? 3 : 0)}%` }}
                />
              </div>
              <p className="text-[11px] text-gray-500 mt-1">
                {hit ? '🎯 Target reached for today!' : `${pct.toFixed(0)}% of daily target`}
              </p>
            </div>
          );
        })()}

        {/* Daily loss limit bar (calculated from wallet balance) */}
        {(() => {
          const used = dailyLossLimitUsd > 0
            ? Math.min((todayLoss / dailyLossLimitUsd) * 100, 100)
            : 0;
          return (
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-gray-400 font-medium uppercase tracking-wider">
                  Daily Loss Limit ({dailyLossLimitPercent}%)
                </span>
                <span className={`tabular-nums font-semibold ${used >= 70 ? 'text-red-400' : 'text-gray-300'}`}>
                  {formatCurrency(todayLoss)} / {formatCurrency(dailyLossLimitUsd)}
                </span>
              </div>
              <div className="relative w-full bg-gray-700/60 rounded-full h-2.5 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-red-600 to-red-400 transition-all duration-500"
                  style={{ width: `${Math.max(used, todayLoss > 0 ? 3 : 0)}%` }}
                />
              </div>
              <p className="text-[11px] text-gray-500 mt-1">
                {used >= 100
                  ? 'Limit hit — new orders blocked'
                  : `${used.toFixed(0)}% of daily limit used`}
              </p>
            </div>
          );
        })()}
      </section>

      {/* ═══ Open Positions ═══════════════════════════════════════════════════ */}
      <section className="bg-gray-800/50 rounded-2xl border border-gray-700 p-4 md:p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-semibold text-white">Open Positions</h2>
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-700/70 text-gray-300 tabular-nums">
              {openPositionCount}
            </span>
          </div>
          <button
            type="button"
            onClick={refetchPositions}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-700/60 hover:bg-gray-700 text-gray-200 transition-colors"
          >
            Refresh
          </button>
        </div>
        {!hasData ? (
          <div className="flex justify-center py-8">
            <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <FuturesPositions
            positions={futuresPositions}
            onRefresh={refetchPositions}
            pendingOrders={openOrders}
          />
        )}
      </section>

      {/* ═══ Risk Analysis ════════════════════════════════════════════════════ */}
      <section>
        <h2 className="text-lg font-semibold text-white mb-3">Futures Risk Analysis</h2>
        {!hasData ? (
          <div className="flex justify-center py-8">
            <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <FuturesRiskMetrics metrics={futuresRiskMetrics} account={futuresAccount} positions={futuresPositions} />
        )}
      </section>

      {/* ═══ Position Charts ══════════════════════════════════════════════════ */}
      {futuresPositions && futuresPositions.length > 0 && (
        <PositionCharts positions={futuresPositions} />
      )}

      {/* ═══ Error Toast ══════════════════════════════════════════════════════ */}
      {displayError && (
        <div className="fixed bottom-20 lg:bottom-4 right-4 z-50 max-w-xs w-[calc(100vw-2rem)] md:w-80">
          <div className="bg-gray-900 border border-red-500/60 rounded-xl shadow-2xl p-4">
            <div className="flex items-start gap-3">
              <span className="text-red-400 text-lg mt-0.5">⚠️</span>
              <div className="flex-1 min-w-0">
                <h4 className="text-red-400 font-semibold text-sm mb-1">Error</h4>
                <p className="text-gray-300 text-xs break-words leading-relaxed">{displayError}</p>
              </div>
              <button onClick={() => setDisplayError(null)} className="text-gray-500 hover:text-gray-300 text-lg leading-none ml-1">×</button>
            </div>
            <button onClick={refetchPositions} className="mt-3 w-full py-1.5 bg-red-600/80 hover:bg-red-500 text-white rounded-lg text-xs font-medium">
              Retry
            </button>
          </div>
        </div>
      )}

      <footer className="text-center text-gray-500 text-xs py-4">
        Personal Binance Futures Dashboard ·{' '}
        <span className={wsConnected ? 'text-green-400' : 'text-gray-500'}>
          {openPositionCount === 0
            ? '○ No open positions'
            : wsConnected
              ? '● Live (2s REST)'
              : '○ Connecting...'}
        </span>
      </footer>
    </div>
  );
}