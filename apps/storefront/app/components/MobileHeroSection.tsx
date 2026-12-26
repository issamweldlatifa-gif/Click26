"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { useLang } from "../providers";
import { heroGeometry, heroProgress, type HeroGeometry } from "../../lib/heroGeometry";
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
 *  • **Dérivation des couleurs** : la carte est un visuel entre DEUX bords
 *    (`edgeTop`/`edgeBottom`) ; le fond de section reprend ces bords adoucis
 *    à 35 % vers la page, puis fond en 5 points vers la teinte de la barre
 *    du dessous ; la bande d’en-tête prend le bord HAUT et l’encre
 *    s’adapte (blanche sur fond sombre, mesurée en luminance) ;
 *  • **Le fondu SUIT LE DOIGT** : une couche de fond par carte, seule son
 *    opacité bouge, pilotée par l’avancement lu sur le défilement (rAF) ;
 *  • **Autoplay** : avance seule jusqu’à la dernière carte (jamais de
 *    boucle), pause au toucher, onglet caché ou `prefers-reduced-motion` ;
 *  • **En-tête + barre du dessous** : même avancement, couleur interpolée
 *    entre les cartes voisines (une écriture de variable CSS par image,
 *    sans re-render React).
 *
 * 26 déc. 2026 (nuit) — le fondateur a jugé les pictogrammes translucides
 * « pas professionnels » : chaque carte porte maintenant un **visuel**
 * (fichier local, rendu 3D), avec un voile sombre en haut pour le texte.
 */

export type HeroSlide = {
  id: string;
  href: string;
  title: { ar: string; fr: string };
  subtitle: { ar: string; fr: string };
  badge: string;
  /** Visuel de la carte — fichier local, jamais une URL distante. */
  image: string;
  /** Bord haut du visuel (mesuré sur l’image) — teinte de la bande d’en-tête. */
  edgeTop: string;
  /** Bord bas du visuel — d’où descend le fondu du fond de section. */
  edgeBottom: string;
};

/** Surface de la page (thème clair) : `--card` de la charte. */
const SURFACE = "#ffffff";
/** Cadence de l’autoplay (modèle : `autoplayIntervalMs`). */
const AUTOPLAY_MS = 5200;

export const HERO_SLIDES: HeroSlide[] = [
  {
    id: "wallet",
    href: "/info/contact",
    title: { ar: "اشحن محفظتك في ثواني", fr: "Rechargez votre portefeuille en quelques secondes" },
    subtitle: { ar: "بلا بطاقة بنكية", fr: "Sans carte bancaire" },
    badge: "C26 Pay",
    image: "/hero/card-wallet.jpg",
    edgeTop: "#030D17",
    edgeBottom: "#124054",
  },
  {
    id: "point-relais",
    href: "/info/delivery",
    title: { ar: "استلم طردك وقت ما تحب", fr: "Récupérez votre colis quand vous voulez" },
    subtitle: { ar: "أكثر من 500 نقطة قريبة", fr: "Plus de 500 points relais" },
    badge: "Click26",
    image: "/hero/card-relais.jpg",
    edgeTop: "#0D0E1D",
    edgeBottom: "#3E3D4C",
  },
  {
    id: "flash",
    href: "/products?promo=flash",
    title: { ar: "عروض الفلاش اليومية", fr: "Les ventes flash du jour" },
    subtitle: { ar: "حتى 50% لمدّة محدودة", fr: "Jusqu’à 50 %, pour 48 h" },
    badge: "Flash",
    image: "/hero/card-flash.jpg",
    edgeTop: "#3E1B09",
    edgeBottom: "#D5903E",
  },
];

export function MobileHeroSection({
  slides = HERO_SLIDES,
  children,
}: {
  slides?: HeroSlide[];
  /** Contenu rattaché au héro (la carte sponsorisée du modèle). */
  children?: React.ReactNode;
}) {
  const { lang, t } = useLang();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const layersRef = useRef<HTMLDivElement | null>(null);
  // Partagés avec l’autoplay : dernière géométrie mesurée et avancement lu.
  const geometryRef = useRef<HeroGeometry | null>(null);
  const progressRef = useRef(0);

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
    let appliedNav = "";
    // Encre courante (« light » = texte blanc) : hystérésis pour qu’un
    // aller-retour pile sur le seuil de luminance ne fasse pas clignoter
    // l’en-tête pendant le geste.
    let ink: "light" | "dark" | null = null;

    const paint = () => {
      frame = 0;
      if (track.clientWidth !== measuredViewport) {
        const card = track.firstElementChild as HTMLElement | null;
        measuredViewport = track.clientWidth;
        geometry = heroGeometry(measuredViewport, slides.length, card?.offsetWidth ?? 0);
        geometryRef.current = geometry;
      }
      const progress = heroProgress(Math.abs(track.scrollLeft), geometry.stops);
      progressRef.current = progress;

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
      // Barre du dessous : même teinte, un cran plus claire. La séparation
      // vient de la COULEUR, jamais d'un filet (référence du fondateur).
      const nav = mixHex(band, "#ffffff", 0.1);
      if (nav !== appliedNav) {
        root.style.setProperty("--hero-nav", nav);
        appliedNav = nav;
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
      root.style.removeProperty("--hero-nav");
      root.removeAttribute("data-hero-ink");
      root.removeAttribute("data-hero-scrolled");
    };
  }, [slides, bands, tabs]);

  // Autoplay du modèle : on avance jusqu’à la dernière carte, jamais de
  // boucle ; le geste, le focus, l’onglet caché ou `prefers-reduced-motion`
  // mettent en pause.
  useEffect(() => {
    const track = trackRef.current;
    if (!track || slides.length < 2) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let paused = false;

    const advance = () => {
      const geometry = geometryRef.current;
      if (paused || document.hidden || !geometry) return;
      const current = Math.round(progressRef.current);
      const nextIndex = current + 1;
      if (nextIndex > slides.length - 1) return;
      const target = geometry.stops[Math.min(nextIndex, geometry.stops.length - 1)];
      if (target === undefined) return;
      const rtl = window.getComputedStyle(track).direction === "rtl";
      track.scrollTo({ left: rtl ? -target : target, behavior: "smooth" });
    };

    const timer = window.setInterval(advance, AUTOPLAY_MS);
    const hold = () => { paused = true; };
    const release = () => { paused = false; };
    track.addEventListener("pointerdown", hold);
    track.addEventListener("pointerup", release);
    track.addEventListener("pointercancel", release);
    track.addEventListener("focusin", hold);
    track.addEventListener("focusout", release);
    window.addEventListener("touchend", release);
    return () => {
      window.clearInterval(timer);
      track.removeEventListener("pointerdown", hold);
      track.removeEventListener("pointerup", release);
      track.removeEventListener("pointercancel", release);
      track.removeEventListener("focusin", hold);
      track.removeEventListener("focusout", release);
      window.removeEventListener("touchend", release);
    };
  }, [slides.length]);

  return (
    <section
      className="hero-rail"
      aria-roledescription={t("كاروسيل", "carrousel")}
      aria-label={t("أبرز العروض", "À la une")}
    >
      {/* Scène du carrousel : le fond dérivé couvre EXACTEMENT la piste
          (pas la carte sponsorisée qui suit), puis s’éteint dans la teinte
          de la barre — c’est la « bande » du modèle. */}
      <div className="hero-stage">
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
              style={{
                backgroundImage: `url("${slide.image}"), linear-gradient(160deg, ${slide.edgeTop} 0%, ${slide.edgeBottom} 100%)`,
              }}
              aria-label={lang === "fr" ? slide.title.fr : slide.title.ar}
            >
              <span className="hero-card-scrim" aria-hidden="true" />
              <span className="hero-badge">{slide.badge}</span>
              <h2 className="hero-title">{lang === "fr" ? slide.title.fr : slide.title.ar}</h2>
              <p className="hero-sub">{lang === "fr" ? slide.subtitle.fr : slide.subtitle.ar}</p>
            </Link>
          ))}
        </div>
      </div>

      {/* Rattaché au héro : la carte sponsorisée est DANS la section (modèle
          du fondateur, capture du 26 déc. 2026) — elle suit donc le fond
          dérivé de la carte active au lieu d’être un bloc séparé. */}
      {children}
    </section>
  );
}
