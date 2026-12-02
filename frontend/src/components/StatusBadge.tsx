import React from 'react';
import { CANONICAL_STATUSES } from '../utils/validation';

interface StatusBadgeProps {
  status: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status }) => {
  const lower = status.trim().toLowerCase();
  const isCanonical = (CANONICAL_STATUSES as readonly string[]).includes(status);

  let style = 'bg-slate-100 text-slate-700 border-slate-200';
  if (lower === 'in use' || lower === 'in-use' || lower === 'assigned') {
    style = 'bg-emerald-50 text-emerald-800 border-emerald-200';
  } else if (lower === 'in stock' || lower === 'instock' || lower === 'spare') {
    style = 'bg-blue-50 text-blue-800 border-blue-200';
  } else if (lower === 'in repair' || lower === 'under repair') {
    style = 'bg-amber-50 text-amber-800 border-amber-200';
  } else if (lower === 'retired') {
    style = 'bg-slate-100 text-slate-600 border-slate-200';
  }

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border ${style}`}
      title={!isCanonical ? 'Non-standard status variant (flagged by Data Quality)' : undefined}
    >
      <span>{status}</span>
      {!isCanonical && <span className="text-[10px] text-amber-600 font-bold">*</span>}
    </span>
  );
};

interface SeverityBadgeProps {
  severity: string;
}

export const SeverityBadge: React.FC<SeverityBadgeProps> = ({ severity }) => {
  const styles: Record<string, string> = {
    critical: 'bg-red-50 text-red-700 border-red-200',
    high: 'bg-amber-50 text-amber-800 border-amber-200',
    medium: 'bg-blue-50 text-blue-700 border-blue-200',
    low: 'bg-slate-100 text-slate-700 border-slate-200',
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border capitalize ${
        styles[severity] || styles.low
      }`}
    >
      {severity}
    </span>
  );
};
