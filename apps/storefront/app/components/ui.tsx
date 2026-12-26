"use client";

import Image from "next/image";
import Link from "next/link";
import type { CatalogProduct } from "../../lib/catalog";
import { formatMinor } from "../../lib/money";
import { useFavorites, useLang } from "../providers";
import { NavIcon } from "./Icon";

export function Price({ amountMinor, className }: { amountMinor: number; className?: string }) {
  const { lang } = useLang();
  return (
    <bdi dir="ltr" className={className}>
      {formatMinor(amountMinor, lang)}
    </bdi>
  );
}

export function ProductCard({ product }: { product: CatalogProduct }) {
  const { lang, t } = useLang();
  const { isFavorite, toggleFavorite } = useFavorites();
  const fav = isFavorite(product.slug);

  return (
    <div className="card">
      <Link className="card-link" href={`/products/${product.slug}`}>
        <span className="card-media">
          {product.imageUrl ? (
            <Image
              src={product.imageUrl}
              alt={lang === "fr" ? product.name.fr : product.name.ar}
              width={240}
              height={180}
              sizes="(max-width: 640px) 50vw, 240px"
            />
          ) : (
            <Image src="/logo.jpg" alt="" width={240} height={180} sizes="(max-width: 640px) 50vw, 240px" />
          )}
        </span>
        <h3>{lang === "fr" ? product.name.fr : product.name.ar}</h3>
        <p className="muted">{lang === "fr" ? product.name.ar : product.name.fr}</p>
        <Price amountMinor={product.price.amountMinor} className="price" />
      </Link>
      {/* القلب: وقت الضغط يتعبّى بالأزرق ويتسجّل في المفضلة (بادج الشريط يتبع العدد) */}
      <button
        type="button"
        className={fav ? "card-fav card-fav--on" : "card-fav"}
        aria-pressed={fav}
        aria-label={fav ? t("نزّع من المفضلة", "Retirer des favoris") : t("زيد للمفضلة", "Ajouter aux favoris")}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          toggleFavorite(product.slug);
        }}
      >
        <NavIcon name="heart" size={20} />
      </button>
    </div>
  );
}

export function EmptyState({ title, body, cta }: { title: string; body: string; cta?: { href: string; label: string } }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <p>{body}</p>
      {cta ? (
        <Link className="btn btn-primary" href={cta.href}>
          {cta.label}
        </Link>
      ) : null}
    </div>
  );
}
