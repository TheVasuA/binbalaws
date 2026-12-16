'use client';

export function SectionHeader({ title, description, badge }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
      <div>
        <div className="flex items-center gap-2.5">
          <h2 className="text-lg font-semibold text-white tracking-tight">{title}</h2>
          {badge}
        </div>
        {description && (
          <p className="text-gray-400 text-xs mt-1 leading-relaxed">{description}</p>
        )}
      </div>
    </div>
  );
}

export function SettingInput({ field, value, onChange }) {
  return (
    <div className="group rounded-xl border border-gray-700/80 bg-gray-900/50 p-3.5 transition-colors focus-within:border-blue-500/70">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label className="text-sm font-medium text-gray-200">{field.label}</label>
        <span className="shrink-0 rounded-md bg-gray-800 border border-gray-700 px-2 py-0.5 text-[11px] font-medium text-gray-400">
          {field.unit}
        </span>
      </div>
      <input
        type="number"
        min={field.min}
        max={field.max}
        step={field.step}
        value={value ?? ''}
        onChange={(e) => onChange(field.key, e.target.value)}
        className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm font-medium focus:outline-none focus:border-blue-500 tabular-nums transition-colors"
      />
      {field.help && (
        <p className="text-gray-500 text-[11px] mt-1.5 leading-relaxed">{field.help}</p>
      )}
    </div>
  );
}

export function SettingToggle({ checked, onChange, title, description, tone = 'blue' }) {
  const activeBg =
    tone === 'red'
      ? 'bg-red-500'
      : tone === 'amber'
        ? 'bg-amber-500'
        : tone === 'emerald'
          ? 'bg-emerald-500'
          : 'bg-blue-600';

  const activeBorder =
    tone === 'red'
      ? 'border-red-500/40 bg-red-500/5'
      : tone === 'amber'
        ? 'border-amber-500/40 bg-amber-500/5'
        : tone === 'emerald'
          ? 'border-emerald-500/40 bg-emerald-500/5'
          : 'border-blue-500/40 bg-blue-500/5';

  return (
    <label
      className={`flex items-start justify-between gap-4 rounded-xl border p-4 cursor-pointer transition-all ${
        checked ? activeBorder : 'border-gray-700/80 bg-gray-900/40 hover:border-gray-600'
      }`}
    >
      <div className="min-w-0">
        <span className="block text-sm font-medium text-gray-100">{title}</span>
        {description && (
          <span className="block text-xs text-gray-400 mt-1 leading-relaxed">{description}</span>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none ${
          checked ? activeBg : 'bg-gray-700'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </label>
  );
}
