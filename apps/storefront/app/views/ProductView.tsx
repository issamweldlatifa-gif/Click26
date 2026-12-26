"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import type { CatalogProduct } from "../../lib/catalog";
import { useCart, useLang } from "../providers";
import { Price } from "../components/ui";

export function ProductView({ product }: { product: CatalogProduct }) {
  const { t, lang } = useLang();
  const { add } = useCart();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);

  const name = lang === "fr" ? product.name.fr : product.name.ar;
  const other = lang === "fr" ? product.name.ar : product.name.fr;
  const description = lang === "fr" ? product.description.fr : product.description.ar;

  return (
    <>
      <p className="crumbs">
        <Link href="/products">{t("المتجر", "Boutique")}</Link> / <span>{name}</span>
      </p>

      <div className="detail">
        <div className="detail-media">
          {product.imageUrl ? (
            <Image
              src={product.imageUrl}
              alt={lang === "fr" ? product.name.fr : product.name.ar}
              width={720}
              height={520}
              priority
              sizes="(max-width: 900px) 100vw, 720px"
            />
          ) : (
            <Image src="/logo.jpg" alt="" width={720} height={520} priority sizes="(max-width: 900px) 100vw, 720px" />
          )}
        </div>

        <div className="detail-body">
          <h1>{name}</h1>
          <p className="muted">{other}</p>
          <p className="price-lg">
            <Price amountMinor={product.price.amountMinor} />
          </p>

          {description ? <p className="description">{description}</p> : null}

          <div className="qty">
            <span>{t("الكمية", "Quantité")}</span>
            <button type="button" onClick={() => setQty((value) => Math.max(1, value - 1))} aria-label={t("أنقص", "Moins")}>
              −
            </button>
            <output>{qty}</output>
            <button type="button" onClick={() => setQty((value) => Math.min(99, value + 1))} aria-label={t("زيد", "Plus")}>
              +
            </button>
          </div>

          <div className="buy-actions">
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => {
                add(
                  {
                    slug: product.slug,
                    nameAr: product.name.ar,
                    nameFr: product.name.fr,
                    priceMinor: product.price.amountMinor,
                    currency: product.price.currency,
                    imageUrl: product.imageUrl,
                  },
                  qty,
                );
                setAdded(true);
              }}
            >
              {t("زيد للسلة", "Ajouter au panier")}
            </button>
            {added ? (
              <Link className="btn btn-ghost btn-block" href="/cart">
                {t("شوف السلة وكمّل ←", "Voir le panier ←")}
              </Link>
            ) : null}
          </div>

          <ul className="facts">
            <li>{t("الدفع عند التسليم — بلا خلاص أونلاين.", "Paiement à la livraison — sans paiement en ligne.")}</li>
            <li>{t("إرجاع في 7 أيام حسب سياسة الإرجاع.", "Retour sous 7 jours selon la politique de retour.")}</li>
            <li>
              {t("التوصيل للباب ولا لنقطة معتمدة — ", "Livraison à domicile ou en point relais — ")}
              <Link href="/info/delivery">{t("التفاصيل", "détails")}</Link>
            </li>
          </ul>
        </div>
      </div>
    </>
  );
}
