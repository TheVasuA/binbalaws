'use client';

import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import ForceCloseAllButton from '@/components/ForceCloseAllButton';
import { usePortfolioSettings } from '@/lib/settings';
import { formatCurrency } from '@/lib/utils';

const NAV_GROUPS = [
  {
    label: 'Trading',
    items: [
      { href: '/', label: 'Home', short: 'Home', icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
      { href: '/new-order', label: 'New Order', short: 'Order', icon: 'M12 4v16m8-8H4' },
    ],
  },
  {
    label: 'Portfolio & Risk',
    items: [
      { href: '/compound', label: 'Goal Tracker', short: 'Goal', icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z' },
      { href: '/trades', label: 'Reports', short: 'Reports', icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01' },
    ],
  },
  {
    label: 'System',
    items: [
      { href: '/settings', label: 'Settings', short: 'Settings', icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z' },
    ],
  },
];

const MOBILE_TABS = [
  { href: '/', label: 'Home', icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
  { href: '/new-order', label: 'Order', icon: 'M12 4v16m8-8H4' },
  { href: '/compound', label: 'Goal', icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z' },
  { href: '/trades', label: 'Reports', icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01' },
];

const PAGE_TITLES = {
  '/': { title: 'Home', subtitle: 'Personal portfolio, live positions & risk guardrails' },
  '/new-order': { title: 'New Order', subtitle: 'Place risk-sized Binance Futures orders' },
  '/compound': { title: 'Goal Tracker', subtitle: 'Compounding milestones toward your target' },
  '/trades': { title: 'Reports', subtitle: 'Realized PnL analytics, Excel export & execution log' },
  '/settings': { title: 'Settings', subtitle: 'Risk limits, circuit breakers, alarms & security' },
};

function NavIcon({ path }) {
  return (
    <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.9} d={path} />
    </svg>
  );
}

function formatBanDuration(ms) {
  if (!ms || ms <= 0) return '00:00:00';
  const totalSec = Math.ceil(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const hms = [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
  return days > 0 ? `${days}d ${hms}` : hms;
}

export default function AppShell({ children, progressData }) {
  const pathname = usePathname();
  const { settings } = usePortfolioSettings();
  const wsConnected = useSelector((s) => s.futures.wsConnected);
  const apiWeight = useSelector((s) => s.futures.apiWeight);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [banInfo, setBanInfo] = useState({ banUntil: 0, remainingMs: 0, fetchedAt: 0 });
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      try {
        setCollapsed(localStorage.getItem('sidebar_collapsed') === '1');
      } catch { /* ignore */ }
    });
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    let active = true;
    const loadBanStatus = () => {
      fetch('/api/futures?type=banStatus')
        .then((r) => r.json())
        .then((j) => {
          if (!active || !j?.success) return;
          const now = Date.now();
          setBanInfo({
            banUntil: j.data?.banUntil || 0,
            remainingMs: j.data?.remainingMs || 0,
            fetchedAt: now,
          });
          setNowMs(now);
        })
        .catch(() => {});
    };
    loadBanStatus();
    const pollId = setInterval(loadBanStatus, 30_000);
    return () => {
      active = false;
      clearInterval(pollId);
    };
  }, []);

  useEffect(() => {
    if (!banInfo.remainingMs) return;
    const tickId = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tickId);
  }, [banInfo.remainingMs]);

  const marginBalance = progressData?.marginBalance ?? null;

  const banRemainingMs = banInfo.remainingMs > 0
    ? Math.max(0, banInfo.remainingMs - Math.max(0, nowMs - banInfo.fetchedAt))
    : 0;

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem('sidebar_collapsed', next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  };

  const goalTarget = Number(settings?.goalTarget) || 25000;
  const pageInfo = PAGE_TITLES[pathname] || { title: 'Bala', subtitle: 'Personal Binance Futures Dashboard' };
  const isTestnet = process.env.NEXT_PUBLIC_BINANCE_TESTNET === 'true';

  const renderNavLinks = (isMobile = false) => (
    <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
      {NAV_GROUPS.map((group) => (
        <div key={group.label}>
          {(!collapsed || isMobile) && (
            <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
              {group.label}
            </p>
          )}
          <div className="space-y-1">
            {group.items.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => isMobile && setMobileOpen(false)}
                  title={collapsed && !isMobile ? item.label : undefined}
                  className={`flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-gray-400 hover:text-white hover:bg-gray-800'
                  } ${collapsed && !isMobile ? 'justify-center' : ''}`}
                >
                  <NavIcon path={item.icon} />
                  {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="app-shell min-h-screen flex">
      {/* ── Desktop Sidebar ────────────────────────────────────────────────── */}
      <aside
        className={`hidden lg:flex flex-col flex-shrink-0 sticky top-0 h-screen bg-gray-900 border-r border-gray-700 transition-all duration-200 ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {/* Brand */}
        <div className="h-14 px-3 flex items-center justify-between border-b border-gray-700">
          <Link href="/" className={`flex items-center gap-2.5 min-w-0 ${collapsed ? 'mx-auto' : ''}`}>
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center flex-shrink-0 shadow">
              <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
              </svg>
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="text-sm font-bold text-white leading-tight truncate">Bala</p>
                <p className="text-[11px] text-cyan-400 font-semibold leading-tight truncate">
                  Goal ${goalTarget.toLocaleString()}
                </p>
              </div>
            )}
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Collapse sidebar"
              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
              </svg>
            </button>
          )}
        </div>

        {collapsed && (
          <button
            type="button"
            onClick={toggleCollapsed}
            title="Expand sidebar"
            className="mx-auto mt-2 p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 5l7 7-7 7M5 5l7 7-7 7" />
            </svg>
          </button>
        )}

        {renderNavLinks(false)}

        {/* Active Milestone Pill */}
        {!collapsed && progressData?.currentTradeNum && (
          <div className="mx-3 mb-3 p-3 rounded-xl bg-gray-800/50 border border-gray-700/50">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-cyan-300 font-semibold">Trade #{progressData.currentTradeNum}</span>
              <span className="text-green-400 font-bold tabular-nums">
                +${progressData.currentTradeProfit?.toLocaleString(undefined, { maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="w-full h-1.5 bg-gray-700 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(Math.max(progressData.tradesProgress || 0, 4), 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Emergency Close Controls */}
        {!collapsed && (
          <div className="p-3 border-t border-gray-700 space-y-2">
            <ForceCloseAllButton compact />
            <ForceCloseAllButton zero compact />
          </div>
        )}
      </aside>

      {/* ── Main Content Area ──────────────────────────────────────────────── */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-gray-800/80 backdrop-blur-md border-b border-gray-700 px-2.5 sm:px-5 lg:px-6 2xl:px-8 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-700/50 transition-colors"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-white truncate leading-tight">
                {pageInfo.title}
              </h1>
              <p className="hidden sm:block text-[11px] text-gray-400 truncate leading-tight">
                {pageInfo.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 flex-shrink-0">
            {banRemainingMs > 0 && (
              <Link
                href="/settings"
                title={`Binance IP ban lifts at ${new Date(banInfo.banUntil).toLocaleString()}`}
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-red-500/15 border border-red-500/40 text-red-300 text-[10px] sm:text-[11px] font-semibold tabular-nums hover:bg-red-500/25 transition-colors whitespace-nowrap"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
                <span className="hidden sm:inline">IP Reopen:</span>
                <span>{formatBanDuration(banRemainingMs)}</span>
              </Link>
            )}

            {progressData?.currentTradeNum && (
              <Link
                href="/compound"
                className="hidden sm:inline-flex lg:hidden items-center gap-2 px-2.5 py-1 rounded-full bg-gray-900/70 border border-gray-700 text-xs"
              >
                <span className="text-cyan-300 font-semibold">Trade #{progressData.currentTradeNum}</span>
                <span className="text-green-400 font-bold">
                  +${progressData.currentTradeProfit?.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </span>
              </Link>
            )}

            {apiWeight !== null && (
              <span
                title="Binance Futures 1-minute API weight usage (limit: 2,400)"
                className={`hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums border whitespace-nowrap ${
                  apiWeight >= 1800
                    ? 'bg-red-500/15 text-red-300 border-red-500/40'
                    : apiWeight >= 1000
                      ? 'bg-yellow-500/15 text-yellow-300 border-yellow-500/40'
                      : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                }`}
              >
                <span>W:</span>
                <span>{apiWeight}/2400</span>
              </span>
            )}

            <div
              className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-0.5 sm:py-1 rounded-full bg-yellow-500/10 border border-yellow-500/40 whitespace-nowrap"
              title={
                banRemainingMs > 0
                  ? 'IP banned — showing cached balance'
                  : wsConnected
                    ? 'Live WebSocket connected (1s updates)'
                    : 'Polling / cached balance'
              }
            >
              <span
                className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full flex-shrink-0 ${
                  banRemainingMs > 0
                    ? 'bg-red-400 animate-pulse'
                    : wsConnected
                      ? 'bg-emerald-400 animate-pulse'
                      : 'bg-amber-400'
                }`}
              />
              <span className="hidden sm:inline text-xs text-yellow-200/80 font-medium">Margin:</span>
              <span className="text-sm sm:text-lg font-extrabold text-yellow-400 tabular-nums leading-none">
                {marginBalance === null ? '…' : formatCurrency(Math.round(marginBalance), 0)}
              </span>
            </div>

            {isTestnet && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-yellow-500/15 text-yellow-400 border-yellow-500/40">
                Testnet
              </span>
            )}

            {pathname !== '/new-order' && (
              <Link
                href="/new-order"
                className="px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] sm:text-xs font-semibold transition-colors shadow-sm whitespace-nowrap"
              >
                <span className="sm:hidden">+ Order</span>
                <span className="hidden sm:inline">+ New Order</span>
              </Link>
            )}
          </div>
        </header>

        {/* Mobile Milestone Banner */}
        {progressData?.currentTradeNum && (
          <div className="sm:hidden px-3 pt-3">
            <Link
              href="/compound"
              className="flex items-center justify-between px-3 py-2 rounded-xl bg-gray-900/90 border border-gray-700 text-xs"
            >
              <span className="text-cyan-300 font-semibold">Trade #{progressData.currentTradeNum}</span>
              <span className="text-green-400 font-bold">
                Target: +${progressData.currentTradeProfit?.toLocaleString(undefined, { maximumFractionDigits: 2 })}
              </span>
            </Link>
          </div>
        )}

        <main className="flex-1 min-w-0 pb-20 lg:pb-0">
          {children}
        </main>
      </div>

      {/* ── Mobile Bottom Navigation Bar ───────────────────────────────────── */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-gray-900/95 backdrop-blur-md border-t border-gray-700 px-1 py-1.5">
        <div className="grid grid-cols-5 gap-1">
          {MOBILE_TABS.map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`flex flex-col items-center justify-center py-1 rounded-lg text-[10px] font-medium transition-colors ${
                  active ? 'text-blue-400 bg-blue-500/10' : 'text-gray-400 hover:text-white'
                }`}
              >
                <NavIcon path={tab.icon} />
                <span className="mt-0.5 truncate">{tab.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className={`flex flex-col items-center justify-center py-1 rounded-lg text-[10px] font-medium transition-colors ${
              pathname === '/settings'
                ? 'text-blue-400 bg-blue-500/10'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <NavIcon path="M4 6h16M4 12h16M4 18h16" />
            <span className="mt-0.5 truncate">More</span>
          </button>
        </div>
      </nav>

      {/* ── Mobile Slide-over Drawer ───────────────────────────────────────── */}
      <div
        onClick={() => setMobileOpen(false)}
        className={`lg:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm transition-opacity duration-200 ${
          mobileOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />
      <aside
        className={`lg:hidden fixed top-0 left-0 z-50 h-full w-72 max-w-[82%] bg-gray-900 border-r border-gray-700 shadow-2xl flex flex-col transform transition-transform duration-200 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-14 px-4 flex items-center justify-between border-b border-gray-700">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center">
              <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
              </svg>
            </div>
            <div>
              <p className="text-sm font-bold text-white leading-tight">Bala</p>
              <p className="text-[11px] text-cyan-400 font-semibold leading-tight">
                Goal ${goalTarget.toLocaleString()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {renderNavLinks(true)}

        <div className="p-3 border-t border-gray-700 space-y-2">
          <ForceCloseAllButton compact onDone={() => setMobileOpen(false)} />
          <ForceCloseAllButton zero compact onDone={() => setMobileOpen(false)} />
        </div>
      </aside>
    </div>
  );
}
