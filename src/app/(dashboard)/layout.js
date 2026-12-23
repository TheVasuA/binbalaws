'use client';

import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import AppShell from '@/components/AppShell';
import SiteAuthGate from '@/components/SiteAuthGate';
import StoreProvider from '@/components/StoreProvider';
import { NotificationProvider } from '@/lib/notify';
import { FuturesStreamProvider } from '@/lib/backendWS';
import { useWallpaper } from '@/lib/theme';
import { generateCompoundMilestones } from '@/lib/compound';

function DashboardShell({ children }) {
  // Load + apply the saved wallpaper (image + opacity) behind the app.
  useWallpaper();

  const settings = useSelector((s) => s.settings.data);
  const compound = useSelector((s) => s.compound);
  const futuresAccount = useSelector((s) => s.futures.account);

  const progressData = useMemo(() => {
    const goalTarget = Number(settings?.goalTarget) || 25000;
    const compoundPercent = Number(settings?.compoundPercent) || 2;
    const settingsStartingBalance = Number(settings?.startingBalance) || 0;

    const currentBalance =
      (Number(futuresAccount?.totalWalletBalance) || 0) +
      (Number(futuresAccount?.totalUnrealizedProfit) || 0);
    const startingBalance = settingsStartingBalance > 0
      ? settingsStartingBalance
      : (compound.startingBalance || Number(futuresAccount?.totalWalletBalance) || currentBalance || 1000);
    const completedCount = compound.completedTrades?.length || 0;

    const milestones = generateCompoundMilestones({
      startingBalance: startingBalance > 0 ? startingBalance : 1000,
      targetAmount: goalTarget,
      basePercent: compoundPercent,
    });
    const totalTrades = milestones.length;

    const denom = goalTarget - startingBalance;
    const balanceProgress = denom > 0
      ? Math.min(((currentBalance - startingBalance) / denom) * 100, 100)
      : 0;
    const tradesProgress = totalTrades > 0 ? (completedCount / totalTrades) * 100 : 0;
    const displayProgress = Math.max(balanceProgress, tradesProgress, 0);
    const current = milestones[completedCount] || null;

    return {
      currentBalance,
      marginBalance: futuresAccount ? (Number(futuresAccount.totalMarginBalance) || currentBalance) : null,
      targetAmount: goalTarget,
      completedTrades: completedCount,
      totalTrades,
      tradesProgress: displayProgress,
      tradesRemaining: Math.max(0, totalTrades - completedCount),
      ...(current ? {
        currentTradeNum: current.trade,
        currentTradeStart: current.startBalance,
        currentTradeProfit: current.profit,
        currentTradeEnd: current.endBalance,
      } : {}),
    };
  }, [settings, compound, futuresAccount]);

  return (
    <NotificationProvider>
      <FuturesStreamProvider>
        <div className="wallpaper-layer" aria-hidden="true" />
        <AppShell progressData={progressData}>
          {children}
        </AppShell>
      </FuturesStreamProvider>
    </NotificationProvider>
  );
}

export default function DashboardLayout({ children }) {
  return (
    <SiteAuthGate>
      <StoreProvider>
        <DashboardShell>{children}</DashboardShell>
      </StoreProvider>
    </SiteAuthGate>
  );
}
