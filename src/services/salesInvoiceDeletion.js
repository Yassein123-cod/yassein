export function salesInvoiceDeletionSnapshot(invoice) {
  return {
    invoice_number: invoice.invoice_number,
    customer_id: invoice.customer_id ?? null,
    customer_name: invoice.customer_name ?? null,
    branch_id: invoice.branch_id,
    subtotal: Number(invoice.subtotal),
    vat_amount: Number(invoice.vat_amount),
    total_amount: Number(invoice.total_amount),
    items: invoice.items
  };
}

export async function deleteSalesInvoice(client, orgId, invoice) {
  const { data, error } = await client.rpc('delete_sales_invoice', {
    p_org_id: orgId,
    p_invoice_id: invoice.id,
    p_expected: salesInvoiceDeletionSnapshot(invoice)
  });
  if (error) throw error;
  if (!data || data.invoice_id !== invoice.id) throw new Error('INVALID_SALES_DELETE_RESULT');
  return data;
}
