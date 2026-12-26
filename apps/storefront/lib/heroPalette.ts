/**
 * Carrousel héro — helpers de couleur PURS (portés depuis le modèle mobile
 * `ayrovi_beta1` → `apps/mobile/src/features/home/heroPalette.ts`).
 *
 * Pourquoi ce module existe : le fond du carrousel, la bande d'en-tête, la
 * barre de navigation sous elle et le fondu vers la page sont tous dérivés
 * de la couleur de la carte active. Cette dérivation doit être testable et
 * partagée (aucun accès au DOM ici), exactement comme côté mobile.
 *
 * Le modèle ne « réinvente » pas de couleurs : la palette d'une carte, ce
 * sont ses DEUX BORDS (le haut et le bas de son visuel) ; tout le reste est
 * un mélange linéaire de ces bords avec la surface de la page.
 */

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `#rgb` / `#rrggbb` ⇒ composantes — `null` si le format est inattendu. */
export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const value = hex.trim();
  if (!HEX_RE.test(value)) return null;
  const clean = value.slice(1);
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const n = Number.parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** Luminance relative (Rec. 709) — la même formule que côté mobile. */
export function luminanceOfHex(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 1; // pas de couleur ⇒ on suppose un fond clair
  return (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
}

/** Encre posée sur un fond adaptatif : claire sur fond sombre, sombre sinon. */
export function adaptiveInk(background: string, dark = "#0a0a0a", light = "#ffffff"): string {
  return luminanceOfHex(background) > 0.5 ? dark : light;
}

/** Mélange linéaire de deux couleurs `#rrggbb` (`amount` : 0 = `from`, 1 = `to`). */
export function mixHex(from: string, to: string, amount: number): string {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  if (!a || !b) return from;
  const t = Math.min(1, Math.max(0, amount));
  const channel = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, "0");
  return `#${channel(a.r, b.r)}${channel(a.g, b.g)}${channel(a.b, b.b)}`.toUpperCase();
}

/** Couleur `#rrggbb` avec une opacité `alpha` (0..1), en `rgba(...)`. */
export function withAlpha(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return `rgba(0,0,0,${alpha})`;
  return `rgba(${rgb.r},${rgb.g},${rgb.b},${Math.min(1, Math.max(0, alpha))})`;
}

/** Les deux bords du visuel d'une carte (repli = surface de la page). */
export function heroEdgeColors(
  card: { edgeTop?: string; edgeBottom?: string },
  fallback: string,
): { top: string; bottom: string } {
  const valid = (value?: string): string => {
    const clean = (value ?? "").trim();
    return HEX_RE.test(clean) ? clean : "";
  };
  const top = valid(card.edgeTop) || fallback;
  const bottom = valid(card.edgeBottom) || top;
  return { top, bottom };
}

/**
 * Fond de la section : les bords EXACTS du visuel, adoucis de justesse
 * (35 % vers la surface) — jamais délavés. Même dosage que le mobile.
 */
export function heroBackdropColors(
  card: { edgeTop?: string; edgeBottom?: string },
  surface: string,
): { top: string; bottom: string } {
  const edge = heroEdgeColors(card, surface);
  return { top: mixHex(edge.top, surface, 0.35), bottom: mixHex(edge.bottom, surface, 0.35) };
}

/**
 * Bande du haut (en-tête + barre de navigation) : le bord haut du visuel,
 * à peine éclairci (16 % vers la page).
 *
 * Écart assumé avec le mobile : le modèle y prend le fond adouci à 35 %,
 * mais sur un visuel presque noir (notre carte « points relais ») ce dosage
 * vire au **gris plat** — le fondateur l'a lu comme « bandeau cassé »
 * (capture du 26 déc. 2026 au soir). À 16 %, la bande garde la teinte du
 * visuel, saturée et sombre, avec l'encre blanche : plus proche de la
 * référence Amazon qu'il a envoyée.
 */
export function heroBandColor(card: { edgeTop?: string; edgeBottom?: string }, surface: string): string {
  const edge = heroEdgeColors(card, surface);
  return mixHex(edge.top, surface, 0.16);
}

/**
 * Teinte de la barre sous le carrousel : le bord BAS du visuel, éclairci à
 * 55 % vers la page (même recette que les onglets du modèle mobile). C’est le
 * dernier point du dégradé de fond, pas une couleur de barre.
 */
export function heroTabColor(card: { edgeTop?: string; edgeBottom?: string }, surface: string): string {
  return mixHex(heroBackdropColors(card, surface).bottom, surface, 0.55);
}

/**
 * Dégradé d'une couche de fond. Cinq points, comme le modèle : la teinte
 * pleine tient jusqu'aux deux tiers, croisement haut→bas, puis un fondu
 * court (sous les cartes) qui rejoint exactement la teinte de la barre.
 */
export const HERO_EDGE_LOCATIONS = [0, 0.62, 0.92, 0.985, 1] as const;

export function heroBackdropGradient(
  colors: { top: string; bottom: string },
  tab: string,
  surface: string,
): string {
  const [a, b, c, d, e] = HERO_EDGE_LOCATIONS;
  const fade = mixHex(colors.bottom, surface, 0.45);
  return `linear-gradient(to bottom, ${colors.top} ${a * 100}%, ${colors.top} ${b * 100}%, ${colors.bottom} ${c * 100}%, ${fade} ${d * 100}%, ${tab} ${e * 100}%)`;
}
