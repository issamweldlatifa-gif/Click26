"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { CatalogProduct } from "../../lib/catalog";
import { useLang } from "../providers";
import { EmptyState, ProductCard } from "../components/ui";

type Sort = "default" | "price-asc" | "price-desc";

export function CatalogView({
  products,
  query,
  nextCursor,
  failed,
}: {
  products: CatalogProduct[];
  query: string;
  nextCursor: string | null;
  failed: boolean;
}) {
  const { t } = useLang();
  const router = useRouter();
  const [term, setTerm] = useState(query);
  const [sort, setSort] = useState<Sort>("default");

  const sorted = useMemo(() => {
    if (sort === "default") return products;
    const copy = [...products];
    copy.sort((a, b) =>
      sort === "price-asc" ? a.price.amountMinor - b.price.amountMinor : b.price.amountMinor - a.price.amountMinor,
    );
    return copy;
  }, [products, sort]);

  const href = (cursor: string) => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    params.set("cursor", cursor);
    return `/products?${params.toString()}`;
  };

  return (
    <>
      <div className="page-head">
        <h1>{t("المتجر", "Boutique")}</h1>
        <p className="muted">
          {failed
            ? t("ما نجمناش نقراو الكتالوج تو.", "Catalogue indisponible pour le moment.")
            : t(`${products.length} منتج معروض، الأسعار نهائية.`, `${products.length} produits affichés, prix finals.`)}
        </p>
      </div>

      <form
        className="toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          router.push(term.trim() ? `/products?q=${encodeURIComponent(term.trim())}` : "/products");
        }}
      >
        <input
          type="search"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder={t("قلّب على منتج…", "Rechercher…")}
          aria-label={t("البحث", "Recherche")}
        />
        <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} aria-label={t("الترتيب", "Tri")}>
          <option value="default">{t("الترتيب: الافتراضي", "Tri : par défaut")}</option>
          <option value="price-asc">{t("السعر: من الأرخص", "Prix croissant")}</option>
          <option value="price-desc">{t("السعر: من الأغلى", "Prix décroissant")}</option>
        </select>
        <button className="btn btn-primary" type="submit">
          {t("قلّب", "Chercher")}
        </button>
        {query ? (
          <Link className="btn btn-ghost" href="/products">
            {t("حيّد البحث", "Effacer")}
          </Link>
        ) : null}
      </form>

      {sorted.length > 0 ? (
        <>
          <div className="grid">
            {sorted.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
          {nextCursor ? (
            <p className="more">
              <Link className="btn" href={href(nextCursor)}>
                {t("زيد منتجات", "Voir plus")}
              </Link>
            </p>
          ) : null}
        </>
      ) : (
        <EmptyState
          title={failed ? t("الكتالوج موش متاح", "Catalogue indisponible") : t("ما لقيناش نتائج", "Aucun résultat")}
          body={
            failed
              ? t("الـAPI ما جاوبش. جرّب بعد شوية.", "L'API ne répond pas. Réessayez dans un instant.")
              : t("بدّل الكلمة ولا حيّد البحث.", "Changez le terme ou effacez la recherche.")
          }
          cta={{ href: "/products", label: t("الكتالوج كامل", "Tout le catalogue") }}
        />
      )}
    </>
  );
}
