import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Laptop,
  CheckCircle2,
  Package,
  Wrench,
  Archive,
  ShieldAlert,
  CalendarClock,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import type { DashboardSummary, NavSection } from '../types/asset';
import { StatusBadge } from '../components/StatusBadge';
import { formatIssueTypeLabel } from '../utils/validation';

interface OverviewPageProps {
  summary: DashboardSummary | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenDevice: (assetTag: string) => void;
  onFilterDevices: (filter: { status?: string; warranty_state?: 'expired' | 'expiring_soon'; has_open_issues?: boolean }) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  summary,
  loading,
  error,
  onRetry,
  onNavigate,
  onOpenDevice,
  onFilterDevices,
}) => {
  if (loading && !summary) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-56 bg-slate-200 rounded" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl p-5" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl" />
      </div>
    );
  }

  if (error && !summary) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-6 text-center space-y-3">
        <p className="text-sm font-medium text-red-700">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700"
        >
          <RefreshCw className="w-4 h-4" />
          Retry Loading Dashboard
        </button>
      </div>
    );
  }

  if (!summary) return null;

  const primaryCards = [
    {
      label: 'Total Assets',
      value: summary.total_assets,
      icon: <Laptop className="w-4 h-4 text-blue-600" />,
      sub: `${summary.country_breakdown.length} countries`,
      onClick: () => onFilterDevices({}),
    },
    {
      label: 'In Use',
      value: summary.in_use_count,
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-600" />,
      sub: 'Normalized active deployments',
      onClick: () => onFilterDevices({ status: 'In Use' }),
    },
    {
      label: 'In Stock',
      value: summary.in_stock_count,
      icon: <Package className="w-4 h-4 text-blue-600" />,
      sub: 'Ready for provisioning',
      onClick: () => onFilterDevices({ status: 'In Stock' }),
    },
    {
      label: 'In Repair / Retired',
      value: summary.in_repair_count + summary.retired_count,
      icon: <Wrench className="w-4 h-4 text-amber-600" />,
      sub: `${summary.in_repair_count} repair · ${summary.retired_count} retired`,
      onClick: () => onFilterDevices({ status: 'In Repair' }),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Asset Operations Overview
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Live database metrics across global hardware inventory, data quality, and warranty exposure.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('data-quality')}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition-colors"
          >
            <ShieldAlert className="w-4 h-4" />
            Review Data Quality ({summary.open_issues_count})
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {primaryCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={card.onClick}
            className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-blue-300 transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
                {card.label}
              </span>
              {card.icon}
            </div>
            <div className="text-3xl font-semibold text-slate-900 mt-2">{card.value}</div>
            <div className="text-xs text-slate-500 mt-1">{card.sub}</div>
          </button>
        ))}
      </div>

      {/* Attention Callout Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-amber-200 rounded-xl p-5 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-amber-800 font-semibold text-sm">
              <ShieldAlert className="w-4 h-4" />
              <span>Data Quality Attention Required</span>
            </div>
            <p className="text-sm text-slate-600">
              <strong className="text-slate-900">{summary.open_issues_count}</strong> open field issues
              affecting <strong className="text-slate-900">{summary.devices_with_issues_count}</strong>{' '}
              devices. {summary.pending_suggestions_count} AI suggestions pending review.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('data-quality')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 pt-1"
            >
              <span>Open AI Review Queue</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="text-2xl font-semibold text-amber-700">{summary.open_issues_count}</div>
        </div>

        <div className="bg-white border border-red-200 rounded-xl p-5 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-red-700 font-semibold text-sm">
              <CalendarClock className="w-4 h-4" />
              <span>Warranty Coverage Risk</span>
            </div>
            <p className="text-sm text-slate-600">
              <strong className="text-slate-900">{summary.warranty_expired_count}</strong> assets have
              expired warranties and{' '}
              <strong className="text-slate-900">{summary.warranty_expiring_90d_count}</strong> expire
              within 90 days.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('warranty')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 pt-1"
            >
              <span>Inspect Expiring Warranties</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="text-2xl font-semibold text-red-700">
            {summary.warranty_expired_count + summary.warranty_expiring_90d_count}
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Assets by Country</h2>
              <p className="text-xs text-slate-500">Normalized geographic footprint</p>
            </div>
            <Archive className="w-4 h-4 text-slate-400" />
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={summary.country_breakdown.slice(0, 8)}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 20, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis
                  dataKey="label"
                  type="category"
                  width={105}
                  tick={{ fontSize: 11, fill: '#334155' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" fill="#2563EB" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Top Data Quality Issues</h2>
              <p className="text-xs text-slate-500">Deterministic rules breakdown</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('data-quality')}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              View all
            </button>
          </div>
          {summary.issue_type_breakdown.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-sm text-emerald-700 bg-emerald-50/50 rounded-lg border border-emerald-200">
              All detected data-quality issues have been resolved.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {summary.issue_type_breakdown.slice(0, 6).map((item) => (
                <div
                  key={item.label}
                  className="py-2.5 flex items-center justify-between text-sm"
                >
                  <span className="text-slate-700 font-medium">
                    {formatIssueTypeLabel(item.label)}
                  </span>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Device Updates */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Recently Updated Assets</h2>
            <p className="text-xs text-slate-500">Click any row to inspect or edit</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('devices')}
            className="text-xs font-medium text-blue-600 hover:underline"
          >
            Browse all devices
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-5 py-3 font-medium">Asset Tag</th>
                <th className="px-5 py-3 font-medium">Device</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Country</th>
                <th className="px-5 py-3 font-medium">Assignee</th>
                <th className="px-5 py-3 font-medium">Issues</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {summary.recent_updates.map((dev) => (
                <tr
                  key={dev.asset_tag}
                  onClick={() => onOpenDevice(dev.asset_tag)}
                  className="hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <td className="px-5 py-3 font-mono text-xs font-semibold text-blue-700">
                    {dev.asset_tag}
                  </td>
                  <td className="px-5 py-3 text-slate-800">
                    {dev.manufacturer} {dev.model}
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge status={dev.status} />
                  </td>
                  <td className="px-5 py-3 text-slate-600">{dev.country}</td>
                  <td className="px-5 py-3 text-slate-600">{dev.assigned_to || '—'}</td>
                  <td className="px-5 py-3">
                    {dev.open_issue_count > 0 ? (
                      <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                        {dev.open_issue_count} open
                      </span>
                    ) : (
                      <span className="text-xs text-emerald-700 font-medium">Clean</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
