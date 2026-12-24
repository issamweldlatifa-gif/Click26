"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CatalogProduct } from "../../lib/catalog";
import { useLang } from "../providers";
import { EmptyState, ProductCard } from "../components/ui";

export function HomeView({ products }: { products: CatalogProduct[] }) {
  const { t, lang } = useLang();
  const router = useRouter();
  const [query, setQuery] = useState("");

  return (
    <>
      <section className="hero">
        <p className="eyebrow">{t("متجر تونسي · توصيل لكل الولايات", "Boutique tunisienne · livraison partout en Tunisie")}</p>
        <h1>{t("اطلب اليوم، تخلّص كي توصلك.", "Commandez aujourd'hui, payez à la livraison.")}</h1>
        <p className="hero-text">
          {t(
            "أسعار نهائية بالدينار. تنجّم تختار التوصيل للباب ولا الاستلام من نقطة معتمدة، والإرجاع 7 أيام.",
            "Prix finals en dinars. Livraison à domicile ou retrait en point relais, retour sous 7 jours.",
          )}
        </p>

        <form
          className="search"
          onSubmit={(event) => {
            event.preventDefault();
            router.push(query.trim() ? `/products?q=${encodeURIComponent(query.trim())}` : "/products");
          }}
        >
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("قلّب على منتج…", "Rechercher un produit…")}
            aria-label={t("البحث في المتجر", "Rechercher dans la boutique")}
          />
          <button className="btn btn-primary" type="submit">
            {t("قلّب", "Chercher")}
          </button>
        </form>

        <p className="badge-line">
          <span className="badge">{t("الدفع عند التسليم", "Paiement à la livraison")}</span>
          <span className="badge">{t("إرجاع 7 أيام", "Retour 7 jours")}</span>
          <span className="badge">{t("أسعار نهائية بالمليم", "Prix finals")}</span>
        </p>
      </section>

      <section className="block">
        <div className="block-head">
          <h2>{t("منتجات مختارة", "Sélection")}</h2>
          <Link className="link-more" href="/products">
            {t("الكتالوج كامل ←", "Tout le catalogue ←")}
          </Link>
        </div>

        {products.length > 0 ? (
          <div className="grid">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <EmptyState
            title={t("الكتالوج موش متاح تو", "Catalogue indisponible")}
            body={t(
              "ما نجمناش نقراو المنتجات من الـAPI. جرّب بعد شوية.",
              "Impossible de lire les produits depuis l'API. Réessayez dans un instant.",
            )}
            cta={{ href: "/products", label: t("عاود المحاولة", "Réessayer") }}
          />
        )}
      </section>

      <section className="block">
        <h2>{t("كيفاش تخدم", "Comment ça marche")}</h2>
        <ol className="steps">
          <li>
            <b>{t("1 · اختار", "1 · Choisissez")}</b>
            <span>{t("منتج وسعر نهائي واضح قبل التأكيد.", "Un produit et un prix final clair avant de confirmer.")}</span>
          </li>
          <li>
            <b>{t("2 · أكّد", "2 · Confirmez")}</b>
            <span>{t("اسم، تليفون، عنوان — بلا خلاص أونلاين.", "Nom, téléphone, adresse — sans paiement en ligne.")}</span>
          </li>
          <li>
            <b>{t("3 · استلم وخلّص", "3 · Recevez et payez")}</b>
            <span>{t("تخلّص للمندوب ولا في النقطة، وتاخذ وصل.", "Payez au livreur ou au point, et prenez un reçu.")}</span>
          </li>
        </ol>
        <p className="muted">
          {lang === "fr"
            ? "Les commandes sont enregistrées sur cet appareil pour l'instant : l'envoi au serveur arrive à la prochaine étape."
            : "الطلبات تتسجّل في هذا الجهاز للوقت الحاضر: الإرسال للخادم يجي في المرحلة الجاية."}
        </p>
      </section>
    </>
  );
}
