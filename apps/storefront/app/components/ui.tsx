"use client";

import Link from "next/link";
import type { CatalogProduct } from "../../lib/catalog";
import { formatMinor } from "../../lib/money";
import { useLang } from "../providers";

export function Price({ amountMinor, className }: { amountMinor: number; className?: string }) {
  const { lang } = useLang();
  return (
    <bdi dir="ltr" className={className}>
      {formatMinor(amountMinor, lang)}
    </bdi>
  );
}

export function ProductCard({ product }: { product: CatalogProduct }) {
  const { lang } = useLang();

  return (
    <Link className="card" href={`/products/${product.slug}`}>
      <span className="card-media">
        {product.imageUrl ? (
          <img src={product.imageUrl} alt="" width="240" height="180" loading="lazy" />
        ) : (
          <img src="/logo.jpg" alt="" width="240" height="180" loading="lazy" />
        )}
      </span>
      <h3>{lang === "fr" ? product.name.fr : product.name.ar}</h3>
      <p className="muted">{lang === "fr" ? product.name.ar : product.name.fr}</p>
      <Price amountMinor={product.price.amountMinor} className="price" />
    </Link>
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
