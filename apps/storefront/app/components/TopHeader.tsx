"use client";

import Link from "next/link";
import { useLang } from "../providers";

// En-tête supérieur (accueil uniquement — décision du fondateur) :
// deux états — invité → « Salut, bienvenue! » copié de l'en-tête
// Zalando ; connecté → salutation par le prénom.
// Ordre du fondateur, 26 déc. 2026 (soir) : copier l'en-tête Zalando à
// l'identique — phrase, taille ET graisse mesurées sur sa capture
// (720×1600 à DPR×2 → 360 CSS) : capitales 29 px image ≈ 14,5 CSS,
// ratio de capitales de Zalando Sans 0,714 → **20 px** ; graisse
// **500** (épaisseur de la hampe du « l », mesurée par intégrale
// d'encre donc insensible au JPEG : 4,79 px image chez l'original
// contre 3,8 à 400 / 4,85 à 500 / 5,9 à 600 chez nous) ; largeur
// **114 %** (`font-stretch`, l'axe `wdth` du fichier va de 75 à 125 :
// à 100 % la ligne mesure 317/322 px image au lieu des 343/349 de
// l'original — c'est ce qui faisait « pas pareil ») ; interligne 1,3,
// encre `#0a0a0a`, fond blanc pur. La phrase est celle de l'original,
// ponctuation comprise : « Salut, bienvenue! » — sans espace avant « ! ».
// L'en-tête est **fixe** (voir `.top-header`) : il ne défile pas.
// L'icône « 26lens » du fondateur (24 px) reste en fin d'en-tête et
// ouvre /search ; l'accès compte reste le tab personne de la barre.
//
// 26 déc. 2026 (nuit) — correction du fondateur : l'icône était un PNG
// coloré inversé par filtre quand l'en-tête passait en teinte Hero, ce qui
// donnait une « pastille marron » illisible. Elle est maintenant un vrai
// SVG **monochrome** qui prend `currentColor` : blanche sur fond sombre,
// noire sur fond clair — comme la salutation, dont l'encre est décidée par
// la luminance de la bande (`data-hero-ink`, voir `MobileHeroSection`).
function LensIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <g
        transform="translate(12 12) scale(0.94) translate(-12 -12)"
        stroke="currentColor"
        strokeWidth="2.6"
        fill="none"
      >
        <path d="M1.29 13.29V7.96Q1.29 3.96 5.29 3.96h13.42q4 0 4 4v5.33" strokeLinecap="butt" />
        <path d="M1.29 16v2.71q0 4 4 4H12" strokeLinecap="butt" />
        <polygon points="7.75,2.7 9.33,0.05 14.67,0.05 16.25,2.7" fill="currentColor" stroke="none" />
        <circle cx="11.96" cy="13.29" r="4" strokeWidth="2.2" />
        <circle cx="19.98" cy="19.98" r="2.67" fill="currentColor" stroke="none" />
      </g>
    </svg>
  );
}

export function TopHeader({ userName = null }: { userName?: string | null }) {
  const { t } = useLang();

  return (
    <>
      <header className="top-header">
        {userName ? (
          <p className="top-header-greeting">
            {t("مرحباً،", "Salut,")} <bdi className="top-header-name">{userName}</bdi>
            {"!"}
          </p>
        ) : (
          <p className="top-header-greeting">{t("مرحباً، أهلاً بك!", "Salut, bienvenue!")}</p>
        )}
        <Link className="top-header-lens" href="/search" aria-label={t("بحث", "Recherche")}>
          <LensIcon />
        </Link>
      </header>
      {/* Réserve la hauteur de l'en-tête fixe dans le flux. */}
      <div className="top-header-spacer" aria-hidden="true" />
    </>
  );
}
