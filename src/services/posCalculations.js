export function calculatePosTotals(items, taxIncluded = true) {
  const rawTotal = items.reduce((sum, item) => sum + Number(item.price) * Number(item.qty), 0);
  const isTaxIncluded = (item) =>
    item.tax_included ?? item.taxIncluded ?? taxIncluded;
  const allItemsIncludeTax = items.every(isTaxIncluded);
  const noItemsIncludeTax = items.every((item) => !isTaxIncluded(item));

  if (allItemsIncludeTax) {
    const totalAmount = Number(rawTotal.toFixed(2));
    const subtotal = Number((totalAmount / 1.15).toFixed(2));
    return {
      subtotal,
      vatAmount: Number((totalAmount - subtotal).toFixed(2)),
      totalAmount
    };
  }

  if (noItemsIncludeTax) {
    const subtotal = Number(rawTotal.toFixed(2));
    const vatAmount = Number((subtotal * 0.15).toFixed(2));
    return {
      subtotal,
      vatAmount,
      totalAmount: Number((subtotal + vatAmount).toFixed(2))
    };
  }

  const rawSubtotal = items.reduce((sum, item) => {
    const lineAmount = Number(item.price) * Number(item.qty);
    return sum + (isTaxIncluded(item) ? lineAmount / 1.15 : lineAmount);
  }, 0);
  const rawGrossTotal = items.reduce((sum, item) => {
    const lineAmount = Number(item.price) * Number(item.qty);
    return sum + (isTaxIncluded(item) ? lineAmount : lineAmount * 1.15);
  }, 0);
  const totalAmount = Number(rawGrossTotal.toFixed(2));
  const subtotal = Number(rawSubtotal.toFixed(2));

  return {
    subtotal,
    vatAmount: Number((totalAmount - subtotal).toFixed(2)),
    totalAmount
  };
}
