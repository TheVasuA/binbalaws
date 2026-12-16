'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { formatCurrency } from '@/lib/utils';
import { useBackendFuturesStream } from '@/lib/backendWS';
import { generateCompoundMilestones } from '@/lib/compound';
import { saveCompoundThunk, setCompoundLocal } from '@/store/slices/compoundSlice';

export default function CompoundPage() {
  const dispatch = useDispatch();
  const settings = useSelector((s) => s.settings.data);
  const compoundState = useSelector((s) => s.compound);
  const cachedAccount = useSelector((s) => s.futures.account);

  // Live account for real-time auto-compound (updates on every balance tick).
  const { account: liveAccount, loaded: streamLoaded } = useBackendFuturesStream();
  const completedTrades = compoundState.completedTrades;
  const savedStartingBalance = compoundState.startingBalance;
  const isDbLoaded = compoundState.loaded;

  const targetAmount = Number(settings?.goalTarget) || 25000;
  const profitPercent = Number(settings?.compoundPercent) || 2;
  const settingsStartingBalance = Number(settings?.startingBalance) || 0;

  const [milestoneFilter, setMilestoneFilter] = useState('all');
  const milestonesListRef = useRef(null);
  const currentTradeRowRef = useRef(null);

  const setCompletedTrades = useCallback((trades) => {
    dispatch(setCompoundLocal({ completedTrades: trades }));
  }, [dispatch]);
  const setSavedStartingBalance = useCallback((bal) => {
    dispatch(setCompoundLocal({ startingBalance: bal }));
  }, [dispatch]);

  const futuresLoading = !streamLoaded && !cachedAccount;

  // Auto-compound: when on, milestones auto-complete once the live balance
  // reaches their target, and auto-undo if the balance falls into a loss below
  // the last completed milestone's start. Opt-in and persisted per browser.
  const [autoCompound, setAutoCompound] = useState(false);
  useEffect(() => {
    try { setAutoCompound(localStorage.getItem('autoCompound') === '1'); } catch { /* ignore */ }
  }, []);
  const toggleAutoCompound = useCallback(() => {
    setAutoCompound((prev) => {
      const next = !prev;
      try { localStorage.setItem('autoCompound', next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  }, []);

  // Realized wallet balance drives auto-compound. Prefer the live stream's
  // wallet balance (realized, excludes open-position floating PnL so auto
  // actions don't thrash on every price wobble); fall back to the 5-min poll.
  const liveWallet = Number(liveAccount?.totalWalletBalance);
  const cachedWallet = Number(cachedAccount?.totalWalletBalance) || 0;
  const currentBalance = Number.isFinite(liveWallet) && liveWallet > 0 ? liveWallet : cachedWallet;

  const saveToDatabase = useCallback(async (balance, trades) => {
    try {
      await dispatch(saveCompoundThunk({ startingBalance: balance, completedTrades: trades }));
    } catch (error) {
      console.error('Failed to save compound data:', error);
    }
  }, [dispatch]);

  useEffect(() => {
    if (isDbLoaded && !futuresLoading && currentBalance > 0 && savedStartingBalance === null) {
      setSavedStartingBalance(currentBalance);
      saveToDatabase(currentBalance, completedTrades);
    }
  }, [currentBalance, savedStartingBalance, isDbLoaded, futuresLoading, saveToDatabase, completedTrades]);

  const startingBalance = settingsStartingBalance > 0
    ? settingsStartingBalance
    : (savedStartingBalance || currentBalance);

  const milestones = generateCompoundMilestones({
    startingBalance: startingBalance || currentBalance,
    targetAmount,
    basePercent: profitPercent,
    completedTrades,
  });
  const totalTrades = milestones.length;
  const completedCount = completedTrades.length;
  const progressPercent = totalTrades > 0 ? (completedCount / totalTrades) * 100 : 0;

  const markTradeComplete = (tradeNumber) => {
    if (tradeNumber === completedTrades.length + 1) {
      const milestone = milestones[tradeNumber - 1];
      const newTrades = [
        ...completedTrades,
        {
          trade: tradeNumber,
          startBalance: milestone.startBalance,
          endBalance: milestone.endBalance,
          profit: milestone.profit,
          completedAt: new Date().toISOString(),
        },
      ];
      setCompletedTrades(newTrades);
      saveToDatabase(startingBalance, newTrades);
    }
  };

  // Step back one trade — removes the last completed milestone (use after a
  // loss or a mistaken "mark complete"). Returns to the previous goal step.
  const undoLastTrade = () => {
    if (completedTrades.length === 0) return;
    const newTrades = completedTrades.slice(0, -1);
    setCompletedTrades(newTrades);
    saveToDatabase(startingBalance, newTrades);
  };

  const resetProgress = async () => {
    if (confirm('Are you sure you want to reset all progress? This will set starting balance to your current futures balance.')) {
      setCompletedTrades([]);
      setSavedStartingBalance(currentBalance);
      await saveToDatabase(currentBalance, []);
    }
  };

  const setStartingBalanceNow = async () => {
    if (currentBalance > 0) {
      setSavedStartingBalance(currentBalance);
      await saveToDatabase(currentBalance, completedTrades);
    } else {
      alert('Futures balance not loaded yet. Please wait and try again.');
    }
  };

  const currentMilestone = milestones[completedCount] || null;

  // ── Auto-compound: complete on target reached, undo on loss ───────────────
  // Build the exact completed-trade record for a given milestone.
  const makeRecord = useCallback((m) => ({
    trade: m.trade,
    startBalance: m.startBalance,
    endBalance: m.endBalance,
    profit: m.profit,
    completedAt: new Date().toISOString(),
    auto: true,
  }), []);

  // Latch so we only act on a change, and a short cooldown so a transient tick
  // can't rapidly flip complete→undo→complete.
  const autoRef = useRef({ lastAt: 0 });

  useEffect(() => {
    if (!autoCompound) return;
    if (!isDbLoaded) return;
    if (!(currentBalance > 0)) return;
    if (milestones.length === 0) return;

    // Cooldown: at most one auto adjustment per ~4s.
    const now = Date.now();
    if (now - autoRef.current.lastAt < 4000) return;

    const count = completedTrades.length;

    // 1) AUTO-COMPLETE: advance through every rung whose end target the live
    //    balance has already reached (handles a jump across several rungs).
    let newCount = count;
    while (newCount < milestones.length && currentBalance >= milestones[newCount].endBalance) {
      newCount++;
    }
    if (newCount > count) {
      const added = milestones.slice(count, newCount).map(makeRecord);
      const next = [...completedTrades, ...added];
      autoRef.current.lastAt = now;
      setCompletedTrades(next);
      saveToDatabase(startingBalance, next);
      return;
    }

    // 2) AUTO-UNDO on loss: if the balance has fallen below the START of the
    //    last completed rung, that trade is back in the red — revert it. Cascade
    //    downward while the balance is below each completed rung's start.
    let revertTo = count;
    while (revertTo > 0 && currentBalance < milestones[revertTo - 1].startBalance) {
      revertTo--;
    }
    if (revertTo < count) {
      const next = completedTrades.slice(0, revertTo);
      autoRef.current.lastAt = now;
      setCompletedTrades(next);
      saveToDatabase(startingBalance, next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCompound, isDbLoaded, currentBalance, completedTrades.length, milestones.length, startingBalance]);

  const filteredMilestones = milestones.filter((m) => {
    if (milestoneFilter === 'upcoming') return !m.completed;
    if (milestoneFilter === 'completed') return m.completed;
    return true;
  });

  // Auto-scroll the Trade Milestones table so the current active trade sits at
  // the top of the table (with all completed trades scrolled above it).
  useEffect(() => {
    const container = milestonesListRef.current;
    const row = currentTradeRowRef.current;
    if (!container || !row) return;
    container.scrollTo({
      top: Math.max(0, row.offsetTop - container.offsetTop),
      behavior: 'smooth',
    });
  }, [completedCount, milestoneFilter, milestones.length]);

  return (
    <div className="max-w-screen-xl mx-auto px-3 sm:px-6 lg:px-8 py-5 space-y-5">
      {/* ═══ Header & Controls ════════════════════════════════════════════════ */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Compound Goal Tracker
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/15 text-blue-300 border border-blue-500/40 tabular-nums">
              +{profitPercent}% / trade
            </span>
          </div>
          <p className="text-xs sm:text-sm text-gray-400 mt-1 tabular-nums">
            {formatCurrency(startingBalance)} → {formatCurrency(targetAmount)} · {totalTrades} trades total
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={toggleAutoCompound}
            aria-pressed={autoCompound}
            title={autoCompound
              ? 'Auto-compound is ON — milestones complete on target and undo on loss automatically'
              : 'Turn on auto-compound: auto-complete on target reached, auto-undo on loss'}
            className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors border ${
              autoCompound
                ? 'bg-green-500/20 text-green-300 border-green-500/50'
                : 'bg-gray-800/70 text-gray-300 border-gray-700 hover:bg-gray-700/70'
            }`}
          >
            {autoCompound ? '🤖 Auto: ON' : '🤖 Auto: OFF'}
          </button>
          {completedCount > 0 && (
            <button
              onClick={undoLastTrade}
              title="Go back one trade (after a loss)"
              className="px-3 py-1.5 bg-yellow-500/15 text-yellow-300 border border-yellow-500/40 rounded-lg text-xs sm:text-sm font-medium hover:bg-yellow-500/25 transition-colors"
            >
              ↩ Undo
            </button>
          )}
          <button
            onClick={resetProgress}
            className="px-3 py-1.5 bg-red-500/15 text-red-400 border border-red-500/40 rounded-lg text-xs sm:text-sm font-medium hover:bg-red-500/25 transition-colors"
          >
            Reset
          </button>
        </div>
      </div>

      {/* Auto-compound status banner */}
      {autoCompound && (
        <div className="flex items-center gap-2.5 rounded-xl border border-green-500/40 bg-green-500/10 px-4 py-2.5">
          <span className="relative flex h-2.5 w-2.5 flex-shrink-0">
            <span className="absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75 animate-ping" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-400" />
          </span>
          <span className="text-xs sm:text-sm text-green-200">
            Auto-compound is running. Trades complete automatically when balance reaches
            {currentMilestone ? ` ${formatCurrency(currentMilestone.endBalance)}` : ' the target'}, and
            undo if balance drops into a loss.
          </span>
        </div>
      )}

      {/* ═══ KPI Stats Grid ═══════════════════════════════════════════════════ */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-gray-900/90 rounded-2xl p-3.5 sm:p-4 border border-gray-700/60 shadow-lg">
          <p className="text-[11px] sm:text-xs text-gray-400 uppercase tracking-wider mb-1">Starting Balance</p>
          <p className="text-lg sm:text-2xl font-bold text-white tabular-nums truncate">
            {formatCurrency(startingBalance)}
          </p>
          {startingBalance === 0 && currentBalance > 0 ? (
            <button
              onClick={setStartingBalanceNow}
              className="mt-1.5 text-xs bg-blue-600 hover:bg-blue-500 text-white px-2.5 py-1 rounded-md font-medium"
            >
              Set to {formatCurrency(currentBalance)}
            </button>
          ) : (
            <p className="text-[11px] text-gray-500 mt-1">
              {settingsStartingBalance > 0 ? 'From Settings' : 'Saved baseline'}
            </p>
          )}
        </div>

        <div className="bg-gray-900/90 rounded-2xl p-3.5 sm:p-4 border border-gray-700/60 shadow-lg">
          <p className="text-[11px] sm:text-xs text-gray-400 uppercase tracking-wider mb-1">Current Balance</p>
          <p className="text-lg sm:text-2xl font-bold text-blue-400 tabular-nums truncate">
            {futuresLoading ? 'Loading...' : formatCurrency(currentBalance)}
          </p>
          <p className="text-[11px] text-gray-500 mt-1 tabular-nums truncate">
            {startingBalance > 0
              ? `${currentBalance >= startingBalance ? '+' : ''}${formatCurrency(currentBalance - startingBalance)} vs start`
              : 'Live wallet'}
          </p>
        </div>

        <div className="bg-gray-900/90 rounded-2xl p-3.5 sm:p-4 border border-gray-700/60 shadow-lg">
          <p className="text-[11px] sm:text-xs text-gray-400 uppercase tracking-wider mb-1">Goal Target</p>
          <p className="text-lg sm:text-2xl font-bold text-green-400 tabular-nums truncate">
            {formatCurrency(targetAmount)}
          </p>
          <p className="text-[11px] text-gray-500 mt-1 tabular-nums truncate">
            {targetAmount > currentBalance
              ? `${formatCurrency(targetAmount - currentBalance)} to go`
              : 'Target reached!'}
          </p>
        </div>

        <div className="bg-gray-900/90 rounded-2xl p-3.5 sm:p-4 border border-gray-700/60 shadow-lg">
          <p className="text-[11px] sm:text-xs text-gray-400 uppercase tracking-wider mb-1">Trades Remaining</p>
          <p className="text-lg sm:text-2xl font-bold text-yellow-400 tabular-nums truncate">
            {Math.max(0, totalTrades - completedCount)}
          </p>
          <p className="text-[11px] text-gray-500 mt-1 tabular-nums">
            {completedCount} of {totalTrades} done
          </p>
        </div>
      </div>

      {/* ═══ Main Two-Column Workspace ════════════════════════════════════════ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Progress + Current Trade */}
        <div className="lg:col-span-5 space-y-5">
          {/* Overall Progress */}
          <div className="bg-gray-900/80 rounded-2xl p-4 sm:p-5 border border-gray-700/60">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-sm font-semibold text-white">Overall Progress</span>
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-blue-500/15 text-blue-300 tabular-nums">
                {progressPercent.toFixed(1)}%
              </span>
            </div>
            <div className="w-full bg-gray-700/70 rounded-full h-3 overflow-hidden">
              <div
                className="bg-gradient-to-r from-blue-500 via-cyan-400 to-green-400 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(Math.max(progressPercent, completedCount > 0 ? 2 : 0), 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-gray-400 mt-2 tabular-nums">
              <span>{completedCount} completed</span>
              <span>{totalTrades} total trades</span>
            </div>
          </div>

          {/* Current Trade Action Card */}
          {currentMilestone && (
            <div className="bg-gradient-to-br from-blue-500/15 via-gray-900 to-purple-500/15 rounded-2xl p-4 sm:p-5 border border-blue-500/40 shadow-lg">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base sm:text-lg font-bold text-white">
                  🎯 Current Trade #{currentMilestone.trade}
                </h2>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/40 tabular-nums">
                  +{currentMilestone.percent}%
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 p-3 rounded-xl bg-gray-900/70 border border-gray-700/50 mb-4">
                <div className="min-w-0">
                  <p className="text-[11px] text-gray-400 uppercase tracking-wider">Start</p>
                  <p className="text-sm sm:text-base font-semibold text-white tabular-nums truncate mt-0.5">
                    {formatCurrency(currentMilestone.startBalance)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-gray-400 uppercase tracking-wider">Profit</p>
                  <p className="text-sm sm:text-base font-semibold text-green-400 tabular-nums truncate mt-0.5">
                    +{formatCurrency(currentMilestone.profit)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-gray-400 uppercase tracking-wider">Target</p>
                  <p className="text-sm sm:text-base font-semibold text-blue-400 tabular-nums truncate mt-0.5">
                    {formatCurrency(currentMilestone.endBalance)}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  onClick={() => markTradeComplete(currentMilestone.trade)}
                  className="flex-1 py-2.5 px-4 bg-green-600 hover:bg-green-500 text-white text-sm font-semibold rounded-xl transition-colors shadow"
                >
                  ✓ Mark Trade #{currentMilestone.trade} Complete
                </button>
                {completedCount > 0 && (
                  <button
                    onClick={undoLastTrade}
                    title={`Undo trade #${completedCount} (go back after a loss)`}
                    className="px-4 py-2.5 bg-yellow-500/15 text-yellow-300 border border-yellow-500/40 hover:bg-yellow-500/25 text-sm font-semibold rounded-xl transition-colors"
                  >
                    ↩ Undo #{completedCount}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Completed Message */}
          {completedCount >= totalTrades && totalTrades > 0 && (
            <div className="bg-gradient-to-br from-green-500/20 to-emerald-500/10 rounded-2xl p-6 border border-green-500/50 text-center">
              <div className="text-4xl mb-3">🎉</div>
              <h2 className="text-xl font-bold text-green-400 mb-1">Goal Achieved!</h2>
              <p className="text-sm text-gray-300">
                You&apos;ve reached {formatCurrency(targetAmount)} through compound trading!
              </p>
            </div>
          )}
        </div>

        {/* Right Column: Trade Milestones Ladder */}
        <div className="lg:col-span-7 bg-gray-900/80 rounded-2xl border border-gray-700/60 overflow-hidden">
          <div className="p-4 border-b border-gray-700/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-white">Trade Milestones</h2>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-800 text-gray-300 tabular-nums">
                {filteredMilestones.length}
              </span>
            </div>

            <div className="inline-flex rounded-lg bg-gray-800 p-0.5 border border-gray-700 self-start sm:self-auto">
              {[
                { id: 'all', label: 'All' },
                { id: 'upcoming', label: 'Upcoming' },
                { id: 'completed', label: 'Completed' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMilestoneFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    milestoneFilter === tab.id
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div
            ref={milestonesListRef}
            className="relative max-h-[540px] lg:max-h-[calc(100vh-14rem)] overflow-y-auto divide-y divide-gray-800"
          >
            {milestones.length === 0 ? (
              <div className="p-8 text-center text-sm text-gray-500">
                Loading balance data...
              </div>
            ) : filteredMilestones.length === 0 ? (
              <div className="p-8 text-center text-sm text-gray-500">
                No {milestoneFilter} trades yet.
              </div>
            ) : (
              filteredMilestones.map((milestone) => {
                const isNext = milestone.trade === completedCount + 1;
                return (
                  <div
                    key={milestone.trade}
                    ref={isNext ? currentTradeRowRef : null}
                    className={`px-4 py-3 flex items-center gap-3 transition-colors ${
                      isNext
                        ? 'bg-blue-500/10'
                        : milestone.completed
                        ? 'bg-green-500/5'
                        : 'hover:bg-gray-800/40'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold tabular-nums ${
                        milestone.completed
                          ? 'bg-green-500 text-white'
                          : isNext
                          ? 'bg-blue-600 text-white ring-2 ring-blue-400/40'
                          : 'bg-gray-800 text-gray-400 border border-gray-700'
                      }`}
                    >
                      {milestone.completed ? (
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                        </svg>
                      ) : (
                        milestone.trade
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">Trade #{milestone.trade}</span>
                        {isNext && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300">
                            NEXT
                          </span>
                        )}
                        {milestone.completed && (
                          <span className="text-[11px] text-green-400 font-medium">✓ Done</span>
                        )}
                      </div>
                      <div className="text-xs sm:text-sm text-gray-400 tabular-nums truncate">
                        {formatCurrency(milestone.startBalance)} → {formatCurrency(milestone.endBalance)}
                      </div>
                    </div>

                    <div className="text-right flex-shrink-0">
                      <div className="text-sm font-semibold text-green-400 tabular-nums">
                        +{formatCurrency(milestone.profit)}
                      </div>
                      <div className="text-[11px] text-gray-500 tabular-nums">+{milestone.percent}%</div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* ═══ Formula Footer ═══════════════════════════════════════════════════ */}
      <div className="text-center text-gray-500 text-xs py-2 tabular-nums">
        Compound formula: {formatCurrency(startingBalance)} × (1 + {profitPercent}%)^{totalTrades} → {formatCurrency(targetAmount)}
      </div>
    </div>
  );
}
