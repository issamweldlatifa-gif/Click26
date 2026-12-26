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

/**
 * Découpe d'un prix pour la composition typographique « 35⁹⁰⁰ DT » :
 * l'entier en gros, les millimes en exposant, la devise à côté.
 * (Même contrat que `formatMinor` : les montants voyagent en millimes.)
 */
export function splitMinor(amountMinor: number, lang: Lang = "ar") {
  const major = Math.trunc(amountMinor / 1000);
  const minor = String(Math.abs(amountMinor % 1000)).padStart(3, "0");
  return {
    major: new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", {
      maximumFractionDigits: 0,
    }).format(major),
    minor,
    currency: lang === "fr" ? "DT" : "د.ت",
  };
}
