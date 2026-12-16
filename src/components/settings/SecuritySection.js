'use client';

import ChangePasswordForm from '@/components/ChangePasswordForm';
import { SectionHeader } from './SettingsControls';

export default function SecuritySection({ onLock }) {
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6">
        <SectionHeader
          title="Settings Password"
          description="Update the password required to unlock this Settings area. You must enter the current password to set a new one."
        />
        <div className="max-w-md rounded-xl border border-gray-700/80 bg-gray-900/50 p-4">
          <ChangePasswordForm />
        </div>
      </section>

      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-white">Session Lock</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Immediately lock Settings and revoke your current unlock token.
          </p>
        </div>
        <button
          type="button"
          onClick={onLock}
          className="px-4 py-2 rounded-xl bg-gray-700 hover:bg-gray-600 text-white text-sm font-medium transition-colors"
        >
          Lock Settings Now
        </button>
      </section>
    </div>
  );
}
