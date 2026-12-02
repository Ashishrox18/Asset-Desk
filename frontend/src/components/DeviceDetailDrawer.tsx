import React, { useEffect, useState } from 'react';
import {
  X,
  Save,
  Sparkles,
  Check,
  XCircle,
  AlertTriangle,
  History,
  Info,
  MessageSquare,
} from 'lucide-react';
import type {
  AISuggestion,
  AuditLogEntry,
  DataQualityIssue,
  Device,
} from '../types/asset';
import { api, ApiError } from '../api/client';
import { StatusBadge, SeverityBadge } from './StatusBadge';
import {
  CANONICAL_DEVICE_TYPES,
  CANONICAL_STATUSES,
  DeviceFormValues,
  formatCurrency,
  formatIssueTypeLabel,
  validateDeviceForm,
} from '../utils/validation';

interface DeviceDetailDrawerProps {
  assetTag: string | null;
  onClose: () => void;
  onDeviceChanged: () => void;
  onAskCopilot: (assetTag: string) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const DeviceDetailDrawer: React.FC<DeviceDetailDrawerProps> = ({
  assetTag,
  onClose,
  onDeviceChanged,
  onAskCopilot,
  onNotify,
}) => {
  const [device, setDevice] = useState<Device | null>(null);
  const [issues, setIssues] = useState<DataQualityIssue[]>([]);
  const [suggestions, setSuggestions] = useState<AISuggestion[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'details' | 'quality' | 'history'>('details');
  const [formValues, setFormValues] = useState<DeviceFormValues | null>(null);
  const [initialValues, setInitialValues] = useState<DeviceFormValues | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const loadAll = async (tag: string) => {
    setLoading(true);
    setError(null);
    try {
      const [devRes, issueRes, sugRes, auditRes] = await Promise.all([
        api.getDevice(tag),
        api.getIssues({ resolution_status: 'all', asset_tag: tag }),
        api.getSuggestions({ asset_tag: tag }),
        api.getAuditLog({ asset_tag: tag, limit: 25 }),
      ]);
      setDevice(devRes);
      setIssues(issueRes.items);
      setSuggestions(sugRes);
      setAuditLogs(auditRes);
      const mapped: DeviceFormValues = {
        serial_number: devRes.serial_number ?? '',
        device_type: devRes.device_type,
        manufacturer: devRes.manufacturer,
        model: devRes.model,
        status: devRes.status,
        assigned_to: devRes.assigned_to ?? '',
        country: devRes.country,
        purchase_date: devRes.purchase_date,
        warranty_end: devRes.warranty_end,
        cost: devRes.cost !== null ? String(devRes.cost) : '',
      };
      setFormValues(mapped);
      setInitialValues(mapped);
      setFieldErrors({});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load device details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (assetTag) {
      setActiveTab('details');
      loadAll(assetTag);
    } else {
      setDevice(null);
      setFormValues(null);
      setInitialValues(null);
    }
  }, [assetTag]);

  if (!assetTag) return null;

  const isDirty =
    formValues !== null &&
    initialValues !== null &&
    JSON.stringify(formValues) !== JSON.stringify(initialValues);

  const attemptClose = () => {
    if (isDirty) {
      setConfirmDiscardOpen(true);
    } else {
      onClose();
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formValues || !device) return;

    const validation = validateDeviceForm(formValues);
    setFieldErrors(validation);
    if (Object.keys(validation).length > 0) return;

    setSaving(true);
    setError(null);
    try {
      await api.updateDevice(device.asset_tag, {
        serial_number: formValues.serial_number.trim() || null,
        device_type: formValues.device_type,
        manufacturer: formValues.manufacturer.trim(),
        model: formValues.model.trim(),
        status: formValues.status,
        assigned_to: formValues.assigned_to.trim() || null,
        country: formValues.country.trim(),
        purchase_date: formValues.purchase_date.trim(),
        warranty_end: formValues.warranty_end.trim(),
        cost: formValues.cost.trim() === '' ? null : Number(formValues.cost),
      });
      onNotify('success', `Saved changes to ${device.asset_tag}.`);
      await loadAll(device.asset_tag);
      onDeviceChanged();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed to update device.';
      setError(msg);
      onNotify('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateForDevice = async () => {
    if (!device) return;
    setGeneratingAi(true);
    try {
      const res = await api.generateSuggestions({ asset_tags: [device.asset_tag], limit: 10 });
      if (res.errors.length > 0) {
        onNotify('error', res.errors[0].message);
      } else {
        onNotify(
          'success',
          `Generated ${res.generated.length} ${res.is_mock ? 'mock ' : ''}AI suggestion(s) for ${device.asset_tag}.`
        );
      }
      await loadAll(device.asset_tag);
      onDeviceChanged();
      setActiveTab('quality');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'AI generation failed.');
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleApproveSuggestion = async (suggestionId: string) => {
    if (!device) return;
    try {
      await api.approveSuggestion(suggestionId);
      onNotify('success', `Approved suggestion and updated ${device.asset_tag}.`);
      await loadAll(device.asset_tag);
      onDeviceChanged();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to approve suggestion.');
    }
  };

  const handleRejectSuggestion = async (suggestionId: string) => {
    if (!device) return;
    try {
      await api.rejectSuggestion(suggestionId);
      onNotify('success', 'Rejected suggestion without altering device.');
      await loadAll(device.asset_tag);
      onDeviceChanged();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to reject suggestion.');
    }
  };

  const openIssues = issues.filter((i) => i.resolution_status === 'open');
  const pendingSuggestions = suggestions.filter((s) => s.review_status === 'pending');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Device details for ${assetTag}`}
      className="fixed inset-0 z-40 flex justify-end"
    >
      <div className="fixed inset-0 bg-slate-900/30" onClick={attemptClose} aria-hidden="true" />

      <div className="relative z-10 w-full max-w-2xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-semibold text-slate-900 font-mono">{assetTag}</h2>
              {device && <StatusBadge status={device.status} />}
              {isDirty && (
                <span className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                  Unsaved edits
                </span>
              )}
            </div>
            {device && (
              <p className="text-xs text-slate-500 mt-0.5">
                {device.manufacturer} {device.model} · {device.country}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {device && (
              <button
                type="button"
                onClick={() => onAskCopilot(device.asset_tag)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-100"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Ask Copilot
              </button>
            )}
            <button
              type="button"
              onClick={attemptClose}
              aria-label="Close device drawer"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Drawer Tabs */}
        <div className="px-6 border-b border-slate-200 flex items-center gap-6 text-sm bg-slate-50/70">
          {[
            { id: 'details' as const, label: 'Details & Edit' },
            {
              id: 'quality' as const,
              label: `Issues & AI (${openIssues.length + pendingSuggestions.length})`,
            },
            { id: 'history' as const, label: `Audit Log (${auditLogs.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-3 font-medium border-b-2 transition-colors ${
                activeTab === tab.id
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading && !device ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-20 bg-slate-100 rounded-lg" />
              <div className="h-64 bg-slate-100 rounded-lg" />
            </div>
          ) : error && !device ? (
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {error}
            </div>
          ) : (
            device &&
            formValues && (
              <>
                {activeTab === 'details' && (
                  <form onSubmit={handleSave} className="space-y-5">
                    {error && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                        {error}
                      </div>
                    )}

                    {/* Warranty Summary Banner */}
                    <div
                      className={`p-3.5 rounded-lg border text-xs flex items-center justify-between ${
                        device.warranty_state === 'expired'
                          ? 'bg-red-50 border-red-200 text-red-800'
                          : device.warranty_state === 'expiring_soon'
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Info className="w-4 h-4 shrink-0" />
                        <span>
                          Warranty status:{' '}
                          <strong className="capitalize">
                            {device.warranty_state.replace('_', ' ')}
                          </strong>{' '}
                          (ends {device.warranty_end}) · Cost: {formatCurrency(device.cost)}
                        </span>
                      </div>
                      {openIssues.length > 0 && (
                        <button
                          type="button"
                          onClick={handleGenerateForDevice}
                          disabled={generatingAi}
                          className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline shrink-0"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {generatingAi ? 'Generating...' : 'AI Suggest Fix'}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="edit-asset-tag"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Asset Tag (Immutable ID)
                        </label>
                        <input
                          id="edit-asset-tag"
                          type="text"
                          value={device.asset_tag}
                          disabled
                          className="w-full px-3 py-2 text-sm bg-slate-100 border border-slate-200 rounded-lg text-slate-500 font-mono"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="edit-serial"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Serial Number
                        </label>
                        <input
                          id="edit-serial"
                          type="text"
                          value={formValues.serial_number}
                          onChange={(e) =>
                            setFormValues({ ...formValues, serial_number: e.target.value })
                          }
                          placeholder="e.g. 5CGZCY8VV8"
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="edit-type"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Device Type
                        </label>
                        <select
                          id="edit-type"
                          value={formValues.device_type}
                          onChange={(e) =>
                            setFormValues({ ...formValues, device_type: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg capitalize"
                        >
                          {CANONICAL_DEVICE_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                        {fieldErrors.device_type && (
                          <p className="text-xs text-red-600 mt-1">{fieldErrors.device_type}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="edit-status"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Status
                        </label>
                        <select
                          id="edit-status"
                          value={formValues.status}
                          onChange={(e) =>
                            setFormValues({ ...formValues, status: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                        >
                          {!(CANONICAL_STATUSES as readonly string[]).includes(formValues.status) && (
                            <option value={formValues.status}>
                              {formValues.status} (current non-standard)
                            </option>
                          )}
                          {CANONICAL_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        {fieldErrors.status && (
                          <p className="text-xs text-red-600 mt-1">{fieldErrors.status}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="edit-manufacturer"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Manufacturer
                        </label>
                        <input
                          id="edit-manufacturer"
                          type="text"
                          value={formValues.manufacturer}
                          onChange={(e) =>
                            setFormValues({ ...formValues, manufacturer: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                        {fieldErrors.manufacturer && (
                          <p className="text-xs text-red-600 mt-1">{fieldErrors.manufacturer}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="edit-model"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Model
                        </label>
                        <input
                          id="edit-model"
                          type="text"
                          value={formValues.model}
                          onChange={(e) => setFormValues({ ...formValues, model: e.target.value })}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                        {fieldErrors.model && (
                          <p className="text-xs text-red-600 mt-1">{fieldErrors.model}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="edit-assigned"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Assigned To
                        </label>
                        <input
                          id="edit-assigned"
                          type="text"
                          value={formValues.assigned_to}
                          onChange={(e) =>
                            setFormValues({ ...formValues, assigned_to: e.target.value })
                          }
                          placeholder="Leave blank if In Stock / Retired"
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="edit-country"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Country
                        </label>
                        <input
                          id="edit-country"
                          type="text"
                          value={formValues.country}
                          onChange={(e) =>
                            setFormValues({ ...formValues, country: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                        {fieldErrors.country && (
                          <p className="text-xs text-red-600 mt-1">{fieldErrors.country}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="edit-purchase-date"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Purchase Date (YYYY-MM-DD)
                        </label>
                        <input
                          id="edit-purchase-date"
                          type="text"
                          value={formValues.purchase_date}
                          onChange={(e) =>
                            setFormValues({ ...formValues, purchase_date: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono"
                        />
                        {fieldErrors.purchase_date && (
                          <p className="text-xs text-red-600 mt-1">{fieldErrors.purchase_date}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="edit-warranty-end"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Warranty End Date (YYYY-MM-DD)
                        </label>
                        <input
                          id="edit-warranty-end"
                          type="text"
                          value={formValues.warranty_end}
                          onChange={(e) =>
                            setFormValues({ ...formValues, warranty_end: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono"
                        />
                        {fieldErrors.warranty_end && (
                          <p className="text-xs text-red-600 mt-1">{fieldErrors.warranty_end}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="edit-cost"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Cost (USD)
                        </label>
                        <input
                          id="edit-cost"
                          type="number"
                          step="0.01"
                          value={formValues.cost}
                          onChange={(e) => setFormValues({ ...formValues, cost: e.target.value })}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                        {fieldErrors.cost && (
                          <p className="text-xs text-red-600 mt-1">{fieldErrors.cost}</p>
                        )}
                      </div>
                    </div>

                    <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                      <button
                        type="button"
                        onClick={attemptClose}
                        className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={saving || !isDirty}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Save className="w-4 h-4" />
                        {saving ? 'Saving...' : 'Save Changes'}
                      </button>
                    </div>
                  </form>
                )}

                {activeTab === 'quality' && (
                  <div className="space-y-5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Detected Quality Issues ({issues.length})
                      </h3>
                      {openIssues.length > 0 && (
                        <button
                          type="button"
                          onClick={handleGenerateForDevice}
                          disabled={generatingAi}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white text-xs font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {generatingAi ? 'Generating...' : 'Generate AI Suggestions'}
                        </button>
                      )}
                    </div>

                    {issues.length === 0 ? (
                      <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
                        No data-quality issues recorded for this device.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {issues.map((issue) => (
                          <div
                            key={issue.id}
                            className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <AlertTriangle className="w-4 h-4 text-amber-600" />
                                <span className="text-sm font-medium text-slate-900">
                                  {formatIssueTypeLabel(issue.issue_type)}
                                </span>
                                <SeverityBadge severity={issue.severity} />
                              </div>
                              <span className="text-xs font-medium capitalize px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                                {issue.resolution_status}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600">{issue.explanation}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Pending Suggestions for this Device */}
                    <div className="pt-2 space-y-3">
                      <h3 className="text-sm font-semibold text-slate-900">
                        AI Correction Proposals ({suggestions.length})
                      </h3>
                      {suggestions.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No AI suggestions generated yet for this device.
                        </p>
                      ) : (
                        suggestions.map((sug) => (
                          <div
                            key={sug.id}
                            className="p-4 rounded-lg border border-slate-200 bg-white space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-semibold text-slate-800">
                                  {sug.field_name}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                  {sug.is_mock
                                    ? 'Mock AI'
                                    : `${sug.provider.toUpperCase()} · ${sug.model_name}`}
                                </span>
                              </div>
                              <span className="font-medium capitalize text-slate-700">
                                {sug.review_status} · {Math.round(sug.confidence * 100)}% match
                              </span>
                            </div>

                            <div className="flex items-center gap-2 text-xs bg-slate-50 p-2 rounded border border-slate-200 font-mono">
                              <span className="text-red-700 line-through">
                                {sug.original_value ?? '(empty)'}
                              </span>
                              <span className="text-slate-400">→</span>
                              <span className="text-emerald-700 font-semibold">
                                {sug.suggested_value === ''
                                  ? '(clear assignee)'
                                  : sug.suggested_value ?? 'Manual verification needed'}
                              </span>
                            </div>

                            <p className="text-xs text-slate-600">{sug.reason}</p>

                            {sug.review_status === 'pending' && (
                              <div className="flex items-center gap-2 pt-1">
                                {sug.validation_status === 'valid' && (
                                  <button
                                    type="button"
                                    onClick={() => handleApproveSuggestion(sug.id)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-md hover:bg-emerald-700"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    Approve & Apply
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRejectSuggestion(sug.id)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'history' && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <History className="w-4 h-4 text-slate-500" />
                      Change & Review Audit Trail
                    </h3>
                    {auditLogs.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No updates or AI reviews logged yet for {device.asset_tag}.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {auditLogs.map((log) => (
                          <div
                            key={log.id}
                            className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-slate-800 capitalize">
                                {log.action.replace(/_/g, ' ')}
                              </span>
                              <span className="text-slate-500">
                                {new Date(log.created_at).toLocaleString()}
                              </span>
                            </div>
                            <div className="text-slate-600">Actor: {log.actor}</div>
                            <pre className="text-[11px] text-slate-600 bg-white p-2 rounded border border-slate-200 overflow-x-auto">
                              {JSON.stringify(log.details, null, 2)}
                            </pre>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )
          )}
        </div>
      </div>

      {/* Unsaved Changes Confirmation Dialog */}
      {confirmDiscardOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40"
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Discard unsaved changes?</h3>
            <p className="text-sm text-slate-600">
              You have unsaved edits on {assetTag}. Closing now will discard them.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="px-3.5 py-1.5 text-sm border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscardOpen(false);
                  onClose();
                }}
                className="px-3.5 py-1.5 text-sm bg-red-600 text-white rounded-lg hover:bg-red-700"
              >
                Discard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
