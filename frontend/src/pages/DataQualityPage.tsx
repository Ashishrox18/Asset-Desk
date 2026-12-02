import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Check,
  XCircle,
  RefreshCw,
  ExternalLink,
  CheckCheck,
  Info,
  Search,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type {
  AISuggestion,
  DataQualityCommandSummary,
  DataQualityIssue,
  IssueListResponse,
  PaginationMeta,
} from '../types/asset';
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
  const [dqSummary, setDqSummary] = useState<DataQualityCommandSummary | null>(null);
  const [issueData, setIssueData] = useState<IssueListResponse | null>(null);

  // Paginated AI Suggestion Queue state
  const [suggestions, setSuggestions] = useState<AISuggestion[]>([]);
  const [sugPagination, setSugPagination] = useState<PaginationMeta>({
    page: 1,
    page_size: 20,
    total_items: 0,
    total_pages: 1,
  });
  const [sugStatusFilter, setSugStatusFilter] = useState<string>('pending');
  const [sugIssueTypeFilter, setSugIssueTypeFilter] = useState<string>('');
  const [sugSearch, setSugSearch] = useState<string>('');
  const [sugPage, setSugPage] = useState<number>(1);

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

  const loadIssuesAndSummary = async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, issuesRes] = await Promise.all([
        api.getQualitySummary(),
        api.getIssues({
          resolution_status: resolutionTab,
          severity: severityFilter || undefined,
          issue_type: issueTypeFilter || undefined,
        }),
      ]);
      setDqSummary(summaryRes);
      setIssueData(issuesRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data quality workspace.');
    } finally {
      setLoading(false);
    }
  };

  const loadQueue = async () => {
    try {
      const queueRes = await api.getSuggestionsQueue({
        review_status: sugStatusFilter,
        issue_type: sugIssueTypeFilter || undefined,
        search: sugSearch || undefined,
        page: sugPage,
        page_size: 20,
      });
      setSuggestions(queueRes.items);
      setSugPagination(queueRes.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI suggestion queue.');
    }
  };

  useEffect(() => {
    loadIssuesAndSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolutionTab, severityFilter, issueTypeFilter]);

  useEffect(() => {
    loadQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sugStatusFilter, sugIssueTypeFilter, sugSearch, sugPage]);

  const reloadAll = async () => {
    await Promise.all([loadIssuesAndSummary(), loadQueue()]);
  };

  const handleRunScan = async () => {
    setScanning(true);
    try {
      const res = await api.runQualityScan();
      onNotify(
        'success',
        `Validation scan complete: ${res.total_detected} issues active (${res.resolved} resolved).`
      );
      await reloadAll();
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
        issueIds && issueIds.length > 0 ? { issue_ids: issueIds, limit: 25 } : { limit: 20 };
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
      setSugStatusFilter('pending');
      setSugPage(1);
      await reloadAll();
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
      await reloadAll();
      onDataUpdated();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Approval failed.');
      await reloadAll();
    }
  };

  const handleReject = async (suggestionId: string) => {
    try {
      await api.rejectSuggestion(suggestionId);
      onNotify('success', 'Suggestion rejected. Device record remains unchanged.');
      setSelectedSuggestionIds((prev) => prev.filter((id) => id !== suggestionId));
      await reloadAll();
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
      await reloadAll();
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

  const validPendingSuggestions = suggestions.filter(
    (s) => s.review_status === 'pending' && s.validation_status === 'valid'
  );

  const commandMetrics = dqSummary
    ? [
        {
          label: 'Total Open',
          value: dqSummary.total_open,
          onClick: () => {
            setResolutionTab('open');
            setSeverityFilter('');
            setIssueTypeFilter('');
          },
        },
        {
          label: 'Critical',
          value: dqSummary.critical_open,
          tone: 'red',
          onClick: () => {
            setResolutionTab('open');
            setSeverityFilter('critical');
            setIssueTypeFilter('');
          },
        },
        {
          label: 'Dup. Serials',
          value: dqSummary.duplicate_serial_number,
          onClick: () => {
            setResolutionTab('open');
            setSeverityFilter('');
            setIssueTypeFilter('duplicate_serial_number');
          },
        },
        {
          label: 'Missing Serials',
          value: dqSummary.missing_serial_number,
          onClick: () => {
            setResolutionTab('open');
            setSeverityFilter('');
            setIssueTypeFilter('missing_serial_number');
          },
        },
        {
          label: 'Country Variants',
          value: dqSummary.inconsistent_country,
          onClick: () => {
            setResolutionTab('open');
            setSeverityFilter('');
            setIssueTypeFilter('inconsistent_country');
          },
        },
        {
          label: 'Invalid Warranty',
          value: dqSummary.warranty_before_purchase,
          onClick: () => {
            setResolutionTab('open');
            setSeverityFilter('');
            setIssueTypeFilter('warranty_before_purchase');
          },
        },
        {
          label: 'Resolved / Fixed',
          value: dqSummary.resolved_count + dqSummary.approved_count,
          tone: 'green',
          onClick: () => {
            setResolutionTab('resolved');
            setSeverityFilter('');
            setIssueTypeFilter('');
          },
        },
        {
          label: 'Awaiting Review',
          value: dqSummary.awaiting_review,
          tone: 'blue',
          onClick: () => {
            setSugStatusFilter('pending');
            setSugPage(1);
          },
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Data Quality Command Center
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Actionable quality metrics, deterministic validation, and paginated human-in-the-loop AI review.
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
              : 'Generate Next 20 Suggestions'}
          </button>
        </div>
      </div>

      {/* Command Center Metrics Grid */}
      {commandMetrics.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {commandMetrics.map((m) => (
            <button
              key={m.label}
              type="button"
              onClick={m.onClick}
              className="text-left bg-white border border-slate-200 rounded-xl p-3.5 hover:border-blue-300 transition-colors"
            >
              <div className="text-[11px] font-medium text-slate-500 truncate">{m.label}</div>
              <div
                className={`text-xl font-semibold mt-1 ${
                  m.tone === 'red'
                    ? 'text-red-700'
                    : m.tone === 'green'
                    ? 'text-emerald-700'
                    : m.tone === 'blue'
                    ? 'text-blue-700'
                    : 'text-slate-900'
                }`}
              >
                {m.value}
              </div>
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Paginated AI Review Queue */}
      <section aria-label="AI Suggestions Review Queue" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 space-y-3 bg-slate-50/70">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                AI Correction Review Queue ({sugPagination.total_items} matching)
              </h2>
              <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                Confidence levels indicate heuristic rule/model match quality, not calibrated probabilities.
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

          {/* Queue Filters Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['pending', 'approved', 'rejected', 'stale', 'all'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => {
                    setSugStatusFilter(status);
                    setSugPage(1);
                    setSelectedSuggestionIds([]);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize border ${
                    sugStatusFilter === status
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Search suggestions by asset tag"
                  value={sugSearch}
                  onChange={(e) => {
                    setSugSearch(e.target.value);
                    setSugPage(1);
                  }}
                  placeholder="Filter by tag (e.g. AD-1003)"
                  className="pl-8 pr-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md font-mono"
                />
              </div>

              <select
                aria-label="Filter suggestions by issue type"
                value={sugIssueTypeFilter}
                onChange={(e) => {
                  setSugIssueTypeFilter(e.target.value);
                  setSugPage(1);
                }}
                className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-700"
              >
                <option value="">All Issue Types</option>
                {issueData?.grouped_by_type.map((g) => (
                  <option key={g.issue_type} value={g.issue_type}>
                    {formatIssueTypeLabel(g.issue_type)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {suggestions.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            No AI proposals match this queue filter. Select issues below and click{' '}
            <strong>Generate AI Fixes</strong>.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {suggestions.map((sug) => {
              const confMeta = getConfidenceBadgeLabel(sug.confidence);
              const isValidAutoApply = sug.validation_status === 'valid';
              const isPending = sug.review_status === 'pending';
              return (
                <div
                  key={sug.id}
                  className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60"
                >
                  <div className="flex items-start gap-3 flex-1">
                    {isPending && isValidAutoApply && (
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
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 capitalize">
                          {sug.review_status}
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

                  {isPending && (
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
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Queue Pagination Footer */}
        {sugPagination.total_pages > 1 && (
          <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
            <span>
              Page <strong>{sugPagination.page}</strong> of{' '}
              <strong>{sugPagination.total_pages}</strong> ({sugPagination.total_items} suggestions)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={sugPagination.page <= 1}
                onClick={() => setSugPage((p) => Math.max(1, p - 1))}
                aria-label="Previous suggestion page"
                className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={sugPagination.page >= sugPagination.total_pages}
                onClick={() => setSugPage((p) => p + 1)}
                aria-label="Next suggestion page"
                className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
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
                issueData.items.slice(0, 150).map((issue: DataQualityIssue) => (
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
              suggestion(s) (out of {validPendingSuggestions.length} auto-applicable items on this
              page). Each change will run through backend validation and be logged to the audit
              trail.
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
