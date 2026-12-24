"use client";

import Link from "next/link";
import { INFO_PAGES } from "../../lib/info-pages";
import { useLang } from "../providers";

export function SiteFooter() {
  const { lang, t } = useLang();

  return (
    <footer className="site-footer">
      <div className="footer-cols">
        <section>
          <h3>Click26</h3>
          <p>{t("متجر تونسي: التجار يعرضو، إحنا نوصّلو، والنقاط تحفظ.", "Boutique tunisienne : les commerçants vendent, nous livrons, les points relais gardent.")}</p>
          <p className="badge-line">
            <span className="badge">{t("الدفع عند التسليم", "Paiement à la livraison")}</span>
            <span className="badge">{t("إرجاع 7 أيام", "Retour 7 jours")}</span>
          </p>
        </section>

        <section>
          <h3>{t("معلومات", "Informations")}</h3>
          <ul>
            {INFO_PAGES.map((page) => (
              <li key={page.slug}>
                <Link href={`/info/${page.slug}`}>{lang === "fr" ? page.title.fr : page.title.ar}</Link>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3>{t("الحساب", "Compte")}</h3>
          <ul>
            <li>
              <Link href="/cart">{t("السلة", "Panier")}</Link>
            </li>
            <li>
              <Link href="/orders">{t("طلبيتي", "Mes commandes")}</Link>
            </li>
            <li>
              <Link href="/checkout">{t("إتمام الطلب", "Commander")}</Link>
            </li>
          </ul>
        </section>
      </div>

      <p className="draft-note">
        {t(
          "الصفحات القانونية مسودات: تُراجع من مختص قبل ما تنتشر كوثيقة نهائية.",
          "Les pages légales sont des brouillons : à revoir par un spécialiste avant publication définitive.",
        )}
      </p>
    </footer>
  );
}
