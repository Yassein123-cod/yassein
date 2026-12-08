export function calculatePosTotals(items, defaultTaxRate) {
  if (!Number.isFinite(Number(defaultTaxRate)) || Number(defaultTaxRate) < 0 || Number(defaultTaxRate) > 100) {
    throw new Error('Invalid default tax rate');
  }
  const { rawSubtotal, rawTotal } = items.reduce(
    (totals, item) => {
      const price = Number(item.sale_price);
      const quantity = Number(item.qty);
      const taxRate = Number(item.tax_rate ?? defaultTaxRate);
      if (!Number.isFinite(price) || price < 0 || !Number.isFinite(quantity) || quantity <= 0 ||
          !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
        throw new Error('Invalid POS item price, quantity or tax rate');
      }
      const lineTotal = price * quantity;
      const lineSubtotal = taxRate > 0 ? lineTotal / (1 + taxRate / 100) : lineTotal;
      return {
        rawSubtotal: totals.rawSubtotal + lineSubtotal,
        rawTotal: totals.rawTotal + lineTotal
      };
    },
    { rawSubtotal: 0, rawTotal: 0 }
  );
  const subtotal = Number(rawSubtotal.toFixed(2));
  const totalAmount = Number(rawTotal.toFixed(2));

  return {
    subtotal,
    vatAmount: Number((totalAmount - subtotal).toFixed(2)),
    totalAmount
  };
}
