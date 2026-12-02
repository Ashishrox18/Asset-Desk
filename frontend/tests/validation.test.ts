import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatCurrency,
  formatIssueTypeLabel,
  getConfidenceBadgeLabel,
  isValidIsoDate,
  validateDeviceForm,
} from '../src/utils/validation.ts';

test('isValidIsoDate accepts valid YYYY-MM-DD and rejects slash or impossible dates', () => {
  assert.equal(isValidIsoDate('2025-09-03'), true);
  assert.equal(isValidIsoDate('22/07/2026'), false);
  assert.equal(isValidIsoDate('2025-02-30'), false);
  assert.equal(isValidIsoDate(''), false);
});

test('validateDeviceForm catches warranty before purchase date and negative costs', () => {
  const errors = validateDeviceForm({
    serial_number: 'ABC123',
    device_type: 'laptop',
    manufacturer: 'Dell',
    model: 'Latitude 7440',
    status: 'In Use',
    assigned_to: 'Elena Smith',
    country: 'United States',
    purchase_date: '2025-05-01',
    warranty_end: '2024-05-01',
    cost: '-250',
  });

  assert.match(errors.warranty_end, /earlier than purchase date/i);
  assert.match(errors.cost, /positive number/i);
});

test('validateDeviceForm passes cleanly on valid canonical device input', () => {
  const errors = validateDeviceForm({
    serial_number: '5CGZCY8VV8',
    device_type: 'laptop',
    manufacturer: 'HP',
    model: 'EliteBook 840 G10',
    status: 'In Use',
    assigned_to: 'Sofia Walker',
    country: 'Germany',
    purchase_date: '2022-12-02',
    warranty_end: '2025-12-02',
    cost: '1315',
  });

  assert.deepEqual(errors, {});
});

test('formatting and confidence badge helpers return expected enterprise labels', () => {
  assert.equal(formatCurrency(1315), '$1,315');
  assert.equal(formatCurrency(null), '—');
  assert.equal(formatIssueTypeLabel('warranty_before_purchase'), 'Warranty Before Purchase');
  assert.equal(getConfidenceBadgeLabel(0.95).tone, 'high');
  assert.equal(getConfidenceBadgeLabel(0.72).tone, 'medium');
  assert.equal(getConfidenceBadgeLabel(0.2).tone, 'low');
});
