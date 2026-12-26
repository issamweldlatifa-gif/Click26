"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { formatMinor } from "../../lib/money";
import { useLang } from "../providers";
import { Icon } from "./Icon";

// Bandeau produit sponsorisé — une seule ligne compacte, à placer juste
// sous le carrousel héro (ordre du fondateur, 26 déc. 2026, d'après le
// redécoupage Amazon mobile).
//
// · vignette carrée 56×56 sur fond gris très clair, image en
//   `object-fit: contain` (le produit ne se déforme pas) ;
// · titre sur 2 lignes maximum avec troncature, puis le prix local en
//   gras (`49,900 DT` / `49,900 د.ت` via `formatMinor`) ;
// · micro-étiquette « Sponsorisé / مُموّل » + petite icône (i), alignée
//   en bas côté fin ;
// · toute la ligne est un lien vers la fiche produit, avec retour
//   tactile (`:active` → `--paper`) ;
// · **analytique** : `onImpression` (IntersectionObserver, une seule
//   fois à 60 % visible) et `onSelect` (clic) sont des points d'accroche
//   prêts pour le vrai outil de mesure — aucun réseau ici ;
// · propriétés logiques (`padding-inline`, `inset-inline`, `margin-inline`)
//   pour que l'alignement se retourne seul en arabe.
export type SponsoredProduct = {
  id: string;
  slug: string;
  name: { ar: string; fr: string };
  price: { amountMinor: number; currency: string };
  imageUrl: string | null;
  /** Nom du vendeur/la marque qui paie la mise en avant. */
  sponsor: string;
};

export function SponsoredProductStrip({
  product,
  onImpression,
  onSelect,
}: {
  product: SponsoredProduct;
  onImpression?: (id: string, sponsor: string) => void;
  onSelect?: (id: string, sponsor: string) => void;
}) {
  const { lang, t } = useLang();
  const ref = useRef<HTMLAnchorElement | null>(null);
  const name = lang === "fr" ? product.name.fr : product.name.ar;

  // Impression : une fois, quand la bande est réellement vue.
  useEffect(() => {
    const el = ref.current;
    if (!el || !onImpression) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            onImpression(product.id, product.sponsor);
            observer.disconnect();
          }
        }
      },
      { threshold: 0.6 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [onImpression, product.id, product.sponsor]);

  return (
    <Link
      ref={ref}
      className="sponsored"
      href={`/products/${product.slug}`}
      onClick={() => onSelect?.(product.id, product.sponsor)}
      data-analytics="sponsored-product"
      data-analytics-id={product.id}
      data-analytics-sponsor={product.sponsor}
    >
      <span className="sponsored-thumb">
        {product.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- image produit distante, format inconnu
          <img src={product.imageUrl} alt="" loading="lazy" />
        ) : (
          <Image src="/logo-26-active.png" width={40} height={40} alt="" />
        )}
      </span>

      <span className="sponsored-info">
        <span className="sponsored-title">{name}</span>
        <span className="sponsored-price">{formatMinor(product.price.amountMinor, lang)}</span>
      </span>

      <span className="sponsored-tag">
        {t("مُموّل", "Sponsorisé")}
        <Icon name="Info" size={12} />
      </span>
    </Link>
  );
}
