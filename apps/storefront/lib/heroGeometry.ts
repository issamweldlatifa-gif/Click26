/**
 * Carrousel héro — géométrie pure (portée depuis le modèle mobile
 * `ayrovi_beta1` → `apps/mobile/src/features/home/heroCarouselLogic.ts`).
 *
 * Modèle « gouttière égale + carte centrée », décidé sur la référence
 * Amazon mobile (~536 × 857 px) :
 *  • la gouttière aux DEUX bords de l'écran vaut l'espace ENTRE deux cartes ;
 *  • chaque carte intérieure se CENTRE à son point d'arrêt ;
 *  • la première carte repose sur la gouttière de départ, la dernière sur la
 *    gouttière de fin, bornées par `maxScroll` — jamais de carte en double ;
 *  • la largeur est une PART de l'écran (74 %), bornée pour les tablettes.
 *
 * Les valeurs sont dupliquées dans `styles.css` (clamp + gap + aspect) :
 * une seule source pour les nombres, celle-ci, et le CSS les reflète.
 */

/** Largeur / hauteur ≈ 536 / 857 (la carte est nettement plus haute que large). */
export const HERO_CARD_ASPECT = 5 / 8;
/** Espace entre deux cartes (proportions Amazon : serrées). */
export const HERO_CARD_GAP = 8;
/** Gouttière aux bords de l'écran : la MÊME valeur que l'espace entre cartes. */
export const HERO_EDGE_GUTTER = HERO_CARD_GAP;
/** Part de l'écran occupée par la carte active ; les voisines se devinent. */
export const HERO_CARD_RATIO = 0.74;
/** Bornes : téléphone étroit (220) et tablette (360). */
export const HERO_CARD_MIN = 220;
export const HERO_CARD_MAX = 360;

export interface HeroGeometry {
  /** Largeur de la carte. */
  cardWidth: number;
  /** Pas entre deux cartes (carte + espace). */
  stride: number;
  /** Gouttière de départ / de fin. */
  startInset: number;
  endInset: number;
  /** Position du bord d'une carte CENTRÉE. */
  centerInset: number;
  /** Ce qu'on retranche d'un pas pour centrer la carte `index ≥ 1`. */
  centeringOffset: number;
  /** Défilement maximal : borne le repos de la dernière carte. */
  maxScroll: number;
  /** Points d'arrêt, strictement croissants (0 … maxScroll). */
  stops: number[];
}

/** Largeur de carte pour un écran donné (miroir exact du clamp CSS). */
export function heroCardWidth(screenWidth: number): number {
  const width = Math.max(0, screenWidth);
  const wanted = Math.round(width * HERO_CARD_RATIO);
  const room = Math.max(0, width - 2 * HERO_EDGE_GUTTER);
  return Math.round(Math.min(room, Math.min(HERO_CARD_MAX, Math.max(HERO_CARD_MIN, wanted))));
}

export function heroGeometry(screenWidth: number, count = 1, measuredCardWidth = 0): HeroGeometry {
  const cards = Math.max(1, Math.floor(count));
  const width = Math.max(0, screenWidth);
  // La largeur mesurée (le CSS fait foi) prime ; sinon on déduit du clamp.
  const cardWidth = measuredCardWidth > 0 ? Math.round(measuredCardWidth) : heroCardWidth(width);
  const centerInset = Math.max(0, (width - cardWidth) / 2);
  const startInset = Math.min(HERO_EDGE_GUTTER, centerInset);
  const stride = cardWidth + HERO_CARD_GAP;
  const contentWidth = startInset + cards * cardWidth + (cards - 1) * HERO_CARD_GAP + startInset;
  const maxScroll = Math.max(0, contentWidth - width);
  const centeringOffset = Math.max(0, centerInset - startInset);

  const stops: number[] = [];
  for (let index = 0; index < cards; index += 1) {
    const raw = index <= 0
      ? 0
      : Math.min(maxScroll, Math.max(0, index * Math.max(0, stride) - centeringOffset));
    if (stops.length === 0 || raw > stops[stops.length - 1]) stops.push(raw);
  }

  return { cardWidth, stride, startInset, endInset: startInset, centerInset, centeringOffset, maxScroll, stops };
}

/**
 * Défilement → avancement « en cartes » (0 → n−1), linéaire entre deux
 * arrêts. C'est cet avancement qui fait suivre le doigt aux couleurs :
 * aucune minuterie, aucun saut une fois le geste fini.
 */
export function heroProgress(offset: number, stops: readonly number[]): number {
  if (stops.length === 0) return 0;
  const distance = Math.abs(offset);
  if (distance <= stops[0]) return 0;
  for (let index = 1; index < stops.length; index += 1) {
    const previous = stops[index - 1];
    const current = stops[index];
    if (distance <= current) {
      const span = current - previous;
      const within = span > 0 ? (distance - previous) / span : 1;
      return index - 1 + Math.min(1, Math.max(0, within));
    }
  }
  return stops.length - 1;
}
