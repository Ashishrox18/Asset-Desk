export type DeviceWarrantyState =
  | 'expired'
  | 'expiring_soon'
  | 'active'
  | 'unknown'
  | 'missing_or_invalid'
  | 'invalid_relationship';

export interface Device {
  asset_tag: string;
  serial_number: string | null;
  device_type: string;
  manufacturer: string;
  model: string;
  status: string;
  assigned_to: string | null;
  country: string;
  purchase_date: string;
  warranty_end: string;
  cost: number | null;
  created_at: string;
  updated_at: string;
  open_issue_count: number;
  warranty_state: DeviceWarrantyState;
}

export interface DeviceUpdatePayload {
  serial_number?: string | null;
  device_type?: string;
  manufacturer?: string;
  model?: string;
  status?: string;
  assigned_to?: string | null;
  country?: string;
  purchase_date?: string;
  warranty_end?: string;
  cost?: number | null;
}

export interface PaginationMeta {
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
}

export interface DeviceListResponse {
  items: Device[];
  pagination: PaginationMeta;
}

export interface DeviceFilterOptions {
  countries: string[];
  statuses: string[];
  device_types: string[];
}

export interface CountItem {
  label: string;
  count: number;
}

export interface DashboardSummary {
  total_assets: number;
  in_use_count: number;
  in_stock_count: number;
  in_repair_count: number;
  retired_count: number;
  devices_with_issues_count: number;
  open_issues_count: number;
  pending_suggestions_count: number;
  warranty_expired_count: number;
  warranty_expiring_90d_count: number;
  status_breakdown: CountItem[];
  country_breakdown: CountItem[];
  issue_type_breakdown: CountItem[];
  recent_updates: Device[];
}

export type IssueSeverity = 'critical' | 'high' | 'medium' | 'low';
export type IssueResolutionStatus = 'open' | 'approved' | 'rejected' | 'resolved';

export interface DataQualityIssue {
  id: string;
  issue_key: string;
  asset_tag: string;
  field_name: string;
  issue_type: string;
  severity: IssueSeverity;
  original_value: string | null;
  explanation: string;
  suggested_correction: string | null;
  resolution_status: IssueResolutionStatus;
  created_at: string;
  updated_at: string;
}

export interface IssueGroupSummary {
  issue_type: string;
  severity: IssueSeverity;
  count: number;
}

export interface IssueListResponse {
  items: DataQualityIssue[];
  total: number;
  grouped_by_type: IssueGroupSummary[];
  grouped_by_severity: { severity: IssueSeverity; count: number }[];
}

export interface AISuggestion {
  id: string;
  issue_id: string | null;
  asset_tag: string;
  field_name: string;
  original_value: string | null;
  suggested_value: string | null;
  reason: string;
  confidence: number;
  provider: string;
  model_name: string;
  is_mock: boolean;
  validation_status: string;
  review_status: 'pending' | 'approved' | 'rejected' | 'stale';
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface GenerateSuggestionsResponse {
  generated: AISuggestion[];
  errors: { issue_id?: string; asset_tag?: string; code: string; message: string }[];
  provider: string;
  is_mock: boolean;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  asset_tag: string | null;
  actor: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface HealthInfo {
  status: string;
  database: string;
  ai_provider: string;
  ai_is_mock: boolean;
  device_count: number;
}

export type NavSection = 'overview' | 'devices' | 'data-quality' | 'copilot' | 'warranty' | 'settings';

export interface DataQualityCommandSummary {
  total_open: number;
  critical_open: number;
  duplicate_serial_number: number;
  missing_serial_number: number;
  inconsistent_country: number;
  warranty_before_purchase: number;
  resolved_count: number;
  approved_count: number;
  rejected_count: number;
  awaiting_review: number;
}

export interface WarrantyOverview {
  expired: number;
  expiring_soon: number;
  healthy: number;
  missing_or_invalid_date: number;
  invalid_relationship: number;
}

export interface SuggestionQueueResponse {
  items: AISuggestion[];
  pagination: PaginationMeta;
}

export interface CopilotContext {
  active_section?: string;
  selected_asset_tag?: string;
  selected_issue_id?: string;
}

export interface CopilotMetric {
  label: string;
  value: string | number;
}

export interface CopilotActionLink {
  label: string;
  action_type: 'open_device' | 'navigate_section' | 'generate_suggestions';
  target: string;
}

export interface CopilotChatResponse {
  answer: string;
  tool_used: string;
  applied_filters: Record<string, unknown>;
  data_source: string;
  provider: string;
  is_mock: boolean;
  metrics: CopilotMetric[];
  devices: Device[];
  issues: DataQualityIssue[];
  suggestions: AISuggestion[];
  actions: CopilotActionLink[];
  total_matching: number | null;
}

export interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  response?: CopilotChatResponse;
  isError?: boolean;
}
