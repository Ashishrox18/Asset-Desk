export const CANONICAL_STATUSES = ['In Use', 'In Stock', 'In Repair', 'Retired'] as const;
export const CANONICAL_DEVICE_TYPES = ['laptop', 'phone', 'monitor', 'tablet'] as const;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  const trimmed = value.trim();
  if (!ISO_DATE_RE.test(trimmed)) return false;
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export interface DeviceFormValues {
  serial_number: string;
  device_type: string;
  manufacturer: string;
  model: string;
  status: string;
  assigned_to: string;
  country: string;
  purchase_date: string;
  warranty_end: string;
  cost: string;
}

export function validateDeviceForm(values: DeviceFormValues): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!CANONICAL_DEVICE_TYPES.includes(values.device_type as (typeof CANONICAL_DEVICE_TYPES)[number])) {
    errors.device_type = 'Select a valid device type (laptop, phone, monitor, or tablet).';
  }
  if (!values.manufacturer.trim()) {
    errors.manufacturer = 'Manufacturer is required.';
  }
  if (!values.model.trim()) {
    errors.model = 'Model name is required.';
  }
  if (!CANONICAL_STATUSES.includes(values.status as (typeof CANONICAL_STATUSES)[number])) {
    errors.status = 'Status must be In Use, In Stock, In Repair, or Retired.';
  }
  if (!values.country.trim()) {
    errors.country = 'Country is required.';
  }
  if (!isValidIsoDate(values.purchase_date)) {
    errors.purchase_date = 'Purchase date must use valid YYYY-MM-DD format.';
  }
  if (!isValidIsoDate(values.warranty_end)) {
    errors.warranty_end = 'Warranty end date must use valid YYYY-MM-DD format.';
  }
  if (
    isValidIsoDate(values.purchase_date) &&
    isValidIsoDate(values.warranty_end) &&
    values.warranty_end.trim() < values.purchase_date.trim()
  ) {
    errors.warranty_end = 'Warranty end date cannot be earlier than purchase date.';
  }

  if (values.cost.trim() !== '') {
    const parsedCost = Number(values.cost);
    if (Number.isNaN(parsedCost) || !Number.isFinite(parsedCost) || parsedCost <= 0) {
      errors.cost = 'Cost must be a positive number greater than 0.';
    }
  }

  return errors;
}

export function formatCurrency(cost: number | null): string {
  if (cost === null || cost === undefined) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(cost);
}

export function formatIssueTypeLabel(issueType: string): string {
  return issueType
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function getConfidenceBadgeLabel(confidence: number): { label: string; tone: 'high' | 'medium' | 'low' } {
  if (confidence >= 0.85) return { label: 'High match', tone: 'high' };
  if (confidence >= 0.6) return { label: 'Verify value', tone: 'medium' };
  return { label: 'Manual check required', tone: 'low' };
}
