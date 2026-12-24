// Price display only. Amounts travel in millimes; nothing here does arithmetic
// on money that matters (fees, deposits, totals before payment).

export type Lang = "ar" | "fr";

export function formatMinor(amountMinor: number, lang: Lang = "ar") {
  const amount = new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(amountMinor / 1000);
  return `${amount} ${lang === "fr" ? "DT" : "د.ت"}`;
}
