export function createZatcaPayload(values) {
  const encoder = new TextEncoder();
  const bytes = values.flatMap((value, index) => {
    const encoded = encoder.encode(String(value ?? ''));
    if (encoded.length > 255) throw new Error('Invoice data exceeds the ZATCA QR field size limit');
    return [index + 1, encoded.length, ...encoded];
  });
  return btoa(String.fromCharCode(...bytes));
}

export function createInvoiceQr({ invoiceNumber, organizationName, issuedAt, total, tax, currency }) {
  return JSON.stringify({ invoiceNumber, organizationName, issuedAt, total, tax, currency });
}

export function isZatcaPayload(payload) {
  if (typeof payload !== 'string' || !payload || payload.startsWith('NamatZATCA|')) return false;
  try {
    const bytes = atob(payload);
    let offset = 0;
    for (let tag = 1; tag <= 5; tag += 1) {
      if (offset + 2 > bytes.length || bytes.charCodeAt(offset) !== tag) return false;
      offset += 2 + bytes.charCodeAt(offset + 1);
      if (offset > bytes.length) return false;
    }
    return offset === bytes.length;
  } catch {
    return false;
  }
}
