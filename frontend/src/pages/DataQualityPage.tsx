import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Check,
  XCircle,
  RefreshCw,
  ExternalLink,
  CheckCheck,
  Info,
} from 'lucide-react';
import type { AISuggestion, DataQualityIssue, IssueListResponse } from '../types/asset';
import { api } from '../api/client';
import { SeverityBadge } from '../components/StatusBadge';
import { formatIssueTypeLabel, getConfidenceBadgeLabel } from '../utils/validation';

interface DataQualityPageProps {
  onOpenDevice: (assetTag: string) => void;
  onDataUpdated: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const DataQualityPage: React.FC<DataQualityPageProps> = ({
  onOpenDevice,
  onDataUpdated,
  onNotify,
}) => {
  const [issueData, setIssueData] = useState<IssueListResponse | null>(null);
  const [suggestions, setSuggestions] = useState<AISuggestion[]>([]);
  const [resolutionTab, setResolutionTab] = useState<'open' | 'approved' | 'rejected' | 'resolved'>('open');
  const [severityFilter, setSeverityFilter] = useState<string>('');
  const [issueTypeFilter, setIssueTypeFilter] = useState<string>('');
  const [selectedIssueIds, setSelectedIssueIds] = useState<string[]>([]);
  const [selectedSuggestionIds, setSelectedSuggestionIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspace = async () => {
    setLoading(true);
    setError(null);
    try {
      const [issuesRes, suggestionsRes] = await Promise.all([
        api.getIssues({
          resolution_status: resolutionTab,
          severity: severityFilter || undefined,
          issue_type: issueTypeFilter || undefined,
        }),
        api.getSuggestions({ review_status: 'pending' }),
      ]);
      setIssueData(issuesRes);
      setSuggestions(suggestionsRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data quality workspace.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolutionTab, severityFilter, issueTypeFilter]);

  const handleRunScan = async () => {
    setScanning(true);
    try {
      const res = await api.runQualityScan();
      onNotify(
        'success',
        `Validation scan complete: ${res.total_detected} issues active (${res.resolved} resolved).`
      );
      await loadWorkspace();
      onDataUpdated();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Validation scan failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleGenerateSuggestions = async (issueIds?: string[]) => {
    setGenerating(true);
    try {
      const payload =
        issueIds && issueIds.length > 0 ? { issue_ids: issueIds, limit: 20 } : { limit: 10 };
      const res = await api.generateSuggestions(payload);
      if (res.errors.length > 0) {
        onNotify('error', res.errors[0].message);
      } else {
        onNotify(
          'success',
          `Prepared ${res.generated.length} ${res.is_mock ? 'mock ' : ''}AI suggestion(s) for review.`
        );
      }
      setSelectedIssueIds([]);
      await loadWorkspace();
      onDataUpdated();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to generate AI suggestions.');
    } finally {
      setGenerating(false);
    }
  };

  const handleApprove = async (suggestionId: string) => {
    try {
      await api.approveSuggestion(suggestionId);
      onNotify('success', 'Correction approved and applied to device record.');
      setSelectedSuggestionIds((prev) => prev.filter((id) => id !== suggestionId));
      await loadWorkspace();
      onDataUpdated();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Approval failed.');
      await loadWorkspace();
    }
  };

  const handleReject = async (suggestionId: string) => {
    try {
      await api.rejectSuggestion(suggestionId);
      onNotify('success', 'Suggestion rejected. Device record remains unchanged.');
      setSelectedSuggestionIds((prev) => prev.filter((id) => id !== suggestionId));
      await loadWorkspace();
      onDataUpdated();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Rejection failed.');
    }
  };

  const handleBulkApproveConfirmed = async () => {
    setBulkConfirmOpen(false);
    try {
      const res = await api.bulkApproveSuggestions(selectedSuggestionIds);
      if (res.failed.length > 0) {
        onNotify(
          'error',
          `Approved ${res.approved_ids.length}; ${res.failed.length} failed (${res.failed[0].message}).`
        );
      } else {
        onNotify('success', `Bulk approved ${res.approved_ids.length} validated correction(s).`);
      }
      setSelectedSuggestionIds([]);
      await loadWorkspace();
      onDataUpdated();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Bulk approval failed.');
    }
  };

  const toggleIssueSelection = (id: string) => {
    setSelectedIssueIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSuggestionSelection = (id: string) => {
    setSelectedSuggestionIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const validPendingSuggestions = suggestions.filter((s) => s.validation_status === 'valid');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Data Quality & AI Review Workspace
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Deterministic rules flag issues; AI proposes schema-validated fixes requiring explicit human approval.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRunScan}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Scanning...' : 'Re-scan Rules'}
          </button>

          <button
            type="button"
            onClick={() =>
              handleGenerateSuggestions(selectedIssueIds.length > 0 ? selectedIssueIds : undefined)
            }
            disabled={generating}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" />
            {generating
              ? 'Generating...'
              : selectedIssueIds.length > 0
              ? `Generate AI Fixes (${selectedIssueIds.length})`
              : 'Generate AI Suggestions (Next 10)'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Pending AI Review Queue */}
      <section aria-label="Pending AI Suggestions Queue" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              AI Correction Review Queue ({suggestions.length} pending)
            </h2>
            <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              Confidence levels indicate heuristic rule/model match quality, not calibrated statistical probabilities.
            </p>
          </div>

          {selectedSuggestionIds.length > 0 && (
            <button
              type="button"
              onClick={() => setBulkConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
            >
              <CheckCheck className="w-4 h-4" />
              Bulk Approve Selected ({selectedSuggestionIds.length})
            </button>
          )}
        </div>

        {suggestions.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            No pending AI proposals in the review queue. Select issues below and click{' '}
            <strong>Generate AI Suggestions</strong>.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {suggestions.map((sug) => {
              const confMeta = getConfidenceBadgeLabel(sug.confidence);
              const isValidAutoApply = sug.validation_status === 'valid';
              return (
                <div
                  key={sug.id}
                  className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60"
                >
                  <div className="flex items-start gap-3 flex-1">
                    {isValidAutoApply && (
                      <input
                        type="checkbox"
                        aria-label={`Select suggestion for ${sug.asset_tag}`}
                        checked={selectedSuggestionIds.includes(sug.id)}
                        onChange={() => toggleSuggestionSelection(sug.id)}
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                    )}
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenDevice(sug.asset_tag)}
                          className="font-mono text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1"
                        >
                          {sug.asset_tag}
                          <ExternalLink className="w-3 h-3" />
                        </button>
                        <span className="text-xs font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                          {sug.field_name}
                        </span>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                            sug.is_mock
                              ? 'bg-slate-100 text-slate-700 border-slate-200'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}
                        >
                          {sug.is_mock
                            ? 'Mock-Generated'
                            : `${sug.provider.toUpperCase()} · ${sug.model_name}`}
                        </span>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                            confMeta.tone === 'high'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : confMeta.tone === 'medium'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                        >
                          {Math.round(sug.confidence * 100)}% ({confMeta.label})
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono bg-slate-50 px-2.5 py-1.5 rounded border border-slate-200 w-fit">
                        <span className="text-red-700 line-through">
                          {sug.original_value ?? '(empty)'}
                        </span>
                        <span className="text-slate-400">→</span>
                        <span className="text-emerald-700 font-semibold">
                          {sug.suggested_value === ''
                            ? '(clear assignee)'
                            : sug.suggested_value ?? 'Manual fix required'}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600">{sug.reason}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 pl-7 lg:pl-0">
                    {isValidAutoApply ? (
                      <button
                        type="button"
                        onClick={() => handleApprove(sug.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenDevice(sug.asset_tag)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-100"
                      >
                        Edit Manually
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleReject(sug.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Grouped Issues Section */}
      <section aria-label="Detected Issues" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {(['open', 'approved', 'rejected', 'resolved'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setResolutionTab(tab);
                    setSelectedIssueIds([]);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize border transition-colors ${
                    resolutionTab === tab
                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {tab} issues
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Filter issues by severity"
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
              >
                <option value="">All Severities</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>

              <select
                aria-label="Filter issues by type"
                value={issueTypeFilter}
                onChange={(e) => setIssueTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
              >
                <option value="">All Issue Types</option>
                {issueData?.grouped_by_type.map((g) => (
                  <option key={g.issue_type} value={g.issue_type}>
                    {formatIssueTypeLabel(g.issue_type)} ({g.count})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {issueData && issueData.grouped_by_type.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {issueData.grouped_by_type.map((g) => (
                <button
                  key={g.issue_type}
                  type="button"
                  onClick={() =>
                    setIssueTypeFilter(issueTypeFilter === g.issue_type ? '' : g.issue_type)
                  }
                  className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                    issueTypeFilter === g.issue_type
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {formatIssueTypeLabel(g.issue_type)} · <strong>{g.count}</strong>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                {resolutionTab === 'open' && <th className="px-4 py-3 w-10">Pick</th>}
                <th className="px-4 py-3 font-medium">Asset</th>
                <th className="px-4 py-3 font-medium">Severity</th>
                <th className="px-4 py-3 font-medium">Issue Type</th>
                <th className="px-4 py-3 font-medium">Field / Value</th>
                <th className="px-4 py-3 font-medium">Explanation</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !issueData ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-sm text-slate-500">
                    Loading data-quality findings...
                  </td>
                </tr>
              ) : !issueData || issueData.items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-sm text-slate-500">
                    No {resolutionTab} issues match the current filters.
                  </td>
                </tr>
              ) : (
                issueData.items.slice(0, 100).map((issue: DataQualityIssue) => (
                  <tr key={issue.id} className="hover:bg-slate-50/70">
                    {resolutionTab === 'open' && (
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select issue for ${issue.asset_tag} ${issue.field_name}`}
                          checked={selectedIssueIds.includes(issue.id)}
                          onChange={() => toggleIssueSelection(issue.id)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                      </td>
                    )}
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenDevice(issue.asset_tag)}
                        className="hover:underline"
                      >
                        {issue.asset_tag}
                      </button>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <SeverityBadge severity={issue.severity} />
                    </td>
                    <td className="px-4 py-3 text-slate-800 font-medium whitespace-nowrap">
                      {formatIssueTypeLabel(issue.issue_type)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      <span>{issue.field_name}:</span>{' '}
                      <span className="text-red-700">{issue.original_value ?? '(blank)'}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-md">
                      {issue.explanation}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {issue.resolution_status === 'open' && (
                          <button
                            type="button"
                            onClick={() => handleGenerateSuggestions([issue.id])}
                            disabled={generating}
                            className="text-xs font-medium text-blue-600 hover:underline"
                          >
                            AI Fix
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenDevice(issue.asset_tag)}
                          className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
                        >
                          Inspect
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bulk Approval Confirmation Dialog */}
      {bulkConfirmOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40"
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              Confirm Bulk AI Correction Approval
            </h3>
            <p className="text-sm text-slate-600">
              You are about to approve <strong>{selectedSuggestionIds.length}</strong> validated AI
              suggestion(s) (out of {validPendingSuggestions.length} auto-applicable items in queue).
              Each change will run through backend validation and be logged to the audit trail.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkConfirmOpen(false)}
                className="px-3.5 py-1.5 text-sm border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleBulkApproveConfirmed}
                className="px-3.5 py-1.5 text-sm bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
              >
                Confirm & Apply Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
