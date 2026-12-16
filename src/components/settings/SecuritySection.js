'use client';

import ChangePasswordForm from '@/components/ChangePasswordForm';
import { SectionHeader } from './SettingsControls';

export default function SecuritySection({ onLock }) {
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6">
        <SectionHeader
          title="Login Password"
          description="Update the password used to log in to the website. You must enter your current password to set a new one."
        />
        <div className="max-w-md rounded-xl border border-gray-700/80 bg-gray-900/50 p-4">
          <ChangePasswordForm />
        </div>
      </section>

      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-white">Website Session</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Sessions stay active until next Sunday (max 1 week). Click below to log out now.
          </p>
        </div>
        <button
          type="button"
          onClick={onLock}
          className="px-4 py-2 rounded-xl bg-gray-700 hover:bg-gray-600 text-white text-sm font-medium transition-colors"
        >
          Logout &amp; Lock Website
        </button>
      </section>
    </div>
  );
}
