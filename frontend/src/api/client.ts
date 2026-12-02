import type {
  AISuggestion,
  AuditLogEntry,
  CopilotChatResponse,
  CopilotContext,
  DashboardSummary,
  DataQualityCommandSummary,
  Device,
  DeviceFilterOptions,
  DeviceListResponse,
  DeviceUpdatePayload,
  GenerateSuggestionsResponse,
  HealthInfo,
  IssueListResponse,
  SuggestionQueueResponse,
  WarrantyOverview,
} from '../types/asset';

const API_BASE = (import.meta.env?.VITE_API_BASE_URL as string | undefined) || '/api';

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(message: string, code = 'API_ERROR', status = 500) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });

  if (!res.ok) {
    let message = `Request failed with status ${res.status}`;
    let code = 'HTTP_ERROR';
    try {
      const body = await res.json();
      if (body?.error?.message) {
        message = body.error.message;
        code = body.error.code || code;
      }
    } catch {
      // Ignore parse failure and surface default message
    }
    throw new ApiError(message, code, res.status);
  }

  return (await res.json()) as T;
}

export interface DeviceQueryParams {
  search?: string;
  country?: string;
  status?: string;
  device_type?: string;
  warranty_state?:
    | 'expired'
    | 'expiring_soon'
    | 'active'
    | 'missing_or_invalid'
    | 'invalid_relationship';
  has_open_issues?: boolean;
  sort_by?: string;
  sort_order?: 'asc' | 'desc';
  page?: number;
  page_size?: number;
}

export const api = {
  getHealth: () => request<HealthInfo>('/health'),

  getDashboardSummary: () => request<DashboardSummary>('/dashboard/summary'),

  getFilterOptions: () => request<DeviceFilterOptions>('/devices/filters'),

  getDevices: (params: DeviceQueryParams) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        qs.set(k, String(v));
      }
    });
    return request<DeviceListResponse>(`/devices?${qs.toString()}`);
  },

  getDevice: (assetTag: string) => request<Device>(`/devices/${encodeURIComponent(assetTag)}`),

  updateDevice: (assetTag: string, payload: DeviceUpdatePayload) =>
    request<Device>(`/devices/${encodeURIComponent(assetTag)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getIssues: (params?: {
    resolution_status?: string;
    severity?: string;
    issue_type?: string;
    asset_tag?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v) qs.set(k, v);
      });
    }
    return request<IssueListResponse>(`/data-quality/issues?${qs.toString()}`);
  },

  runQualityScan: () =>
    request<Record<string, number>>('/data-quality/scan', { method: 'POST' }),

  resolveIssue: (issueId: string, resolution_status: 'resolved' | 'rejected' = 'resolved') =>
    request(`/data-quality/issues/${encodeURIComponent(issueId)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ resolution_status }),
    }),

  getSuggestions: (params?: { review_status?: string; asset_tag?: string }) => {
    const qs = new URLSearchParams();
    if (params?.review_status) qs.set('review_status', params.review_status);
    if (params?.asset_tag) qs.set('asset_tag', params.asset_tag);
    return request<AISuggestion[]>(`/ai/suggestions?${qs.toString()}`);
  },

  generateSuggestions: (payload: { issue_ids?: string[]; asset_tags?: string[]; limit?: number }) =>
    request<GenerateSuggestionsResponse>('/ai/suggestions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  approveSuggestion: (suggestionId: string, reviewedBy = 'IT Asset Manager') =>
    request<AISuggestion>(`/ai/suggestions/${encodeURIComponent(suggestionId)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ reviewed_by: reviewedBy }),
    }),

  rejectSuggestion: (suggestionId: string, reviewedBy = 'IT Asset Manager') =>
    request<AISuggestion>(`/ai/suggestions/${encodeURIComponent(suggestionId)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reviewed_by: reviewedBy }),
    }),

  bulkApproveSuggestions: (suggestionIds: string[], reviewedBy = 'IT Asset Manager') =>
    request<{ approved_ids: string[]; failed: { id: string; code: string; message: string }[] }>(
      '/ai/suggestions/bulk-approve',
      {
        method: 'POST',
        body: JSON.stringify({ suggestion_ids: suggestionIds, reviewed_by: reviewedBy }),
      }
    ),

  getAuditLog: (params?: { asset_tag?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.asset_tag) qs.set('asset_tag', params.asset_tag);
    if (params?.limit) qs.set('limit', String(params.limit));
    return request<AuditLogEntry[]>(`/audit-log?${qs.toString()}`);
  },

  getQualitySummary: () => request<DataQualityCommandSummary>('/data-quality/summary'),

  getWarrantySummary: () => request<WarrantyOverview>('/data-quality/warranty-summary'),

  getSuggestionsQueue: (params: {
    review_status?: string;
    issue_type?: string;
    search?: string;
    page?: number;
    page_size?: number;
  }) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    return request<SuggestionQueueResponse>(`/ai/suggestions/queue?${qs.toString()}`);
  },

  copilotChat: (payload: {
    message: string;
    history?: { role: 'user' | 'assistant'; content: string }[];
    context?: CopilotContext;
  }) =>
    request<CopilotChatResponse>('/copilot/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
