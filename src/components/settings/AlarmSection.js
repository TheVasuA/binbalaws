'use client';

import { ALARM_TONES, previewAlarmTone, setAlarmTone, setAlarmMuted } from '@/lib/notify';
import { ORDER_ALERT_FIELDS } from './fields';
import { SectionHeader, SettingInput, SettingToggle } from './SettingsControls';

export default function AlarmSection({ form, onChange }) {
  return (
    <div className="space-y-5">
      {/* Order Alerts */}
      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6">
        <SectionHeader
          title="Order Alerts"
          description="Configure how long new-order alerts remain visible and whether they play a beep."
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-start">
          {ORDER_ALERT_FIELDS.map((field) => (
            <SettingInput
              key={field.key}
              field={field}
              value={form[field.key]}
              onChange={onChange}
            />
          ))}
          <SettingToggle
            checked={Number(form.orderAlertBeep) === 1}
            onChange={(val) => onChange('orderAlertBeep', val ? 1 : 0)}
            tone="blue"
            title="Order alert beep"
            description="Play a short audio chime whenever a new order is placed."
          />
        </div>
      </section>

      {/* Continuous Alarm */}
      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6">
        <SectionHeader
          title="Continuous Critical Alarm"
          description="Sounds repeatedly on critical alerts like approaching the base balance floor. Pick a tone and preview it."
        />

        <div className="mb-3.5">
          <SettingToggle
            checked={Number(form.alarmMuted) === 1}
            onChange={(val) => {
              onChange('alarmMuted', val ? 1 : 0);
              setAlarmMuted(val);
            }}
            tone="red"
            title="Mute all alarms"
            description="Silence all alarm loops and notification beeps across the dashboard. Visual toast alerts still appear."
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mb-5">
          <SettingToggle
            checked={Number(form.continuousAlarmEnabled) === 1}
            onChange={(val) => onChange('continuousAlarmEnabled', val ? 1 : 0)}
            tone="emerald"
            title="Enable continuous alarm"
            description="When off, critical alerts show a toast without repeating sound."
          />

          <SettingInput
            field={{
              key: 'continuousAlarmMinutes',
              label: 'Alarm Duration',
              unit: 'minutes',
              min: 1,
              max: 120,
              step: '1',
              help: 'How long the repeating alarm keeps sounding (1–120 min).',
            }}
            value={form.continuousAlarmMinutes}
            onChange={onChange}
          />
        </div>

        <p className="text-xs font-semibold text-gray-300 uppercase tracking-wider mb-2.5">
          Alarm Tone
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {ALARM_TONES.map((tone) => {
            const selected = (form.alarmTone || 'classic') === tone.id;
            return (
              <div
                key={tone.id}
                onClick={() => {
                  onChange('alarmTone', tone.id);
                  setAlarmTone(tone.id);
                }}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 cursor-pointer transition-all ${
                  selected
                    ? 'border-emerald-500/60 bg-emerald-500/10 ring-1 ring-emerald-500/30'
                    : 'border-gray-700/80 bg-gray-900/50 hover:border-gray-600'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                      selected ? 'border-emerald-400 bg-emerald-400' : 'border-gray-500'
                    }`}
                  >
                    {selected && <span className="w-1.5 h-1.5 rounded-full bg-gray-900" />}
                  </span>
                  <span className={`text-sm truncate ${selected ? 'text-emerald-200 font-medium' : 'text-gray-200'}`}>
                    {tone.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    previewAlarmTone(tone.id);
                  }}
                  className="ml-2 shrink-0 px-2.5 py-1 rounded-lg text-xs border border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700 transition-colors"
                >
                  ▶ Preview
                </button>
              </div>
            );
          })}
        </div>
        <p className="text-gray-500 text-[11px] mt-3">
          Tip: click anywhere on the page once first so the browser allows audio playback.
        </p>
      </section>
    </div>
  );
}
