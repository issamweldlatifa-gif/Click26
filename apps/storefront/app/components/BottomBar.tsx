"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart, useLang } from "../providers";
import { NavIcon } from "./Icon";
import type { NavGlyphName } from "../../lib/nav-icons";

// Barre inférieure — seule navigation de l'interface pendant la refonte.
// Contrat repris de l'application ZAYROVI : icônes monochromes d'une seule
// famille (outline, 28 px), aucun libellé visible, la destination active est
// marquée par une barre de 2 px sous l'icône.
type Item = { href: string; fr: string; ar: string; icon: NavGlyphName };

const ITEMS: Item[] = [
  { href: "/favorites", fr: "Favoris", ar: "المفضّلة", icon: "heart" },
  { href: "/products", fr: "Rayons", ar: "الأقسام", icon: "categories" },
  { href: "/cart", fr: "Panier", ar: "السلة", icon: "bag" },
  { href: "/orders", fr: "Compte", ar: "حسابي", icon: "person" },
];

export function BottomBar() {
  const pathname = usePathname();
  const { lang } = useLang();
  const { count, ready } = useCart();

  return (
    <nav className="bottom-bar" aria-label={lang === "fr" ? "Navigation" : "التنقّل"}>
      <Link className="bar-logo" href="/" aria-label="Click26 — accueil" aria-current={pathname === "/" ? "page" : undefined}>
        <span className="bar-icon bar-icon--logo">
          <img src="/logo.jpg" width="28" height="28" alt="" />
        </span>
        <span className="bar-mark" aria-hidden="true" />
      </Link>

      {ITEMS.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-label={lang === "fr" ? item.fr : item.ar}
            aria-current={active ? "page" : undefined}
            data-active={active ? "true" : undefined}
          >
            <span className="bar-icon">
              <NavIcon name={item.icon} />
              {item.href === "/cart" && ready && count > 0 ? <span className="bar-count">{count}</span> : null}
            </span>
            <span className="bar-mark" aria-hidden="true" />
          </Link>
        );
      })}
    </nav>
  );
}
