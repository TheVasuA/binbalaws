'use client';

import { useState, useEffect } from 'react';
import { usePortfolioSettings } from '@/lib/settings';
import { useBackendFuturesStream } from '@/lib/backendWS';
import { useTheme, useWallpaper } from '@/lib/theme';
import { WALLPAPERS } from '@/lib/wallpapers';
import { formatCurrency } from '@/lib/utils';
import { ALARM_TONES, previewAlarmTone, setAlarmTone } from '@/lib/notify';
import LoadingSpinner from '@/components/LoadingSpinner';
import ForceCloseAllButton from '@/components/ForceCloseAllButton';
import SettingsLock from '@/components/SettingsLock';
import ChangePasswordForm from '@/components/ChangePasswordForm';

// Field definitions drive the form so it stays in sync with the settings model.
const FIELDS = [
  {
    key: 'startingBalance',
    label: 'Starting Balance',
    unit: 'USD',
    step: '10',
    min: 0,
    help: 'Initial balance for the Goal Tracker ladder (0 = use current/saved balance).',
  },
  {
    key: 'goalTarget',
    label: 'Goal Target',
    unit: 'USD',
    step: '100',
    min: 0,
    help: 'The account balance you are compounding toward.',
  },
  {
    key: 'compoundPercent',
    label: 'Compound % per Trade',
    unit: '%',
    step: '0.1',
    min: 0,
    help: 'Target gain per trade used to project the milestone ladder.',
  },
  {
    key: 'riskPerTradePercent',
    label: 'Risk per Trade',
    unit: '% of wallet',
    step: '0.1',
    min: 0,
    help: 'How much of the wallet you are willing to lose on a single stop loss.',
  },
  {
    key: 'defaultLeverage',
    label: 'Default Leverage',
    unit: 'x',
    step: '1',
    min: 1,
    help: 'Leverage pre-filled when opening a new futures order.',
  },
  {
    key: 'maxLeverageWarn',
    label: 'High-Leverage Warning',
    unit: 'x',
    step: '1',
    min: 1,
    help: 'Positions at or above this leverage are flagged as high risk.',
  },
  {
    key: 'maxOpenPositions',
    label: 'Max Open Positions',
    unit: 'positions',
    step: '1',
    min: 1,
    help: 'A danger badge appears in the header when open positions exceed this.',
  },
  {
    key: 'dailyLossLimitPercent',
    label: 'Daily Loss Circuit Breaker',
    unit: '% of margin',
    step: '0.5',
    min: 0,
    help: "Once today's realized loss reaches this % of margin balance, new orders are blocked.",
  },
  {
    key: 'alarmLossPercent',
    label: 'Daily Loss Alarm',
    unit: '% of margin',
    step: '0.5',
    min: 0,
    help: 'Beep + alert (early warning) when daily loss reaches this % — set below the circuit breaker.',
  },
  {
    key: 'inrRate',
    label: 'USD → INR Rate',
    unit: '₹/$',
    step: '0.5',
    min: 0,
    help: 'Multiplier used to show PnL in rupees.',
  },
  {
    key: 'baseBalance',
    label: 'Base Balance Protection',
    unit: 'USD',
    step: '100',
    min: 0,
    help: 'Close all positions without asking once overall balance reaches this.',
  },
  {
    key: 'baseBalanceAlarmPercent',
    label: 'Base Balance Alarm %',
    unit: '% above',
    step: '1',
    min: 0,
    help: 'Alarm fires when balance drops to this % above base. E.g. base 600 + 10% → alarm at 660. Sounds for 15 min.',
  },
  {
    key: 'baseBalanceProfitPercent',
    label: 'Daily Profit % added to Base',
    unit: '%',
    step: '1',
    min: 0,
    help: 'Today profit % added to base balance next day.',
  },
  {
    key: 'orderAlertMinutes',
    label: 'Order Alert Duration',
    unit: 'minutes',
    step: '1',
    min: 1,
    help: 'New-order alarm stays active this long (dismiss manually or auto-clears).',
  },
  {
    key: 'orderAlertBeep',
    label: 'Order Alert Beep',
    unit: '0/1',
    step: '1',
    min: 0,
    max: 1,
    help: 'Beep when a new order is placed.',
  },
  {
    key: 'maxOpenOrders',
    label: 'Max Open Orders',
    unit: 'orders',
    step: '1',
    min: 1,
    help: 'Warning when open orders reach this count.',
  },
];

// Sections whose content is a settings form — these show the persistent Save bar.
const EDITABLE_SECTIONS = new Set(['preferences', 'base-balance', 'alarm']);

export default function SettingsPage() {
  const { settings, loading, saving, error, save, reset } = usePortfolioSettings();
  const { account, positions } = useBackendFuturesStream();
  const { theme, setTheme, themes } = useTheme();
  const { wallpaper, opacity, setWallpaper, setOpacity } = useWallpaper();

  const [form, setForm] = useState(settings);
  const [savedFlash, setSavedFlash] = useState(false);
  const [activeSection, setActiveSection] = useState('risk-actions');
  const [spotTotal, setSpotTotal] = useState(null);

  // Settings are password-locked. "Unlocked" persists for the browser session so
  // navigating away and back keeps you logged in until the tab is closed or you
  // press Lock. The actual password check happens server-side (/api/settings-auth).
  const [unlocked, setUnlocked] = useState(() => {
    try { return sessionStorage.getItem('settingsUnlocked') === '1'; } catch { return false; }
  });

  useEffect(() => {
    fetch('/api/spot')
      .then((r) => r.json())
      .then((j) => {
        if (j?.success) setSpotTotal(j.data?.totalValue ?? 0);
      })
      .catch(() => {});
  }, []);

  // Ensure the default lock password is seeded server-side (no-op if already set).
  useEffect(() => { fetch('/api/settings-auth').catch(() => {}); }, []);

  // Sync local form when settings load/change from the server.
  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const isTestnet = process.env.NEXT_PUBLIC_BINANCE_TESTNET === 'true';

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
      // Revoke the server-side session immediately so the token can't be reused.
      if (token) {
        fetch('/api/settings-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'logout', token }),
        }).catch(() => {});
      }
    } catch {}
    setActiveSection('risk-actions');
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

  // Derived, read-only account snapshot for context.
  const wallet = account?.totalWalletBalance || 0;
  const openPositions = positions?.length || 0;
  const highLevCount = (positions || []).filter(
    (p) => (p.leverage || 0) >= (Number(form.maxLeverageWarn) || 20),
  ).length;
  const riskPerTradeUsd = wallet * ((Number(form.riskPerTradePercent) || 0) / 100);

  const navLinks = [
    { id: 'risk-actions', label: '⛔ Risk Actions' },
    { id: 'account-status', label: '📡 Account' },
    { id: 'theme', label: '🎨 Theme' },
    { id: 'wallpaper', label: '🖼 Wallpaper' },
    { id: 'preferences', label: '🛠 Preferences' },
    { id: 'base-balance', label: '🛡 Base Balance' },
    { id: 'alarm', label: '🔔 Alarm' },
    { id: 'security', label: '🔐 Security' },
  ];

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-4 md:py-8">
      {/* Header */}
      <div className="mb-6 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-white">⚙️ Settings</h1>
          <p className="text-gray-500 text-sm mt-1">
            Portfolio goals, risk defaults and display preferences.
          </p>
        </div>
        <button
          onClick={handleLock}
          title="Lock settings"
          className="shrink-0 px-3 py-2 rounded-lg bg-gray-700 hover:bg-gray-600 text-white text-sm font-medium"
        >
          🔒 Lock
        </button>
      </div>

      <div className="flex flex-col md:flex-row gap-6">
        {/* Left sidebar nav — switches which section is shown */}
        <aside className="md:w-52 md:flex-shrink-0">
          <nav className="md:sticky md:top-24 flex md:flex-col gap-1 overflow-x-auto md:overflow-visible bg-gray-800/40 rounded-xl border border-gray-700 p-2">
            {navLinks.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setActiveSection(l.id)}
                className={`whitespace-nowrap text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                  activeSection === l.id
                    ? 'bg-blue-600 text-white font-medium'
                    : 'text-gray-300 hover:text-white hover:bg-gray-700/60'
                }`}
              >
                {l.label}
              </button>
            ))} 
            <div className="mt-2 px-3 py-2 text-xs text-green-400 font-semibold">
              Spot: {spotTotal === null ? 'Loading…' : formatCurrency(spotTotal)}
            </div>
          </nav>
        </aside>

        {/* Content column — only the active section renders */}
        <div className="flex-1 min-w-0">

      {/* Risk Actions */}
      {activeSection === 'risk-actions' && (
      <section className="mb-6 bg-gray-800/50 rounded-xl border border-red-700/40 p-4 md:p-6">
        <h2 className="text-lg font-semibold text-white mb-1">Risk Actions</h2>
        <p className="text-gray-500 text-xs mb-4">
          Positions at <span className="text-yellow-300 font-semibold">20x or higher</span> leverage
          are never auto-closed (huge-order exception).
        </p>

        {/* Auto-close on circuit breaker toggle */}
        <label className="flex items-start gap-3 cursor-pointer mb-4">
          <input
            type="checkbox"
            checked={Number(form.autoCloseOnBreaker) === 1}
            onChange={(e) => handleChange('autoCloseOnBreaker', e.target.checked ? 1 : 0)}
            className="mt-0.5 h-4 w-4 accent-red-500"
          />
          <span>
            <span className="text-sm text-gray-200 font-medium">
              Auto-close all positions when daily loss limit is hit
            </span>
            <span className="block text-gray-500 text-xs mt-0.5">
              When today&apos;s loss reaches {form.dailyLossLimitPercent}% of margin, close every
              position under 20x automatically. Save settings to apply.
            </span>
          </span>
        </label>

        {/* Override: allow new orders even after the daily limit is breached */}
        <label className="flex items-start gap-3 cursor-pointer mb-4">
          <input
            type="checkbox"
            checked={Number(form.allowOrdersAfterBreach) === 1}
            onChange={(e) => handleChange('allowOrdersAfterBreach', e.target.checked ? 1 : 0)}
            className="mt-0.5 h-4 w-4 accent-yellow-500"
          />
          <span>
            <span className="text-sm text-gray-200 font-medium">
              Allow new orders after daily limit is breached
            </span>
            <span className="block text-gray-500 text-xs mt-0.5">
              Override the circuit breaker — new orders (any leverage) are allowed even
              after today&apos;s loss passes {form.dailyLossLimitPercent}%. Use with discipline.
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <ForceCloseAllButton />
          <ForceCloseAllButton zero />
          <span className="text-gray-500 text-xs">
            {openPositions} open position{openPositions === 1 ? '' : 's'}. Force Close skips 20x+;
            Zero Order Close exits everything.
          </span>
        </div>
      </section>
      )}

      {/* Account status (read-only) */}
      {activeSection === 'account-status' && (
      <section className="mb-6 grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-3">
          <p className="text-gray-500 text-xs mb-1">API Connection</p>
          <p className="text-green-400 font-semibold text-sm flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
            {account ? 'Connected' : 'Connecting…'}
          </p>
        </div>
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-3">
          <p className="text-gray-500 text-xs mb-1">Environment</p>
          <p className={`font-semibold text-sm ${isTestnet ? 'text-yellow-400' : 'text-blue-400'}`}>
            {isTestnet ? 'Testnet' : 'Mainnet (Live)'}
          </p>
        </div>
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-3">
          <p className="text-gray-500 text-xs mb-1">Wallet Balance</p>
          <p className="text-white font-semibold text-sm tabular-nums">{formatCurrency(wallet)}</p>
        </div>
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-3">
          <p className="text-gray-500 text-xs mb-1">Open Positions</p>
          <p className="text-white font-semibold text-sm">
            {openPositions}
            {highLevCount > 0 && (
              <span className="text-red-400 text-xs ml-2">{highLevCount} high-lev</span>
            )}
          </p>
        </div>
      </section>

      )}

      {/* Theme switcher */}
      {activeSection === 'theme' && (
      <section className="mb-6 bg-gray-800/50 rounded-xl border border-gray-700 p-4 md:p-6">
        <h2 className="text-lg font-semibold text-white mb-1">Theme</h2>
        <p className="text-gray-500 text-xs mb-4">
          Pick a look for the dashboard. Applies instantly and is remembered on this device.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {themes.map((t) => {
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className={`group relative rounded-xl border p-3 text-left transition-all ${
                  active
                    ? 'border-blue-500 ring-2 ring-blue-500/40'
                    : 'border-gray-700 hover:border-gray-500'
                }`}
              >
                <div
                  className="h-12 w-full rounded-lg mb-2 border border-white/10"
                  style={{ background: t.swatch }}
                />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-200">{t.name}</span>
                  {active && <span className="text-blue-400 text-xs font-semibold">✓</span>}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      )}

      {/* Wallpaper picker */}
      {activeSection === 'wallpaper' && (
      <section className="mb-6 bg-gray-800/50 rounded-xl border border-gray-700 p-4 md:p-6">
        <h2 className="text-lg font-semibold text-white mb-1">Wallpaper</h2>
        <p className="text-gray-500 text-xs mb-4">
          Nature, galaxy and calm backdrops shown faintly behind the dashboard. Applies instantly.
        </p>

        {/* Opacity slider */}
        <div className="flex items-center gap-3 mb-4">
          <span className="text-sm text-gray-300 whitespace-nowrap">Opacity</span>
          <input
            type="range"
            min="0"
            max="60"
            step="1"
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="flex-1 accent-blue-500 cursor-pointer"
          />
          <span className="text-sm text-gray-400 w-10 tabular-nums text-right">{opacity}%</span>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
          {/* None option */}
          <button
            type="button"
            onClick={() => setWallpaper('')}
            className={`relative aspect-video rounded-lg border flex items-center justify-center text-xs text-gray-300 transition-all ${
              !wallpaper ? 'border-blue-500 ring-2 ring-blue-500/40' : 'border-gray-700 hover:border-gray-500'
            }`}
          >
            None
          </button>
          {WALLPAPERS.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => setWallpaper(w.url)}
              title={w.cat}
              className={`relative aspect-video rounded-lg overflow-hidden border transition-all ${
                wallpaper === w.url ? 'border-blue-500 ring-2 ring-blue-500/40' : 'border-gray-700 hover:border-gray-500'
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={w.thumb} alt={w.cat} loading="lazy" className="w-full h-full object-cover" />
              {wallpaper === w.url && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-white text-lg">✓</span>
              )}
              <span className="absolute bottom-0 left-0 right-0 bg-black/50 text-[10px] text-gray-200 px-1 py-0.5 text-center">
                {w.cat}
              </span>
            </button>
          ))}
        </div>
        <p className="text-gray-600 text-[11px] mt-3">
          Photos from Unsplash — free to use under the Unsplash License.
        </p>
      </section>
      )}

      {activeSection === 'base-balance' && (
      <section className="bg-gray-800/50 rounded-xl border border-gray-700 p-4 md:p-6">
        <h2 className="text-lg font-semibold text-white mb-4">Base Balance Protection</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {['baseBalance','baseBalanceAlarmPercent','baseBalanceProfitPercent'].map((k) => {
            const f = FIELDS.find((x) => x.key === k);
            return (
              <div key={f.key}>
                <label className="block text-sm text-gray-300 mb-1">
                  {f.label} <span className="text-gray-500">({f.unit})</span>
                </label>
                <input
                  type="number"
                  min={f.min}
                  step={f.step}
                  value={form[f.key] ?? ''}
                  onChange={(e) => handleChange(f.key, e.target.value)}
                  className="w-full bg-gray-900 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-blue-500 tabular-nums"
                />
                <p className="text-gray-500 text-xs mt-1">{f.help}</p>
              </div>
            );
          })}
        </div>

        {/* Force-exit toggle: close EVERY running order (incl. 20x+) on contact */}
        <label className="flex items-start gap-3 cursor-pointer mt-5">
          <input
            type="checkbox"
            checked={Number(form.baseBalanceAutoClose) === 1}
            onChange={(e) => handleChange('baseBalanceAutoClose', e.target.checked ? 1 : 0)}
            className="mt-0.5 h-4 w-4 accent-red-500"
          />
          <span>
            <span className="text-sm text-gray-200 font-medium">
              Force-exit all positions when base balance is reached
            </span>
            <span className="block text-gray-500 text-xs mt-0.5">
              When overall balance (wallet + live PnL) drops to {form.baseBalance ? `$${form.baseBalance}` : 'the base balance'}, every running order is
              market-closed with no exceptions — including 20x+ positions. The bulk-watcher enforces this 24/7 too. Save settings to apply.
            </span>
          </span>
        </label>
      </section>
      )}

      {/* Settings form */}
      {activeSection === 'preferences' && (
      <section className="bg-gray-800/50 rounded-xl border border-gray-700 p-4 md:p-6">
        <h2 className="text-lg font-semibold text-white mb-4">Portfolio Preferences</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {FIELDS.map((f) => (
            <div key={f.key}>
              <label className="block text-sm text-gray-300 mb-1">
                {f.label} <span className="text-gray-500">({f.unit})</span>
              </label>
              <input
                type="number"
                min={f.min}
                step={f.step}
                value={form[f.key] ?? ''}
                onChange={(e) => handleChange(f.key, e.target.value)}
                className="w-full bg-gray-900 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-blue-500 tabular-nums"
              />
              <p className="text-gray-500 text-xs mt-1">{f.help}</p>
            </div>
          ))}
        </div>

        {/* Live helper based on current inputs */}
        <div className="mt-5 rounded-lg bg-gray-900/70 border border-gray-700 p-3 text-xs text-gray-400 space-y-1">
          <p>
            Risk per trade at current wallet:{' '}
            <span className="text-red-300 font-semibold">{formatCurrency(riskPerTradeUsd)}</span>
          </p>
          <p>
            Goal:{' '}
            <span className="text-green-300 font-semibold">
              {formatCurrency(Number(form.goalTarget) || 0)}
            </span>{' '}
            · compounding{' '}
            <span className="text-blue-300 font-semibold">{form.compoundPercent}%</span> per trade
          </p>
        </div>

      </section>
      )}

      {activeSection === 'alarm' && (
      <section className="bg-gray-800/50 rounded-xl border border-gray-700 p-4 md:p-6">
        <h2 className="text-lg font-semibold text-white mb-1">Alarm</h2>
        <p className="text-gray-500 text-xs mb-4">
          The continuous alarm sounds repeatedly (for ~15 minutes) on critical alerts
          like approaching the base balance floor. Pick a tone and preview it.
        </p>

        {/* Enable / disable the continuous alarm */}
        <label className="flex items-start gap-3 cursor-pointer mb-5">
          <input
            type="checkbox"
            checked={Number(form.continuousAlarmEnabled) === 1}
            onChange={(e) => handleChange('continuousAlarmEnabled', e.target.checked ? 1 : 0)}
            className="mt-0.5 h-4 w-4 accent-green-500"
          />
          <span>
            <span className="text-sm text-gray-200 font-medium">
              Enable continuous alarm
            </span>
            <span className="block text-gray-500 text-xs mt-0.5">
              When off, critical alerts still show a toast but won&apos;t sound the repeating alarm.
            </span>
          </span>
        </label>

        {/* Alarm duration (minutes) */}
        <div className="mb-5 max-w-[200px]">
          <label className="block text-sm text-gray-300 mb-1">
            Alarm duration <span className="text-gray-500">(minutes)</span>
          </label>
          <input
            type="number" min="1" max="120" step="1"
            value={form.continuousAlarmMinutes ?? ''}
            onChange={(e) => handleChange('continuousAlarmMinutes', e.target.value)}
            className="w-full bg-gray-900 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-blue-500 tabular-nums"
          />
          <p className="text-gray-500 text-xs mt-1">How long the repeating alarm keeps sounding (1–120 min).</p>
        </div>

        {/* 10-tone picker with preview */}
        <p className="text-sm text-gray-300 mb-2">Alarm tone</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {ALARM_TONES.map((tone) => {
            const selected = (form.alarmTone || 'classic') === tone.id;
            return (
              <div
                key={tone.id}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                  selected ? 'border-green-500/60 bg-green-500/10' : 'border-gray-600 bg-gray-900/60'
                }`}
              >
                <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                  <input
                    type="radio"
                    name="alarmTone"
                    checked={selected}
                    onChange={() => { handleChange('alarmTone', tone.id); setAlarmTone(tone.id); }}
                    className="h-4 w-4 accent-green-500"
                  />
                  <span className={`text-sm truncate ${selected ? 'text-green-200' : 'text-gray-200'}`}>{tone.name}</span>
                </label>
                <button
                  type="button"
                  onClick={() => previewAlarmTone(tone.id)}
                  className="ml-2 shrink-0 px-2.5 py-1 rounded-md text-xs border border-gray-600 text-gray-200 hover:bg-gray-700"
                >
                  ▶ Preview
                </button>
              </div>
            );
          })}
        </div>
        <p className="text-gray-500 text-[11px] mt-3">
          Tip: click anywhere on the page once first so the browser allows sound. Remember to Save.
        </p>
      </section>
      )}

      {activeSection === 'security' && (
      <section className="bg-gray-800/50 rounded-xl border border-gray-700 p-4 md:p-6">
        <h2 className="text-lg font-semibold text-white mb-1">Security</h2>
        <p className="text-gray-500 text-xs mb-4">
          Change the password used to unlock Settings. You must enter the current
          password to set a new one.
        </p>
        <div className="max-w-sm">
          <ChangePasswordForm />
        </div>
        <div className="mt-6 pt-4 border-t border-gray-700">
          <button
            onClick={handleLock}
            className="px-4 py-2 rounded-lg bg-gray-700 hover:bg-gray-600 text-white text-sm font-medium"
          >
            🔒 Lock settings now
          </button>
        </div>
      </section>
      )}

      {/* Persistent save bar — available on every section that edits settings,
          so you never lose track of the Save button when switching tabs. */}
      {EDITABLE_SECTIONS.has(activeSection) && (
        <div className="sticky bottom-0 z-20 mt-4 -mx-1 px-1">
          <div className="flex flex-wrap items-center justify-end gap-3 rounded-xl border border-gray-700 bg-gray-900/95 backdrop-blur-md px-4 py-3 shadow-2xl">
            {error && <p className="text-red-400 text-sm mr-auto">{error}</p>}
            {savedFlash && <span className="text-green-400 text-sm mr-auto">✓ Saved</span>}
            <button
              onClick={handleReset}
              disabled={saving}
              className="px-4 py-2 rounded-lg text-sm border border-gray-600 text-gray-300 hover:bg-gray-800 disabled:opacity-50 transition-colors"
            >
              Reset to Defaults
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-5 py-2 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition-colors"
            >
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
          </div>
        </div>
      )}

        </div>{/* end content column */}
      </div>{/* end flex row */}


      <footer className="text-center text-gray-500 text-xs md:text-sm py-4 mt-6">
        Settings are stored securely and apply across the dashboard.
      </footer>
    </div>
  );
}
