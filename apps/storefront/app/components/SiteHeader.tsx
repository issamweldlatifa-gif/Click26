"use client";

import Link from "next/link";
import { useCart, useLang } from "../providers";

const LINKS = [
  { href: "/products", ar: "المتجر", fr: "Boutique" },
  { href: "/orders", ar: "طلبيتي", fr: "Mes commandes" },
  { href: "/info/delivery", ar: "التوصيل", fr: "Livraison" },
  { href: "/info/returns", ar: "الإرجاع", fr: "Retours" },
];

export function SiteHeader() {
  const { lang, setLang, t } = useLang();
  const { count, ready } = useCart();

  return (
    <header className="site-header">
      <Link className="brand" href="/">
        <img src="/logo.jpg" width="40" height="40" alt="" />
        <span>Click26</span>
      </Link>

      <nav className="site-nav" aria-label={t("التنقّل", "Navigation")}>
        {LINKS.map((link) => (
          <Link key={link.href} href={link.href}>
            {lang === "fr" ? link.fr : link.ar}
          </Link>
        ))}
      </nav>

      <div className="header-actions">
        <button type="button" className="lang-toggle" onClick={() => setLang(lang === "ar" ? "fr" : "ar")}>
          {lang === "ar" ? "FR" : "ع"}
        </button>
        <Link className="cart-link" href="/cart">
          {t("السلة", "Panier")}
          <span className="cart-count" aria-label={t("عدد القطع", "Articles")}>
            {ready ? count : 0}
          </span>
        </Link>
      </div>
    </header>
  );
}
