"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { formatMinor, splitMinor } from "../../lib/money";
import { useLang } from "../providers";
import { Icon } from "./Icon";

/**
 * Carte produit sponsorisée — sous le carrousel héro.
 *
 * Mise en page reprise de la référence que le fondateur a envoyée
 * (26 déc. 2026, nuit) : **une carte bordée**, marque à gauche, vignette
 * produit sur fond gris au milieu, puis le titre et le prix ; le prix est
 * composé « gros entier + millimes en exposant + devise », avec le prix
 * conseillé barré à côté. Le bandeau « Sponsorisé ⓘ » n’est pas dans la
 * carte : il est **en dessous, aligné sur la fin de ligne**, comme la
 * référence.
 *
 * Le reste ne change pas : toute la carte est un lien vers la fiche
 * produit, retour tactile à l’appui, et l’analytique passe par deux points
 * d’accroche (`onImpression` une seule fois à 60 % de visibilité,
 * `onSelect` au clic) + `data-analytics-*`. Aucune requête réseau.
 */
export type SponsoredProduct = {
  id: string;
  slug: string;
  name: { ar: string; fr: string };
  /** Marque telle qu’elle s’écrit (à défaut de logo fourni). */
  brand: string;
  price: { amountMinor: number; currency: string };
  /** Prix conseillé barré, optionnel (millimes). */
  listPriceMinor?: number;
  imageUrl: string | null;
  /** Vendeur/annonceur qui paie la mise en avant. */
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
  const price = splitMinor(product.price.amountMinor, lang);

  // Impression : une fois, quand la carte est réellement vue.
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
    <section className="sponsored" aria-label={t("منتج مموّل", "Produit sponsorisé")}>
      <Link
        ref={ref}
        className="sponsored-card"
        href={`/products/${product.slug}`}
        onClick={() => onSelect?.(product.id, product.sponsor)}
        data-analytics="sponsored-product"
        data-analytics-id={product.id}
        data-analytics-sponsor={product.sponsor}
      >
        <span className="sponsored-brand">{product.brand}</span>

        <span className="sponsored-thumb">
          {product.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- image produit distante, format inconnu
            <img src={product.imageUrl} alt="" loading="lazy" />
          ) : (
            <Image src="/logo-26-active.png" width={44} height={44} alt="" />
          )}
        </span>

        <span className="sponsored-copy">
          <span className="sponsored-title">{name}</span>
          <span className="sponsored-prices">
            <span className="sponsored-price">
              <span className="sponsored-price-major">{price.major}</span>
              <sup className="sponsored-price-minor">{price.minor}</sup>
              <span className="sponsored-price-currency">{price.currency}</span>
            </span>
            {product.listPriceMinor ? (
              <span className="sponsored-list">
                {t("السعر المقترح:", "Prix conseillé :")}{" "}
                <s>{formatMinor(product.listPriceMinor, lang)}</s>
              </span>
            ) : null}
          </span>
        </span>
      </Link>

      <p className="sponsored-tag">
        {t("مُموّل", "Sponsorisé")}
        <Icon name="Info" size={16} />
      </p>
    </section>
  );
}
