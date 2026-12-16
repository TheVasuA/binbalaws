'use client';

import { memo } from 'react';

const StatCard = memo(function StatCard({ label, value, sub, color = 'text-white', className = '' }) {
  return (
    <div className={`bg-gray-900/90 rounded-2xl border border-gray-700/60 p-3.5 sm:p-4 shadow ${className}`}>
      <p className="text-gray-400 text-[11px] uppercase tracking-wider mb-1">{label}</p>
      <p className={`text-lg sm:text-xl font-bold tabular-nums truncate ${color}`}>{value}</p>
      {sub && <p className="text-gray-500 text-[11px] mt-1 tabular-nums truncate">{sub}</p>}
    </div>
  );
});

export default StatCard;
