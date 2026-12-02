import React, { useEffect, useState } from 'react';
import { CalendarClock, AlertCircle } from 'lucide-react';
import type { Device } from '../types/asset';
import { api } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { formatCurrency } from '../utils/validation';

interface WarrantyPageProps {
  onOpenDevice: (assetTag: string) => void;
}

export const WarrantyPage: React.FC<WarrantyPageProps> = ({ onOpenDevice }) => {
  const [tab, setTab] = useState<'expired' | 'expiring_soon'>('expired');
  const [devices, setDevices] = useState<Device[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchWarranty = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.getDevices({
          warranty_state: tab,
          sort_by: 'warranty_end',
          sort_order: tab === 'expired' ? 'desc' : 'asc',
          page: 1,
          page_size: 100,
        });
        setDevices(res.items);
        setTotal(res.pagination.total_items);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load warranty records.');
      } finally {
        setLoading(false);
      }
    };
    fetchWarranty();
  }, [tab]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Warranty Risk & Lifecycle Tracking
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Monitor expired hardware support contracts and upcoming 90-day renewals.
          </p>
        </div>
        <div className="text-sm font-medium text-slate-700">{total} devices in view</div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setTab('expired')}
          className={`px-3.5 py-2 text-sm font-medium rounded-lg border transition-colors ${
            tab === 'expired'
              ? 'bg-red-50 text-red-700 border-red-200'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          Expired Warranties
        </button>
        <button
          type="button"
          onClick={() => setTab('expiring_soon')}
          className={`px-3.5 py-2 text-sm font-medium rounded-lg border transition-colors ${
            tab === 'expiring_soon'
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          Expiring Within 90 Days
        </button>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-medium">Asset Tag</th>
                <th className="px-4 py-3 font-medium">Hardware</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Country</th>
                <th className="px-4 py-3 font-medium">Purchase Date</th>
                <th className="px-4 py-3 font-medium">Warranty End</th>
                <th className="px-4 py-3 font-medium">Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    Loading warranty status...
                  </td>
                </tr>
              ) : devices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    <CalendarClock className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                    No devices found in this warranty window.
                  </td>
                </tr>
              ) : (
                devices.map((dev) => (
                  <tr
                    key={dev.asset_tag}
                    onClick={() => onOpenDevice(dev.asset_tag)}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-700">
                      {dev.asset_tag}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{dev.model}</div>
                      <div className="text-xs text-slate-500 capitalize">
                        {dev.manufacturer} · {dev.device_type}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={dev.status} />
                    </td>
                    <td className="px-4 py-3 text-slate-600">{dev.country}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {dev.purchase_date}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-red-700">
                      {dev.warranty_end}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{formatCurrency(dev.cost)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
