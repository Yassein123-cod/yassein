const PAGE_SIZE = 500;
const PARTNER_BATCH_SIZE = 100;
const PURCHASE_COLUMNS = 'id, branch_id, supplier_id, invoice_number, invoice_date, description, expense_account_id, payment_account_id, subtotal, vat_amount, total_amount, journal_entry_id';

async function loadPurchaseRows(client, orgId, withAttachment) {
  const rows = [];
  for (let offset = 0; ;) {
    const { data, error } = await client.from('purchase_invoices')
      .select(withAttachment ? `${PURCHASE_COLUMNS}, attachment_url` : PURCHASE_COLUMNS)
      .eq('org_id', orgId)
      .order('invoice_date', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('INVALID_PURCHASE_REGISTER_RESPONSE');
    if (!data.length) return rows;
    rows.push(...data);
    offset += data.length;
  }
}

export async function loadPurchaseRegister(client, orgId) {
  let rows;
  try {
    rows = await loadPurchaseRows(client, orgId, true);
  } catch (error) {
    if (!['42703', 'PGRST204'].includes(error?.code) || !String(error.message).includes('attachment_url')) throw error;
    rows = await loadPurchaseRows(client, orgId, false);
  }

  const ids = [...new Set(rows.map((row) => row.supplier_id).filter(Boolean))];
  const suppliers = {};
  for (let offset = 0; offset < ids.length; offset += PARTNER_BATCH_SIZE) {
    const batch = ids.slice(offset, offset + PARTNER_BATCH_SIZE);
    for (let partnerOffset = 0; ;) {
      const { data, error } = await client.from('business_partners')
        .select('id, name, tax_number')
        .eq('org_id', orgId)
        .in('id', batch)
        .order('id')
        .range(partnerOffset, partnerOffset + PARTNER_BATCH_SIZE - 1);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error('INVALID_PURCHASE_SUPPLIER_RESPONSE');
      if (!data.length) break;
      for (const supplier of data) suppliers[supplier.id] = supplier;
      partnerOffset += data.length;
    }
  }
  return { rows, suppliers };
}

export function canDuplicatePurchaseAtRate(invoice, taxRate) {
  const subtotal = Number(invoice.subtotal);
  const vat = Number(invoice.vat_amount);
  const rate = Number(taxRate);
  return Number.isFinite(subtotal) && subtotal > 0 && Number.isFinite(vat) &&
    Number.isFinite(rate) && Math.round(subtotal * rate) === Math.round(vat * 100);
}

export function purchaseMutationSnapshot(invoice) {
  return {
    id: invoice.id, branch_id: invoice.branch_id, supplier_id: invoice.supplier_id,
    invoice_number: invoice.invoice_number, invoice_date: invoice.invoice_date,
    description: invoice.description, expense_account_id: invoice.expense_account_id,
    payment_account_id: invoice.payment_account_id, subtotal: Number(invoice.subtotal),
    vat_amount: Number(invoice.vat_amount), total_amount: Number(invoice.total_amount),
    journal_entry_id: invoice.journal_entry_id, attachment_url: invoice.attachment_url ?? null
  };
}

export async function mutatePurchaseInvoice(client, orgId, invoice, changes = null) {
  const { data, error } = await client.rpc('mutate_purchase_invoice', {
    p_org_id: orgId,
    p_invoice_id: invoice.id,
    p_expected: purchaseMutationSnapshot(invoice),
    p_delete: changes === null,
    ...(changes || {})
  });
  if (error) throw error;
  if (!data || data.invoice_id !== invoice.id) throw new Error('INVALID_PURCHASE_MUTATION_RESULT');
  return data;
}
