"use client";

import Image from "next/image";
import Link from "next/link";
import { useCart, useLang } from "../providers";
import { EmptyState, Price } from "../components/ui";

export function CartView() {
  const { t, lang } = useLang();
  const { lines, ready, subtotalMinor, setQty, remove } = useCart();

  if (!ready) return <p className="muted">{t("جاري التحميل…", "Chargement…")}</p>;

  if (lines.length === 0) {
    return (
      <EmptyState
        title={t("السلة فارغة", "Panier vide")}
        body={t("اختار منتج من المتجر باش تكمّل الطلب.", "Choisissez un produit dans la boutique pour commander.")}
        cta={{ href: "/products", label: t("روح للمتجر", "Aller à la boutique") }}
      />
    );
  }

  return (
    <>
      <div className="page-head">
        <h1>{t("السلة", "Panier")}</h1>
        <p className="muted">{t("راجع القطع قبل ما تكمّل.", "Vérifiez les articles avant de continuer.")}</p>
      </div>

      <div className="cart">
        <ul className="cart-lines">
          {lines.map((line) => (
            <li key={line.slug}>
              <Image
                src={line.imageUrl ?? "/logo.jpg"}
                alt={lang === "fr" ? line.nameFr : line.nameAr}
                width={72}
                height={72}
                className="cart-thumb"
              />
              <div className="cart-info">
                <Link href={`/products/${line.slug}`}>{lang === "fr" ? line.nameFr : line.nameAr}</Link>
                <Price amountMinor={line.priceMinor} className="muted" />
              </div>
              <div className="qty compact">
                <button type="button" onClick={() => setQty(line.slug, line.qty - 1)} aria-label={t("أنقص", "Moins")}>
                  −
                </button>
                <output>{line.qty}</output>
                <button type="button" onClick={() => setQty(line.slug, line.qty + 1)} aria-label={t("زيد", "Plus")}>
                  +
                </button>
              </div>
              <Price amountMinor={line.priceMinor * line.qty} className="line-total" />
              <button type="button" className="btn btn-ghost small" onClick={() => remove(line.slug)}>
                {t("حيّد", "Retirer")}
              </button>
            </li>
          ))}
        </ul>

        <aside className="summary">
          <h2>{t("الملخّص", "Résumé")}</h2>
          <dl>
            <div>
              <dt>{t("المجموع الفرعي", "Sous-total")}</dt>
              <dd>
                <Price amountMinor={subtotalMinor} />
              </dd>
            </div>
            <div>
              <dt>{t("التوصيل", "Livraison")}</dt>
              <dd className="muted">{t("يتحدّد مع التأكيد", "Fixé à la confirmation")}</dd>
            </div>
          </dl>
          <Link className="btn btn-primary btn-block" href="/checkout">
            {t("كمّل الطلب", "Commander")}
          </Link>
          <p className="muted small">
            {t(
              "الدفع عند التسليم فقط. ما فمّاش خلاص أونلاين في هذه المرحلة.",
              "Paiement à la livraison uniquement. Pas de paiement en ligne à ce stade.",
            )}
          </p>
        </aside>
      </div>
    </>
  );
}
