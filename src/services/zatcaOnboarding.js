export const ZATCA_INVOICE_TYPES = ['simplified', 'standard', 'both'];
export const ZATCA_PLAN_FIELDS = ['plan_signature', 'plan_qr', 'plan_simplified', 'plan_standard'];

export function organizationReadiness(org) {
  const name = Boolean(String(org.name || '').trim());
  const vat = /^3\d{13}3$/.test(String(org.vat_number || '').trim());
  const commercial = Boolean(String(org.commercial_registration_number || '').trim());
  const addressText = String(org.address || '').trim();
  const placeholders = ['المملكة العربية السعودية', 'السعودية', 'saudi arabia', 'kingdom of saudi arabia'];
  const address = Boolean(addressText && !placeholders.includes(addressText.toLowerCase()));
  return { name, vat, commercial, address };
}

export function deviceReadiness(draft, branches) {
  return {
    branch: branches.some((branch) => branch.id === draft.branch_id),
    device: Boolean(String(draft.device_name || '').trim()) && String(draft.device_name || '').trim().length <= 100,
    invoiceType: ZATCA_INVOICE_TYPES.includes(draft.invoice_type)
  };
}

export function readinessPercent(org, draft, branches) {
  const taxChecks = Object.values(organizationReadiness(org)).filter(Boolean).length;
  const deviceChecks = Object.values(deviceReadiness(draft, branches)).filter(Boolean).length;
  return Math.round((taxChecks / 4) * 50 + (deviceChecks / 3) * 25);
}

export function emptyZatcaDraft(id) {
  return {
    id, branch_id: '', device_name: '', invoice_type: '', current_step: 1,
    plan_signature: false, plan_qr: false, plan_simplified: false, plan_standard: false,
    serverVersion: null, dirty: true
  };
}

export function sanitizeZatcaDraft(value) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' ||
      typeof value.branch_id !== 'string' || typeof value.device_name !== 'string' ||
      typeof value.invoice_type !== 'string' || !Number.isInteger(value.current_step) ||
      value.current_step < 1 || value.current_step > 4 ||
      (value.serverVersion !== null && typeof value.serverVersion !== 'string') ||
      typeof value.dirty !== 'boolean' || ZATCA_PLAN_FIELDS.some((field) => typeof value[field] !== 'boolean')) {
    throw new Error('INVALID_ZATCA_DRAFT');
  }
  return {
    id: value.id, branch_id: value.branch_id, device_name: value.device_name,
    invoice_type: value.invoice_type, current_step: value.current_step,
    ...Object.fromEntries(ZATCA_PLAN_FIELDS.map((field) => [field, value[field]])),
    serverVersion: value.serverVersion, dirty: value.dirty
  };
}

export function draftFromDatabase(row) {
  return sanitizeZatcaDraft({
    id: row.id, branch_id: row.branch_id || '', device_name: row.device_name,
    invoice_type: row.invoice_type, current_step: row.current_step,
    ...Object.fromEntries(ZATCA_PLAN_FIELDS.map((field) => [field, row[field]])),
    serverVersion: row.updated_at, dirty: false
  });
}

export function draftForDatabase(draft, orgId) {
  const value = sanitizeZatcaDraft(draft);
  return {
    id: value.id, org_id: orgId, branch_id: value.branch_id || null,
    device_name: value.device_name.trim(), invoice_type: value.invoice_type,
    current_step: value.current_step,
    ...Object.fromEntries(ZATCA_PLAN_FIELDS.map((field) => [field, value[field]]))
  };
}

export function mergeZatcaDrafts(localDrafts, remoteRows) {
  const result = new Map(remoteRows.map((row) => {
    const draft = draftFromDatabase(row);
    return [draft.id, draft];
  }));
  for (const draft of localDrafts.map(sanitizeZatcaDraft)) {
    if (draft.dirty) result.set(draft.id, draft);
    else if (!result.has(draft.id)) result.set(draft.id, { ...draft, dirty: true });
  }
  return [...result.values()];
}

export function prepareZatcaRequestDetails(org, draft, branches) {
  if (Object.values(organizationReadiness(org)).some((complete) => !complete) ||
      Object.values(deviceReadiness(draft, branches)).some((complete) => !complete)) {
    throw new Error('INCOMPLETE_ZATCA_DETAILS');
  }
  return JSON.stringify({
    organization: org.name.trim(), vat_number: org.vat_number.trim(),
    commercial_registration: org.commercial_registration_number.trim(),
    address: org.address.trim(), branch: branches.find((branch) => branch.id === draft.branch_id).name,
    device_name: draft.device_name.trim(), invoice_type: draft.invoice_type
  }, null, 2);
}
