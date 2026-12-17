// Preview only. Production rates and totals must come from a signed server quote.
export function preview(parcels) {
  if (!Array.isArray(parcels) || !parcels.length) throw new Error("EMPTY_CART");
  let total = 0,
    advance = 0;
  for (const { amount, deposit } of parcels) {
    if (
      !Number.isSafeInteger(amount) ||
      !Number.isSafeInteger(deposit) ||
      deposit < 5000 ||
      deposit > 8000 ||
      amount < deposit ||
      !Number.isSafeInteger(total + amount)
    ) {
      throw new RangeError("INVALID_PARCEL");
    }
    total += amount;
    advance += deposit;
  }
  return { total, advance, due: total - advance };
}
