'use client';

import ForceCloseAllButton from '@/components/ForceCloseAllButton';
import { BASE_BALANCE_FIELDS } from './fields';
import { SectionHeader, SettingInput, SettingToggle } from './SettingsControls';

export default function RiskSection({ form, openPositions, onChange }) {
  return (
    <div className="space-y-5">
      {/* Circuit Breaker & Emergency Actions */}
      <section className="rounded-2xl border border-red-500/30 bg-gray-800/50 p-5 md:p-6">
        <SectionHeader
          title="Circuit Breaker & Risk Actions"
          description="Control how the system reacts when daily loss limits are reached. Positions at 20x or higher leverage are never auto-closed (huge-order exception)."
          badge={
            <span className="rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-0.5 text-[11px] font-medium text-red-300">
              {openPositions} open
            </span>
          }
        />

        <div className="space-y-3 mb-5">
          <SettingToggle
            checked={Number(form.autoCloseOnBreaker) === 1}
            onChange={(val) => onChange('autoCloseOnBreaker', val ? 1 : 0)}
            tone="red"
            title="Auto-close all positions when daily loss limit is hit"
            description={`When today's loss reaches ${form.dailyLossLimitPercent}% of margin, close every position under 20x automatically. Save settings to apply.`}
          />

          <SettingToggle
            checked={Number(form.allowOrdersAfterBreach) === 1}
            onChange={(val) => onChange('allowOrdersAfterBreach', val ? 1 : 0)}
            tone="amber"
            title="Allow new orders after daily limit is breached"
            description={`Override the circuit breaker — new orders (any leverage) are allowed even after today's loss passes ${form.dailyLossLimitPercent}%. Use with discipline.`}
          />
        </div>

        <div className="rounded-xl border border-red-500/20 bg-red-950/15 p-4">
          <p className="text-xs font-semibold text-red-300 uppercase tracking-wider mb-2">
            Emergency Exit Controls
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <ForceCloseAllButton />
            <ForceCloseAllButton zero />
            <span className="text-gray-400 text-xs">
              Force Close skips 5x+ positions; Zero Order Close exits everything.
            </span>
          </div>
        </div>
      </section>

      {/* Base Balance Protection */}
      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6">
        <SectionHeader
          title="Base Balance Protection"
          description="Hard equity floor protection enforced across the dashboard and 24/7 bulk watcher."
        />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 mb-4">
          {BASE_BALANCE_FIELDS.map((field) => (
            <SettingInput
              key={field.key}
              field={field}
              value={form[field.key]}
              onChange={onChange}
            />
          ))}
        </div>

        <SettingToggle
          checked={Number(form.baseBalanceAutoClose) === 1}
          onChange={(val) => onChange('baseBalanceAutoClose', val ? 1 : 0)}
          tone="red"
          title="Force-exit all positions when base balance is reached"
          description={`When overall balance (wallet + live PnL) drops to ${
            form.baseBalance ? `$${form.baseBalance}` : 'the base balance'
          }, every running order is market-closed with no exceptions — including 20x+ positions.`}
        />
      </section>
    </div>
  );
}
