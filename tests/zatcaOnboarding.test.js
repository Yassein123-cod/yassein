import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deviceReadiness, draftForDatabase, draftFromDatabase, emptyZatcaDraft, mergeZatcaDrafts,
  organizationReadiness, prepareZatcaRequestDetails, readinessPercent, sanitizeZatcaDraft
} from '../src/services/zatcaOnboarding.js';
import { emptyFatooraWizardDraft, fatooraStepComplete, prepareFatooraComplianceRequest, requestFatooraCompliance, sanitizeFatooraWizardDraft } from '../src/services/fatooraWizard.js';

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

test('seven-step preparation requires valid choices, saved organization details and an EGS per available branch', () => {
  const initial = emptyFatooraWizardDraft();
  assert.equal(fatooraStepComplete(1, initial, org, branches), false);
  const selected = { ...initial, phase: 'phase2', environment: 'simulation', branches: [{ id: 'branch', egs: 'EGS-01' }], template: 'thermal' };
  for (const step of [1, 2, 3, 4, 5, 6]) assert.equal(fatooraStepComplete(step, selected, org, branches), true);
  assert.equal(fatooraStepComplete(3, selected, { ...org, vat_number: '123' }, branches), false);
  assert.equal(fatooraStepComplete(4, { ...selected, branches: [{ id: 'branch', egs: ' ' }] }, org, branches), false);
  assert.equal(fatooraStepComplete(4, selected, org, []), false);
  assert.equal(fatooraStepComplete(6, { ...selected, template: '' }, org, branches), false);
  assert.equal(fatooraStepComplete(7, selected, org, branches), false);
});

test('seven-step local drafts exclude secrets and reject malformed or duplicate branch selections', () => {
  const draft = { ...emptyFatooraWizardDraft(), step: 7, branches: [{ id: 'branch', egs: 'EGS-01', otp: '123456' }], otp: '123456', privateKey: 'secret' };
  const sanitized = sanitizeFatooraWizardDraft(draft);
  assert.deepEqual(sanitized.branches, [{ id: 'branch', egs: 'EGS-01' }]);
  assert.equal('otp' in sanitized, false);
  assert.equal('privateKey' in sanitized, false);
  assert.throws(() => sanitizeFatooraWizardDraft({ ...draft, step: 8 }), /INVALID_FATOORA_WIZARD_DRAFT/);
  assert.throws(() => sanitizeFatooraWizardDraft({ ...draft, branches: [draft.branches[0], draft.branches[0]] }), /INVALID_FATOORA_WIZARD_DRAFT/);
});

test('compliance onboarding allows sandbox, sends only public CSR, and excludes OTP from drafts', async () => {
  const draft = { ...emptyFatooraWizardDraft(), phase: 'phase2', environment: 'sandbox', branches: [{ id: 'branch', egs: 'EGS-01' }] };
  assert.equal(fatooraStepComplete(2, sanitizeFatooraWizardDraft(draft), org, branches), true);
  const body = prepareFatooraComplianceRequest({ ...org, id: 'org' }, draft, 'branch', '123456', 'public-csr');
  let invoked;
  const result = await requestFatooraCompliance({ functions: { invoke: async (name, options) => {
    invoked = { name, options };
    return { data: { status: 'compliance_issued', egs_unit_id: 'unit', environment: 'sandbox', secret: 'never-return' }, error: null };
  } } }, body);
  assert.equal(invoked.name, 'zatca-onboard');
  assert.deepEqual(invoked.options.body.csr_data, { common_name: 'EGS-01', serial_number: 'EGS-01', csr: 'public-csr' });
  assert.deepEqual(result, { status: 'compliance_issued', egs_unit_id: 'unit', environment: 'sandbox' });
  assert.equal('otp' in sanitizeFatooraWizardDraft({ ...draft, otp: body.otp, csr: 'public-csr' }), false);
  for (const [otp, csr, branch] of [['12345', 'csr', 'branch'], ['123456', '-----BEGIN PRIVATE KEY-----', 'branch'], ['123456', 'csr', 'missing']]) {
    assert.throws(() => prepareFatooraComplianceRequest(org, draft, branch, otp, csr), /INVALID_FATOORA_COMPLIANCE_REQUEST/);
  }
  await assert.rejects(requestFatooraCompliance({ functions: { invoke: async () => ({
    error: { context: new Response(JSON.stringify({ message: 'رمز OTP غير صالح' }), { status: 422 }) }
  }) } }, body), /رمز OTP غير صالح/);
  await assert.rejects(requestFatooraCompliance({ functions: { invoke: async () => ({
    data: { status: 'draft', egs_unit_id: 'unit', environment: 'sandbox' }
  }) } }, body), /تعذر تأكيد/);
});
