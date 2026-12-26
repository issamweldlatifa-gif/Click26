"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { useLang } from "../providers";
import { Icon } from "./Icon";
import type { GlyphName } from "../../lib/icons";
import { heroGeometry, heroProgress } from "../../lib/heroGeometry";
import {
  heroBackdropColors,
  heroBackdropGradient,
  heroBandColor,
  heroTabColor,
  luminanceOfHex,
  mixHex,
} from "../../lib/heroPalette";

/**
 * Carrousel héro de l’accueil — porté sur le modèle mobile `ayrovi_beta1`
 * (`src/features/home/HeroCarousel.tsx`, `heroCarouselLogic.ts`,
 * `heroPalette.ts`), ramené au web et à notre identité.
 *
 * Ce qui vient du modèle, à l’identique :
 *  • **Dimension de carte** : 74 % de la largeur d’écran, bornée 220–360 px,
 *    ratio 5/8 (donc plus haute que large) — voir `lib/heroGeometry.ts` ;
 *  • **Espacement** : gouttière aux deux bords = espace entre cartes = 8 px,
 *    cartes intérieures CENTRÉES, première et dernière posées sur leur
 *    gouttière ; `scroll-snap` natif sur ces mêmes arrêts ;
 *  • **Dérivation des couleurs** : la carte est un dégradé entre DEUX bords
 *    (`edgeTop`/`edgeBottom`) ; le fond de section reprend ces bords adoucis
 *    à 35 % vers la page, puis fond en 5 points vers la teinte de la barre
 *    du dessous ; la bande d’en-tête prend le bord HAUT et l’encre
 *    s’adapte (blanche sur fond sombre, mesurée en luminance) ;
 *  • **Le fondu SUIT LE DOIGT** : une couche de fond par carte, seule son
 *    opacité bouge, pilotée par l’avancement lu sur le défilement (rAF) —
 *    aucune minuterie, aucun saut en fin de geste ;
 *  • **En-tête + barre du dessous** : même avancement, couleur interpolée
 *    entre les deux cartes voisines (une écriture de variable CSS par
 *    image, sans re-rendu React).
 *
 * Ce qui est nôtre : le visuel est un pictogramme de notre famille
 * d’icônes (pas de fausse photo produit) et le badge de campagne.
 */

export type HeroSlide = {
  id: string;
  href: string;
  title: { ar: string; fr: string };
  subtitle: { ar: string; fr: string };
  badge: string;
  /** Bord haut du visuel — sert aussi de teinte à la bande d’en-tête. */
  edgeTop: string;
  /** Bord bas du visuel — d’où descend le fondu du fond de section. */
  edgeBottom: string;
  glyph: GlyphName;
};

/** Surface de la page (thème clair) : `--card` de la charte. */
const SURFACE = "#ffffff";

export const HERO_SLIDES: HeroSlide[] = [
  {
    id: "wallet",
    href: "/info/contact",
    title: { ar: "اشحن محفظتك في ثواني", fr: "Rechargez votre portefeuille en quelques secondes" },
    subtitle: { ar: "بلا بطاقة بنكية", fr: "Sans carte bancaire" },
    badge: "C26 Pay",
    edgeTop: "#0B1F4B",
    edgeBottom: "#0B7291",
    glyph: "Card",
  },
  {
    id: "point-relais",
    href: "/info/delivery",
    title: { ar: "استلم طردك وقت ما تحب", fr: "Récupérez votre colis quand vous voulez" },
    subtitle: { ar: "أكثر من 500 نقطة قريبة", fr: "Plus de 500 points relais" },
    badge: "Click26",
    edgeTop: "#14121F",
    edgeBottom: "#2C2F8A",
    glyph: "Pin",
  },
  {
    id: "flash",
    href: "/products?promo=flash",
    title: { ar: "عروض الفلاش اليومية", fr: "Les ventes flash du jour" },
    subtitle: { ar: "حتى 50% لمدّة محدودة", fr: "Jusqu’à 50 %, pour 48 h" },
    badge: "Flash",
    edgeTop: "#6F350C",
    edgeBottom: "#E0A526",
    glyph: "Percent",
  },
];

export function MobileHeroSection({ slides = HERO_SLIDES }: { slides?: HeroSlide[] }) {
  const { lang, t } = useLang();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const layersRef = useRef<HTMLDivElement | null>(null);

  // Palettes dérivées une seule fois : bords adoucis (fond), teinte de barre.
  const backdrops = useMemo(() => slides.map((slide) => heroBackdropColors(slide, SURFACE)), [slides]);
  const tabs = useMemo(() => slides.map((slide) => heroTabColor(slide, SURFACE)), [slides]);
  const bands = useMemo(() => slides.map((slide) => heroBandColor(slide, SURFACE)), [slides]);

  useEffect(() => {
    const track = trackRef.current;
    const layers = layersRef.current;
    if (!track || !layers) return;
    const root = document.documentElement;
    const nodes = Array.from(layers.children) as HTMLElement[];
    let frame = 0;
    let measuredViewport = -1;
    let geometry = heroGeometry(0, slides.length);
    const applied: number[] = [];
    let appliedBand = "";
    let appliedTab = "";
    // Encre courante (« light » = texte blanc) : on garde une hystérésis
    // pour qu'un aller-retour pile sur le seuil de luminance ne fasse pas
    // clignoter l'en-tête pendant le geste.
    let ink: "light" | "dark" | null = null;

    const paint = () => {
      frame = 0;
      // Géométrie : recalculée seulement quand la largeur change (pas de
      // lecture de mise en page à chaque image inutilement).
      if (track.clientWidth !== measuredViewport) {
        const card = track.firstElementChild as HTMLElement | null;
        measuredViewport = track.clientWidth;
        geometry = heroGeometry(measuredViewport, slides.length, card?.offsetWidth ?? 0);
      }
      const progress = heroProgress(Math.abs(track.scrollLeft), geometry.stops);

      // Couches : seule l’opacité bouge, et seulement si elle change.
      nodes.forEach((node, index) => {
        const opacity = index === 0 ? 1 : Math.min(1, Math.max(0, progress - (index - 1)));
        if (applied[index] !== opacity) {
          node.style.opacity = String(opacity);
          applied[index] = opacity;
        }
      });

      // Bande d’en-tête + barre du dessous : couleur interpolée entre les
      // deux cartes voisines, exactement à la position du doigt.
      const lower = Math.min(slides.length - 1, Math.floor(progress));
      const upper = Math.min(slides.length - 1, lower + 1);
      const amount = Math.min(1, Math.max(0, progress - lower));
      const band = mixHex(bands[lower], bands[upper], amount);
      const tab = mixHex(tabs[lower], tabs[upper], amount);
      if (band !== appliedBand) {
        root.style.setProperty("--hero-band", band);
        appliedBand = band;
        const luminance = luminanceOfHex(band);
        const next = ink === "dark"
          ? (luminance < 0.45 ? "light" : "dark")
          : (luminance > 0.55 ? "dark" : "light");
        if (next !== ink) {
          ink = next;
          root.dataset.heroInk = next;
        }
      }
      if (tab !== appliedTab) {
        root.style.setProperty("--hero-tab", tab);
        appliedTab = tab;
      }
      root.dataset.heroScrolled = window.scrollY > 6 ? "true" : "false";
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };

    paint();
    track.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      track.removeEventListener("scroll", schedule);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
      root.style.removeProperty("--hero-band");
      root.style.removeProperty("--hero-tab");
      root.removeAttribute("data-hero-ink");
      root.removeAttribute("data-hero-scrolled");
    };
  }, [slides, bands, tabs]);

  return (
    <section
      className="hero-rail"
      aria-roledescription={t("كاروسيل", "carrousel")}
      aria-label={t("أبرز العروض", "À la une")}
    >
      {/* Fond = le visuel : une couche par carte, empilées dans l’ordre ;
          la carte i apparaît par-dessus la précédente (fondu sans trou). */}
      <div className="hero-backdrop" aria-hidden="true" ref={layersRef}>
        {slides.map((slide, index) => (
          <div
            key={slide.id}
            className="hero-backdrop-layer"
            style={{ background: heroBackdropGradient(backdrops[index], tabs[index], SURFACE) }}
          />
        ))}
      </div>

      <div className="hero-track" ref={trackRef}>
        {slides.map((slide) => (
          <Link
            key={slide.id}
            href={slide.href}
            className="hero-card"
            style={{ backgroundImage: `linear-gradient(160deg, ${slide.edgeTop} 0%, ${slide.edgeBottom} 100%)` }}
            aria-label={lang === "fr" ? slide.title.fr : slide.title.ar}
          >
            <span className="hero-badge">{slide.badge}</span>
            <h2 className="hero-title">{lang === "fr" ? slide.title.fr : slide.title.ar}</h2>
            <p className="hero-sub">{lang === "fr" ? slide.subtitle.fr : slide.subtitle.ar}</p>
            <span className="hero-visual" aria-hidden="true">
              <Icon name={slide.glyph} size={168} />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
