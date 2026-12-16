'use client';

import { memo } from 'react';

const SectionCard = memo(function SectionCard({ title, action, children, className = '' }) {
  return (
    <div className={`bg-gray-900/80 rounded-2xl border border-gray-700/60 p-4 ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-2 mb-3">
          {title && <h3 className="text-sm font-semibold text-white">{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </div>
  );
});

export default SectionCard;
