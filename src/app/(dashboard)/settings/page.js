'use client';

import { useState, useEffect, useMemo } from 'react';
import { usePortfolioSettings } from '@/lib/settings';
import { useBackendFuturesStream } from '@/lib/backendWS';
import { formatCurrency } from '@/lib/utils';
import LoadingSpinner from '@/components/LoadingSpinner';
import SettingsLock from '@/components/SettingsLock';
import SettingsIcon from '@/components/settings/SettingsIcon';
import OverviewSection from '@/components/settings/OverviewSection';
import RiskSection from '@/components/settings/RiskSection';
import TradingSection from '@/components/settings/TradingSection';
import AlarmSection from '@/components/settings/AlarmSection';
import AppearanceSection from '@/components/settings/AppearanceSection';
import SecuritySection from '@/components/settings/SecuritySection';
import { EDITABLE_SECTIONS, NAV_ITEMS } from '@/components/settings/fields';

export default function SettingsPage() {
  const { settings, loading, saving, error, save, reset } = usePortfolioSettings();
  const { account, positions } = useBackendFuturesStream();

  const [form, setForm] = useState(settings);
  const [savedFlash, setSavedFlash] = useState(false);
  const [activeSection, setActiveSection] = useState('overview');
  const [spotTotal, setSpotTotal] = useState(null);
  const [banInfo, setBanInfo] = useState({ banUntil: 0, remainingMs: 0, fetchedAt: 0 });
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [unlocked, setUnlocked] = useState(() => {
    try {
      return sessionStorage.getItem('settingsUnlocked') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    fetch('/api/spot')
      .then((r) => r.json())
      .then((j) => {
        if (j?.success) setSpotTotal(j.data?.totalValue ?? 0);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const loadBanStatus = () => {
      fetch('/api/futures?type=banStatus')
        .then((r) => r.json())
        .then((j) => {
          if (j?.success) {
            const now = Date.now();
            setBanInfo({
              banUntil: j.data?.banUntil || 0,
              remainingMs: j.data?.remainingMs || 0,
              fetchedAt: now,
            });
            setNowMs(now);
          }
        })
        .catch(() => {});
    };
    loadBanStatus();
    const pollId = setInterval(loadBanStatus, 30_000);
    return () => clearInterval(pollId);
  }, []);

  useEffect(() => {
    if (!banInfo.remainingMs) return;
    const tickId = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tickId);
  }, [banInfo.remainingMs]);

  // Ensure default Settings lock password is seeded server-side (no-op if already set).
  useEffect(() => {
    fetch('/api/settings-auth?scope=settings').catch(() => {});
  }, []);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(settings),
    [form, settings],
  );

  const isTestnet = process.env.NEXT_PUBLIC_BINANCE_TESTNET === 'true';
  const wallet = account?.totalWalletBalance || 0;
  const openPositions = positions?.length || 0;
  const banRemainingMs = banInfo.remainingMs > 0
    ? Math.max(0, banInfo.remainingMs - Math.max(0, nowMs - banInfo.fetchedAt))
    : 0;
  const banUntil = banInfo.banUntil;

  const handleChange = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    const ok = await save(form);
    if (ok) {
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2500);
    }
  };

  const handleReset = async () => {
    if (confirm('Reset all portfolio settings to defaults?')) {
      await reset();
    }
  };

  const handleLock = () => {
    setUnlocked(false);
    try {
      const token = sessionStorage.getItem('settingsToken');
      sessionStorage.removeItem('settingsUnlocked');
      sessionStorage.removeItem('settingsToken');
      if (token) {
        fetch('/api/settings-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'logout', scope: 'settings', token }),
        }).catch(() => {});
      }
    } catch {}
    setActiveSection('overview');
  };

  const handleSiteLogout = () => {
    try {
      const raw = localStorage.getItem('site_auth_session');
      const token = raw ? JSON.parse(raw)?.token : '';
      localStorage.removeItem('site_auth_session');
      if (token) {
        fetch('/api/settings-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'logout', scope: 'site', token }),
        }).catch(() => {});
      }
      window.dispatchEvent(new Event('site-auth-logout'));
    } catch {}
  };

  if (!unlocked) {
    return (
      <SettingsLock
        onUnlock={(token) => {
          setUnlocked(true);
          try {
            sessionStorage.setItem('settingsUnlocked', '1');
            if (token) sessionStorage.setItem('settingsToken', token);
          } catch {}
        }}
      />
    );
  }

  if (loading) {
    return <LoadingSpinner text="Loading settings..." />;
  }

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-5 md:py-8">
      {/* Top Header Banner */}
      <header className="mb-6 rounded-2xl border border-gray-700/80 bg-gray-800/50 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Control Center
            </h1>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium border ${
                isTestnet
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {isTestnet ? 'Testnet' : 'Live'}
            </span>
            {banRemainingMs > 0 && (
              <span className="rounded-full px-2.5 py-0.5 text-[11px] font-medium border border-red-500/40 bg-red-500/10 text-red-300 tabular-nums">
                IP Ban: {Math.ceil(banRemainingMs / 1000)}s left
              </span>
            )}
          </div>
          <p className="text-gray-400 text-xs sm:text-sm mt-1">
            Configure risk guardrails, trading defaults, alerts, and dashboard appearance.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden sm:flex items-center gap-3 rounded-xl border border-gray-700/80 bg-gray-900/60 px-3.5 py-2 text-xs">
            <div>
              <span className="text-gray-500 block text-[10px] uppercase tracking-wider">Futures</span>
              <span className="text-white font-semibold tabular-nums">{formatCurrency(wallet)}</span>
            </div>
            <div className="h-6 w-px bg-gray-700" />
            <div>
              <span className="text-gray-500 block text-[10px] uppercase tracking-wider">Spot</span>
              <span className="text-emerald-300 font-semibold tabular-nums">
                {spotTotal === null ? '…' : formatCurrency(spotTotal)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLock}
            title="Lock settings"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-700 bg-gray-900/70 hover:bg-gray-700 text-gray-200 text-xs sm:text-sm font-medium transition-colors"
          >
            <SettingsIcon name="lock" className="w-3.5 h-3.5" />
            Lock
          </button>
        </div>
      </header>

      <div className="flex flex-col lg:flex-row gap-6">
        {/* Sidebar Navigation */}
        <aside className="lg:w-64 lg:flex-shrink-0">
          <nav className="lg:sticky lg:top-24 flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible rounded-2xl border border-gray-700/80 bg-gray-800/40 p-2">
            {NAV_ITEMS.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={`group flex items-center gap-3 whitespace-nowrap lg:whitespace-normal text-left px-3 py-2.5 rounded-xl transition-all ${
                    active
                      ? 'bg-blue-600 text-white shadow-lg shadow-blue-950/30'
                      : 'text-gray-300 hover:text-white hover:bg-gray-700/50'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                      active
                        ? 'bg-white/15 text-white'
                        : 'bg-gray-900/60 text-gray-400 group-hover:text-white'
                    }`}
                  >
                    <SettingsIcon name={item.icon} className="w-4 h-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium leading-tight">{item.label}</span>
                    <span
                      className={`hidden lg:block text-[11px] mt-0.5 truncate ${
                        active ? 'text-blue-100' : 'text-gray-500'
                      }`}
                    >
                      {item.desc}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Active Section Content */}
        <main className="flex-1 min-w-0">
          {activeSection === 'overview' && (
            <OverviewSection
              account={account}
              positions={positions}
              spotTotal={spotTotal}
              form={form}
              isTestnet={isTestnet}
              banUntil={banUntil}
              banRemainingMs={banRemainingMs}
              onNavigate={setActiveSection}
            />
          )}

          {activeSection === 'risk' && (
            <RiskSection
              form={form}
              openPositions={openPositions}
              onChange={handleChange}
            />
          )}

          {activeSection === 'trading' && (
            <TradingSection
              form={form}
              wallet={wallet}
              onChange={handleChange}
            />
          )}

          {activeSection === 'alarm' && (
            <AlarmSection form={form} onChange={handleChange} />
          )}

          {activeSection === 'appearance' && <AppearanceSection />}

          {activeSection === 'security' && <SecuritySection onLock={handleLock} onSiteLogout={handleSiteLogout} />}

          {/* Floating Save Bar */}
          {(EDITABLE_SECTIONS.has(activeSection) || isDirty) && (
            <div className="sticky bottom-3 z-20 mt-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-700 bg-gray-900/95 backdrop-blur-md px-4 py-3 shadow-2xl">
                <div className="text-xs sm:text-sm">
                  {error ? (
                    <span className="text-red-400">{error}</span>
                  ) : savedFlash ? (
                    <span className="text-emerald-400 font-medium">✓ Settings saved</span>
                  ) : isDirty ? (
                    <span className="text-amber-300 font-medium">● Unsaved changes</span>
                  ) : (
                    <span className="text-gray-500">All changes synced</span>
                  )}
                </div>

                <div className="flex items-center gap-2.5 ml-auto">
                  <button
                    type="button"
                    onClick={handleReset}
                    disabled={saving}
                    className="px-3.5 py-2 rounded-xl text-xs sm:text-sm border border-gray-700 text-gray-300 hover:bg-gray-800 disabled:opacity-50 transition-colors"
                  >
                    Reset Defaults
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving}
                    className="px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition-colors"
                  >
                    {saving ? 'Saving…' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
