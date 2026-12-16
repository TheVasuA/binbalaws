'use client';

import { formatCurrency } from '@/lib/utils';
import { GOAL_FIELDS, LOSS_LIMIT_FIELDS, POSITION_FIELDS } from './fields';
import { SectionHeader, SettingInput } from './SettingsControls';

export default function TradingSection({ form, wallet, onChange }) {
  const riskPerTradeUsd = wallet * ((Number(form.riskPerTradePercent) || 0) / 100);

  return (
    <div className="space-y-5">
      {/* Goal & Compounding */}
      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6">
        <SectionHeader
          title="Goals & Currency"
          description="Set your compounding target, starting capital, and INR conversion rate."
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {GOAL_FIELDS.map((field) => (
            <SettingInput
              key={field.key}
              field={field}
              value={form[field.key]}
              onChange={onChange}
            />
          ))}
        </div>
        <div className="mt-4 rounded-xl border border-gray-700/80 bg-gray-900/60 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
          <span>
            Goal:{' '}
            <span className="text-emerald-300 font-semibold">
              {formatCurrency(Number(form.goalTarget) || 0)}
            </span>{' '}
            · compounding{' '}
            <span className="text-blue-300 font-semibold">{form.compoundPercent}%</span> per trade
          </span>
          <span>
            Risk / trade at current wallet:{' '}
            <span className="text-red-300 font-semibold">{formatCurrency(riskPerTradeUsd)}</span>
          </span>
        </div>
      </section>

      {/* Position Sizing & Limits */}
      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6">
        <SectionHeader
          title="Position Sizing & Exposure Limits"
          description="Default leverage, per-trade risk budget, and maximum open positions or orders."
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {POSITION_FIELDS.map((field) => (
            <SettingInput
              key={field.key}
              field={field}
              value={form[field.key]}
              onChange={onChange}
            />
          ))}
        </div>
      </section>

      {/* Daily Loss Thresholds */}
      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6">
        <SectionHeader
          title="Daily Loss Thresholds"
          description="Early-warning alarm and hard circuit breaker percentages based on margin balance."
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {LOSS_LIMIT_FIELDS.map((field) => (
            <SettingInput
              key={field.key}
              field={field}
              value={form[field.key]}
              onChange={onChange}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
