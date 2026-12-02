import React from 'react';
import {
  Search,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import type { Device, DeviceFilterOptions, PaginationMeta } from '../types/asset';
import type { DeviceQueryParams } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { formatCurrency } from '../utils/validation';

interface DevicesPageProps {
  devices: Device[];
  pagination: PaginationMeta;
  filterOptions: DeviceFilterOptions;
  query: DeviceQueryParams;
  loading: boolean;
  error: string | null;
  onQueryChange: (next: Partial<DeviceQueryParams>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onSelectDevice: (assetTag: string) => void;
}

export const DevicesPage: React.FC<DevicesPageProps> = ({
  devices,
  pagination,
  filterOptions,
  query,
  loading,
  error,
  onQueryChange,
  onClearFilters,
  onRetry,
  onSelectDevice,
}) => {
  const handleSort = (col: string) => {
    const isSame = query.sort_by === col;
    onQueryChange({
      sort_by: col,
      sort_order: isSame && query.sort_order === 'asc' ? 'desc' : 'asc',
      page: 1,
    });
  };

  const hasActiveFilters = Boolean(
    query.search ||
      query.country ||
      query.status ||
      query.device_type ||
      query.warranty_state ||
      query.has_open_issues !== undefined
  );

  const startIndex = pagination.total_items === 0 ? 0 : (pagination.page - 1) * pagination.page_size + 1;
  const endIndex = Math.min(pagination.total_items, pagination.page * pagination.page_size);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">Device Inventory</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Search, filter, sort, and update hardware records. Asterisks (*) denote non-standard CSV variants.
          </p>
        </div>
        <div className="text-sm text-slate-600 font-medium">
          Showing {startIndex}–{endIndex} of {pagination.total_items} devices
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {/* Search */}
          <div className="lg:col-span-2 relative">
            <label htmlFor="device-search" className="sr-only">
              Search devices
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="device-search"
              type="search"
              value={query.search || ''}
              onChange={(e) => onQueryChange({ search: e.target.value, page: 1 })}
              placeholder="Search tag, serial, model, user..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-blue-500"
            />
          </div>

          {/* Country Filter */}
          <div>
            <label htmlFor="filter-country" className="sr-only">
              Filter by Country
            </label>
            <select
              id="filter-country"
              value={query.country || ''}
              onChange={(e) => onQueryChange({ country: e.target.value || undefined, page: 1 })}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white"
            >
              <option value="">All Countries</option>
              {filterOptions.countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <label htmlFor="filter-status" className="sr-only">
              Filter by Status
            </label>
            <select
              id="filter-status"
              value={query.status || ''}
              onChange={(e) => onQueryChange({ status: e.target.value || undefined, page: 1 })}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white"
            >
              <option value="">All Statuses</option>
              {filterOptions.statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {/* Device Type Filter */}
          <div>
            <label htmlFor="filter-type" className="sr-only">
              Filter by Device Type
            </label>
            <select
              id="filter-type"
              value={query.device_type || ''}
              onChange={(e) => onQueryChange({ device_type: e.target.value || undefined, page: 1 })}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white capitalize"
            >
              <option value="">All Device Types</option>
              {filterOptions.device_types.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          {/* DQ / Clear Controls */}
          <div className="flex items-center gap-2">
            <select
              aria-label="Filter by data quality issues"
              value={
                query.has_open_issues === true
                  ? 'issues'
                  : query.has_open_issues === false
                  ? 'clean'
                  : ''
              }
              onChange={(e) => {
                const v = e.target.value;
                onQueryChange({
                  has_open_issues: v === 'issues' ? true : v === 'clean' ? false : undefined,
                  page: 1,
                });
              }}
              className="flex-1 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white"
            >
              <option value="">All Quality States</option>
              <option value="issues">Has Open Issues</option>
              <option value="clean">Clean Records</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={onClearFilters}
                title="Clear all filters"
                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center justify-between text-sm text-red-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1 bg-white border border-red-200 rounded-md font-medium hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                {[
                  { key: 'asset_tag', label: 'Asset Tag' },
                  { key: 'device_type', label: 'Type' },
                  { key: 'model', label: 'Hardware' },
                  { key: 'serial_number', label: 'Serial', sortable: false },
                  { key: 'status', label: 'Status' },
                  { key: 'assigned_to', label: 'Assigned To' },
                  { key: 'country', label: 'Country' },
                  { key: 'warranty_end', label: 'Warranty End' },
                  { key: 'cost', label: 'Cost' },
                ].map((col) => (
                  <th key={col.key} className="px-4 py-3 font-medium whitespace-nowrap">
                    {col.sortable === false ? (
                      col.label
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSort(col.key)}
                        className="inline-flex items-center gap-1 hover:text-slate-800 font-medium"
                      >
                        <span>{col.label}</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      </button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && devices.length === 0 ? (
                Array.from({ length: 8 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    {Array.from({ length: 9 }).map((__, cIdx) => (
                      <td key={cIdx} className="px-4 py-3.5">
                        <div className="h-4 bg-slate-100 rounded w-20" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : devices.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-slate-500">
                    <p className="text-sm font-medium text-slate-700">No devices match your filters.</p>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={onClearFilters}
                        className="mt-2 text-xs font-semibold text-blue-600 hover:underline"
                      >
                        Reset search and filters
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                devices.map((dev) => (
                  <tr
                    key={dev.asset_tag}
                    onClick={() => onSelectDevice(dev.asset_tag)}
                    className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3 whitespace-nowrap font-mono text-xs font-semibold text-blue-700">
                      <div className="flex items-center gap-1.5">
                        <span>{dev.asset_tag}</span>
                        {dev.open_issue_count > 0 && (
                          <span
                            title={`${dev.open_issue_count} open data-quality issue(s)`}
                            className="inline-flex items-center text-amber-600"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap capitalize text-slate-700">
                      {dev.device_type}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{dev.model}</div>
                      <div className="text-xs text-slate-500">{dev.manufacturer}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {dev.serial_number || <span className="text-red-600 font-sans">Missing</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusBadge status={dev.status} />
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {dev.assigned_to || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{dev.country}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-mono ${
                          dev.warranty_state === 'expired'
                            ? 'text-red-600 font-semibold'
                            : dev.warranty_state === 'expiring_soon'
                            ? 'text-amber-700 font-semibold'
                            : 'text-slate-600'
                        }`}
                      >
                        {dev.warranty_end}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {dev.cost !== null && dev.cost <= 0 ? (
                        <span className="text-red-600 font-medium">{dev.cost}</span>
                      ) : (
                        formatCurrency(dev.cost)
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              aria-label="Rows per page"
              value={pagination.page_size}
              onChange={(e) => onQueryChange({ page_size: Number(e.target.value), page: 1 })}
              className="bg-white border border-slate-200 rounded px-2 py-1 text-slate-800"
            >
              {[10, 20, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span>
              Page <strong>{pagination.page}</strong> of <strong>{pagination.total_pages}</strong>
            </span>
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => onQueryChange({ page: pagination.page - 1 })}
              aria-label="Previous page"
              className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.total_pages}
              onClick={() => onQueryChange({ page: pagination.page + 1 })}
              aria-label="Next page"
              className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
