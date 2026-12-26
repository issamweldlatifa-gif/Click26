"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { useLang } from "../providers";
import { Icon } from "./Icon";
import type { GlyphName } from "../../lib/icons";

// Carrousel héro « peek » plein hauteur — la section d'ouverture de la
// page d'accueil (ordre du fondateur, 26 déc. 2026, d'après le
// redécoupage Amazon mobile qu'il a envoyé).
//
// · Chaque carte fait `min(82vw, 360px)` de large et 380 px de haut :
//   la carte précédente et la suivante dépassent donc des deux bords
//   (dual edge peek), ce qui invite au glissement ;
// · défilement horizontal natif avec `scroll-snap-type: x mandatory`
//   et `snap-align: center` — aucune bibliothèque, aucun décalage de
//   mise en page, momentum natif iOS/Android ;
// · propriétés logiques partout (`inset-inline`, `padding-inline`,
//   `margin-inline`) : en arabe (RTL) le sens du glissement et le
//   contenu se retournent seuls ;
// · visuel : dégradé par carte + grand pictogramme de notre propre
//   famille d'icônes en blanc translucide (pas de fausse photo
//   produit), et un fondu sombre en bas de carte ;
// · `prefers-reduced-motion` coupe le `scroll-behavior: smooth` ;
// · **teinte d'ambiance** : la carte la plus proche du centre écrit sa
//   couleur (`tint`) dans `--hero-tint` sur `<html>` ; l'en-tête et la
//   barre de navigation sous lui s'en servent pour se teinter (voir
//   `.top-header` / `.subnav` dans `styles.css`). Aucun état React :
//   une variable CSS, zéro re-rendu. Au défilement vertical on pose
//   `data-hero-scrolled="true"` : la teinte s'efface et il ne reste que
//   l'en-tête blanc opaque, le reste passe dessous.
//
// Les trois cartes par défaut sont dans `HERO_SLIDES` : le jour où le
// CMS/API des campagnes existe, on remplace le tableau par l'appel,
// le composant ne change pas.
export type HeroSlide = {
  id: string;
  href: string;
  title: { ar: string; fr: string };
  subtitle: { ar: string; fr: string };
  badge: string;
  /** Dégradé CSS de la carte (couleurs de campagne, pas des tokens d'UI). */
  gradient: string;
  /** Couleur dominante du dégradé — sert de teinte à l'en-tête et au nav. */
  tint: string;
  glyph: GlyphName;
};

export const HERO_SLIDES: HeroSlide[] = [
  {
    id: "wallet",
    href: "/info/contact",
    title: { ar: "اشحن محفظتك في ثواني", fr: "Rechargez votre portefeuille en quelques secondes" },
    subtitle: {
      ar: "استعمل بطاقات الشحن من أقرب نقطة بيع بدون بطاقة بنكية",
      fr: "Cartes de recharge au point de vente le plus proche, sans carte bancaire",
    },
    badge: "C26 Pay",
    gradient: "linear-gradient(158deg, #0b1f4b 0%, #24306e 46%, #0b7291 100%)",
    tint: "#24306e",
    glyph: "Card",
  },
  {
    id: "point-relais",
    href: "/info/delivery",
    title: { ar: "استلم طردك وقت ما تحب", fr: "Récupérez votre colis quand vous voulez" },
    subtitle: {
      ar: "أكثر من 500 نقطة استلام قريبة ليك في كامل الجمهورية",
      fr: "Plus de 500 points relais près de chez vous, dans tout le pays",
    },
    badge: "Click26",
    gradient: "linear-gradient(158deg, #14121f 0%, #40204f 44%, #2c2f8a 100%)",
    tint: "#40204f",
    glyph: "Pin",
  },
  {
    id: "flash",
    href: "/products?promo=flash",
    title: { ar: "عروض الفلاش اليومية", fr: "Les ventes flash du jour" },
    subtitle: {
      ar: "تخفيضات حصرية تصل إلى 50% لفترة محدودة",
      fr: "Remises exclusives jusqu'à 50 %, pour une durée limitée",
    },
    badge: "Flash",
    gradient: "linear-gradient(158deg, #6f350c 0%, #c2621c 50%, #e0a526 100%)",
    tint: "#c2621c",
    glyph: "Percent",
  },
];

export function MobileHeroSection({ slides = HERO_SLIDES }: { slides?: HeroSlide[] }) {
  const { lang, t } = useLang();
  const trackRef = useRef<HTMLDivElement | null>(null);

  // Teinte d'ambiance + état « page défilée » : on écrit sur <html> dans
  // une boucle rAF (jamais de setState dans un effet, jamais de re-rendu).
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const root = document.documentElement;
    let frame = 0;

    const paint = () => {
      frame = 0;
      const middle = window.innerWidth / 2;
      const cards = track.querySelectorAll<HTMLElement>(".hero-card");
      let nearest = 0;
      let distance = Number.POSITIVE_INFINITY;
      cards.forEach((card, index) => {
        const box = card.getBoundingClientRect();
        const gap = Math.abs(box.left + box.width / 2 - middle);
        if (gap < distance) {
          distance = gap;
          nearest = index;
        }
      });
      const tint = slides[nearest]?.tint;
      if (tint) root.style.setProperty("--hero-tint", tint);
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
      root.style.removeProperty("--hero-tint");
      root.removeAttribute("data-hero-scrolled");
    };
  }, [slides]);

  return (
    <section className="hero-rail" aria-roledescription={t("كاروسيل", "carrousel")} aria-label={t("أبرز العروض", "À la une")}>
      <div className="hero-track" ref={trackRef}>
        {slides.map((slide) => (
          <Link
            key={slide.id}
            href={slide.href}
            className="hero-card"
            style={{ background: slide.gradient }}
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
