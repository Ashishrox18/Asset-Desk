import React, { useEffect, useState } from 'react';
import { Server, Bot, History, ShieldCheck } from 'lucide-react';
import type { AuditLogEntry, HealthInfo } from '../types/asset';
import { api } from '../api/client';

interface SettingsAuditPageProps {
  health: HealthInfo | null;
  onOpenDevice: (assetTag: string) => void;
}

function extractAuditSummary(entry: AuditLogEntry): {
  field: string;
  previous: string;
  next: string;
} {
  const details = entry.details || {};
  const changes = details.changes as Record<string, { old?: unknown; new?: unknown }> | undefined;
  if (changes && typeof changes === 'object') {
    const entries = Object.entries(changes);
    if (entries.length > 0) {
      const [fieldName, diff] = entries[0];
      return {
        field: entries.length > 1 ? `${fieldName} (+${entries.length - 1})` : fieldName,
        previous: diff?.old !== undefined && diff?.old !== null ? String(diff.old) : '(blank)',
        next: diff?.new !== undefined && diff?.new !== null ? String(diff.new) : '(blank)',
      };
    }
  }
  if (typeof details.field_name === 'string') {
    return {
      field: details.field_name,
      previous: '—',
      next:
        details.rejected_value !== undefined
          ? `Rejected: ${String(details.rejected_value)}`
          : `Queued (${String(details.validation_status ?? 'pending')})`,
    };
  }
  if (entry.action === 'import_completed') {
    return {
      field: 'csv_import',
      previous: '0',
      next: `${String(details.imported_count ?? 0)} imported`,
    };
  }
  return { field: '—', previous: '—', next: '—' };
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

  const getActionBadge = (action: string) => {
    if (action === 'suggestion_approved') {
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    }
    if (action === 'device_updated') {
      return 'bg-blue-50 text-blue-800 border-blue-200';
    }
    if (action === 'suggestion_rejected') {
      return 'bg-red-50 text-red-700 border-red-200';
    }
    return 'bg-slate-100 text-slate-700 border-slate-200';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
          System Configuration & Audit History
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Runtime health diagnostics, AI provider mode, and structured audit trail distinguishing AI approvals from manual edits.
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
            {health?.ai_is_mock === false
              ? `${health.ai_provider.toUpperCase()} Live Provider`
              : 'Deterministic Mock Mode'}
          </div>
          <p className="text-xs text-slate-500">
            Configure <code className="font-mono bg-slate-100 px-1 rounded">AI_PROVIDER=groq|gemini</code>{' '}
            and your API key in <code className="font-mono bg-slate-100 px-1 rounded">.env</code> to switch.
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

      {/* Structured Audit Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-500" />
            <h2 className="text-base font-semibold text-slate-900">Audit History</h2>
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
                <th className="px-4 py-3 font-medium">Action Type</th>
                <th className="px-4 py-3 font-medium">Asset Tag</th>
                <th className="px-4 py-3 font-medium">Field Changed</th>
                <th className="px-4 py-3 font-medium">Previous Value</th>
                <th className="px-4 py-3 font-medium">New Value</th>
                <th className="px-4 py-3 font-medium">Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500">
                    Loading audit history...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500">
                    No audit entries found.
                  </td>
                </tr>
              ) : (
                logs.map((entry) => {
                  const summary = extractAuditSummary(entry);
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                        {new Date(entry.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-medium capitalize ${getActionBadge(
                            entry.action
                          )}`}
                        >
                          {entry.action === 'suggestion_approved'
                            ? 'AI Approval'
                            : entry.action === 'device_updated'
                            ? 'Manual Edit'
                            : entry.action.replace(/_/g, ' ')}
                        </span>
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
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-slate-700">
                        {summary.field}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-slate-500">
                        {summary.previous}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-slate-900 font-medium">
                        {summary.next}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600">{entry.actor}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
