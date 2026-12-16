import { supabase } from '../lib/supabase';
import { buildAlerts, normalizeInvoiceNumber, toPersistedAlerts } from './anomalyDetection.js';

export const ATTACHMENT_BUCKET = 'invoice-attachments';

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (character) => `\\${character}`);
}

// ---------- attachments ----------

export async function uploadInvoiceAttachment({ orgId, blob, mimeType, extension }) {
  const path = `${orgId}/${new Date().getFullYear()}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage
    .from(ATTACHMENT_BUCKET)
    .upload(path, blob, { contentType: mimeType, upsert: false, cacheControl: '3600' });
  if (error) throw error;
  return path;
}

export async function getAttachmentUrl(path) {
  const { data, error } = await supabase.storage.from(ATTACHMENT_BUCKET).createSignedUrl(path, 300);
  if (error) throw error;
  return data.signedUrl;
}

// ---------- anomaly checks ----------

async function findPurchaseCandidates({ orgId, invoiceNumber, supplierId }) {
  const queries = [
    supabase
      .from('purchase_invoices')
      .select('id, invoice_number, invoice_date, total_amount, supplier_id')
      .eq('org_id', orgId)
      .ilike('invoice_number', escapeLike(invoiceNumber))
      .limit(20)
  ];
  if (supplierId) {
    // Same supplier: compare every invoice so formatting differences (INV-001 vs INV001) are still caught.
    queries.push(
      supabase
        .from('purchase_invoices')
        .select('id, invoice_number, invoice_date, total_amount, supplier_id')
        .eq('org_id', orgId)
        .eq('supplier_id', supplierId)
        .order('invoice_date', { ascending: false })
        .limit(1000)
    );
  }
  const results = await Promise.all(queries);
  const failed = results.find((result) => result.error);
  if (failed) throw failed.error;

  const rows = new Map();
  results.forEach((result) => (result.data || []).forEach((row) => rows.set(row.id, row)));
  const supplierIds = [...new Set([...rows.values()].map((row) => row.supplier_id))];
  let partners = new Map();
  if (supplierIds.length) {
    const { data, error } = await supabase
      .from('business_partners')
      .select('id, name, tax_number')
      .eq('org_id', orgId)
      .in('id', supplierIds);
    if (error) throw error;
    partners = new Map((data || []).map((partner) => [partner.id, partner]));
  }

  return [...rows.values()].map((row) => ({
    source: 'purchase_invoice',
    id: row.id,
    reference: row.invoice_number,
    invoiceNumber: row.invoice_number,
    date: row.invoice_date,
    total: Number(row.total_amount),
    supplier: {
      id: row.supplier_id,
      name: partners.get(row.supplier_id)?.name || '',
      taxNumber: partners.get(row.supplier_id)?.tax_number || ''
    }
  }));
}

async function findVoucherCandidates({ orgId, invoiceNumber }) {
  const { data, error } = await supabase
    .from('journal_entries')
    .select('id, entry_number, entry_date, vendor_name, vendor_invoice_number')
    .eq('org_id', orgId)
    .not('vendor_invoice_number', 'is', null)
    .ilike('vendor_invoice_number', escapeLike(invoiceNumber))
    .limit(20);
  if (error) throw error;
  return (data || []).map((row) => ({
    source: 'expense_voucher',
    id: row.id,
    reference: row.entry_number,
    invoiceNumber: row.vendor_invoice_number,
    date: row.entry_date,
    total: null,
    supplier: { id: '', name: row.vendor_name || '', taxNumber: '' }
  }));
}

async function loadBaseline({ orgId, branchId, expenseAccountId, invoiceDate }) {
  const { data, error } = await supabase.rpc('get_expense_baseline', {
    p_org_id: orgId,
    p_branch_id: branchId,
    p_account_id: expenseAccountId,
    p_as_of: invoiceDate,
    p_months: 3
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row ? { sampleCount: Number(row.sample_count), averageAmount: Number(row.average_amount) } : null;
}

// A check that cannot run (older database, network) never blocks saving; it is reported in `unavailable`.
export async function runInvoiceChecks({
  orgId, branchId, supplier, invoiceNumber, invoiceDate, expenseAccountId, netAmount, ocr, postedTotal, excludePurchaseId
}) {
  const unavailable = [];
  let candidates = [];
  let baseline = null;

  if (normalizeInvoiceNumber(invoiceNumber)) {
    const trimmed = String(invoiceNumber).trim();
    const [purchases, vouchers] = await Promise.allSettled([
      findPurchaseCandidates({ orgId, invoiceNumber: trimmed, supplierId: supplier.id }),
      findVoucherCandidates({ orgId, invoiceNumber: trimmed })
    ]);
    if (purchases.status === 'fulfilled') candidates = candidates.concat(purchases.value);
    else unavailable.push('duplicates');
    if (vouchers.status === 'fulfilled') candidates = candidates.concat(vouchers.value);
    else unavailable.push('duplicates');
  }

  if (branchId && expenseAccountId && Number(netAmount) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(invoiceDate || '')) {
    try {
      baseline = await loadBaseline({ orgId, branchId, expenseAccountId, invoiceDate });
    } catch {
      unavailable.push('baseline');
    }
  }

  return {
    alerts: buildAlerts({ invoiceNumber, supplier, candidates: candidates.filter((candidate) =>
      candidate.source !== 'purchase_invoice' || candidate.id !== excludePurchaseId), netAmount, baseline, ocr, postedTotal }),
    unavailable: [...new Set(unavailable)]
  };
}

// ---------- persisted alerts ----------

export async function recordAnomalyAlerts({ orgId, branchId, sourceType, sourceId, alerts }) {
  const payload = toPersistedAlerts(alerts);
  if (!payload.length) return 0;
  const { data, error } = await supabase.rpc('record_anomaly_alerts', {
    p_org_id: orgId,
    p_branch_id: branchId || null,
    p_source_type: sourceType,
    p_source_id: sourceId,
    p_alerts: payload
  });
  if (error) throw error;
  return Number(data) || 0;
}

export async function listOpenAlerts(orgId) {
  const { data, error } = await supabase
    .from('anomaly_alerts')
    .select('id, source_type, source_id, alert_type, severity, details, status, created_at')
    .eq('org_id', orgId)
    .eq('status', 'open')
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw error;
  return data || [];
}

export async function reviewAlert(alertId, status, note = null) {
  const { error } = await supabase.rpc('review_anomaly_alert', {
    p_alert_id: alertId,
    p_status: status,
    p_note: note
  });
  if (error) throw error;
}
