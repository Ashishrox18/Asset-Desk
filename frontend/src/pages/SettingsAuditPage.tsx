import React, { useEffect, useState } from 'react';
import { Server, Bot, History, ShieldCheck } from 'lucide-react';
import type { AuditLogEntry, HealthInfo } from '../types/asset';
import { api } from '../api/client';

interface SettingsAuditPageProps {
  health: HealthInfo | null;
  onOpenDevice: (assetTag: string) => void;
}

export const SettingsAuditPage: React.FC<SettingsAuditPageProps> = ({
  health,
  onOpenDevice,
}) => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [filterTag, setFilterTag] = useState('');
  const [loading, setLoading] = useState(false);

  const loadLogs = async (assetTag?: string) => {
    setLoading(true);
    try {
      const data = await api.getAuditLog({
        asset_tag: assetTag?.trim() || undefined,
        limit: 100,
      });
      setLogs(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadLogs(filterTag);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
          System Configuration & Audit Log
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Runtime health diagnostics, AI provider mode instructions, and full mutation auditability.
        </p>
      </div>

      {/* System Diagnostics Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-500">
            <Server className="w-4 h-4 text-blue-600" />
            Backend & Database
          </div>
          <div className="text-lg font-semibold text-slate-900 capitalize">
            {health?.database || 'Checking...'}
          </div>
          <p className="text-xs text-slate-500">
            {health?.device_count ?? 0} total asset records synced from CSV
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-500">
            <Bot className="w-4 h-4 text-blue-600" />
            AI Provider Mode
          </div>
          <div className="text-lg font-semibold text-slate-900">
            {health?.ai_is_mock === false ? 'Google Gemini Live' : 'Deterministic Mock Mode'}
          </div>
          <p className="text-xs text-slate-500">
            Configure <code className="font-mono bg-slate-100 px-1 rounded">AI_PROVIDER=gemini</code>{' '}
            &amp; <code className="font-mono bg-slate-100 px-1 rounded">GEMINI_API_KEY</code> in{' '}
            <code className="font-mono bg-slate-100 px-1 rounded">.env</code> to switch.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Safety Guardrails
          </div>
          <div className="text-lg font-semibold text-slate-900">Human Approval Gate</div>
          <p className="text-xs text-slate-500">
            LLM proposals are schema-validated, employee names are redacted from external prompts, and no database update runs without approval.
          </p>
        </div>
      </div>

      {/* Audit Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-500" />
            <h2 className="text-base font-semibold text-slate-900">Recent Audit Events</h2>
          </div>
          <form onSubmit={handleFilterSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={filterTag}
              onChange={(e) => setFilterTag(e.target.value)}
              placeholder="Filter by Asset Tag (e.g. AD-1003)"
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-medium bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200"
            >
              Filter
            </button>
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-medium">Timestamp</th>
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="px-4 py-3 font-medium">Asset Tag</th>
                <th className="px-4 py-3 font-medium">Actor</th>
                <th className="px-4 py-3 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-500">
                    Loading audit log...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-500">
                    No audit entries found.
                  </td>
                </tr>
              ) : (
                logs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                      {new Date(entry.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-medium text-slate-800 capitalize">
                      {entry.action.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-mono">
                      {entry.asset_tag ? (
                        <button
                          type="button"
                          onClick={() => onOpenDevice(entry.asset_tag!)}
                          className="text-blue-700 font-semibold hover:underline"
                        >
                          {entry.asset_tag}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700">{entry.actor}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 max-w-md truncate">
                      {JSON.stringify(entry.details)}
                    </td>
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
