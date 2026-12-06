export function calculatePosTotals(items, defaultTaxRate = 15) {
  const { rawSubtotal, rawTotal } = items.reduce(
    (totals, item) => {
      const price = Number(item.sale_price);
      const quantity = Number(item.qty);
      const taxRate = Number(item.tax_rate ?? defaultTaxRate);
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
