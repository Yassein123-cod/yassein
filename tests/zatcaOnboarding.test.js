import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deviceReadiness, draftForDatabase, draftFromDatabase, emptyZatcaDraft, mergeZatcaDrafts,
  organizationReadiness, prepareZatcaRequestDetails, readinessPercent, sanitizeZatcaDraft
} from '../src/services/zatcaOnboarding.js';

const org = {
  name: 'مؤسسة نمط', vat_number: '300000000000003',
  commercial_registration_number: '1234567890', address: 'جدة، شارع الملك'
};
const branches = [{ id: 'branch', name: 'جدة' }];
const draft = { ...emptyZatcaDraft('draft'), branch_id: 'branch', device_name: 'Namat-POS-01', invoice_type: 'both' };

test('scores preparation without claiming production readiness', () => {
  assert.deepEqual(organizationReadiness(org), { name: true, vat: true, commercial: true, address: true });
  assert.equal(organizationReadiness({ ...org, vat_number: '300000000000004' }).vat, false);
  assert.equal(organizationReadiness({ ...org, vat_number: '30000000000003' }).vat, false);
  assert.equal(organizationReadiness({ ...org, address: 'المملكة العربية السعودية' }).address, false);
  assert.equal(organizationReadiness({ ...org, address: 'Saudi Arabia' }).address, false);
  assert.equal(readinessPercent({ name: '' }, emptyZatcaDraft('empty'), []), 0);
  assert.equal(readinessPercent(org, draft, branches), 75);
  assert.deepEqual(deviceReadiness(draft, []), { branch: false, device: true, invoiceType: true });
});

test('prepares descriptive data only when saved organization and device details are complete', () => {
  const details = JSON.parse(prepareZatcaRequestDetails(org, draft, branches));
  assert.equal(details.branch, 'جدة');
  assert.equal(details.device_name, 'Namat-POS-01');
  assert.equal(details.invoice_type, 'both');
  assert.deepEqual(Object.keys(details), ['organization', 'vat_number', 'commercial_registration', 'address', 'branch', 'device_name', 'invoice_type']);
  assert.throws(() => prepareZatcaRequestDetails({ ...org, vat_number: '123' }, draft, branches), /INCOMPLETE_ZATCA_DETAILS/);
  assert.throws(() => prepareZatcaRequestDetails(org, draft, []), /INCOMPLETE_ZATCA_DETAILS/);
});

test('preserves local edits and never silently replaces them with a newer cloud version', () => {
  const remote = { ...draftForDatabase(draft, 'org'), updated_at: '2026-01-02T00:00:00Z' };
  const local = { ...draft, device_name: 'Local edit', serverVersion: '2026-01-01T00:00:00Z' };
  const merged = mergeZatcaDrafts([local], [remote]);
  assert.equal(merged[0].device_name, 'Local edit');
  assert.equal(merged[0].serverVersion, '2026-01-01T00:00:00Z');
  assert.equal(merged[0].dirty, true);
  const clean = draftFromDatabase(remote);
  assert.equal(mergeZatcaDrafts([clean], [remote])[0].dirty, false);
  assert.equal(mergeZatcaDrafts([clean], [])[0].dirty, true);
});

test('allows incomplete drafts and excludes OTPs and keys from stored data', () => {
  const incomplete = emptyZatcaDraft('draft');
  assert.equal(draftForDatabase(incomplete, 'org').branch_id, null);
  const sanitized = sanitizeZatcaDraft({ ...incomplete, otp: '123456', privateKey: 'secret', csid: 'secret' });
  assert.equal('otp' in sanitized, false);
  assert.equal('privateKey' in sanitized, false);
  assert.equal('csid' in draftForDatabase(sanitized, 'org'), false);
  assert.throws(() => sanitizeZatcaDraft({ ...incomplete, current_step: 5 }), /INVALID_ZATCA_DRAFT/);
});
