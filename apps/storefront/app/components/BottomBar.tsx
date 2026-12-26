"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart, useLang } from "../providers";
import { NavIcon } from "./Icon";
import type { NavGlyphName } from "../../lib/nav-icons";

// Barre inférieure — seule navigation de l'interface pendant la refonte.
// Contrat repris de l'application ZAYROVI : icônes d'une seule famille
// (outline, 28 px), aucun libellé visible. Décision du fondateur
// (26 déc. 2026) : ordre logo · catégories · cœur · panier · compte ;
// la destination active passe en bleu (≤ 5 %) — contour seul pour les
// icônes, cœur rempli bleu quand il est actif, et le logo, en version
// noire sans bleu au repos (glyphe noir sur blanc), se remplit de son
// bleu quand on revient à l'accueil. Aucun trait sous l'icône : le
// seul changement de couleur signale où se trouve le client. Le
// compteur du panier est noir à chiffre blanc, jamais bleu.
type Item = { href: string; fr: string; ar: string; icon: NavGlyphName };

const ITEMS: Item[] = [
  { href: "/products", fr: "Rayons", ar: "الأقسام", icon: "categories" },
  { href: "/favorites", fr: "Favoris", ar: "المفضّلة", icon: "heart" },
  { href: "/cart", fr: "Panier", ar: "السلة", icon: "bag" },
  { href: "/orders", fr: "Compte", ar: "حسابي", icon: "person" },
];

export function BottomBar() {
  const pathname = usePathname();
  const { lang } = useLang();
  const { count, ready } = useCart();

  return (
    <nav className="bottom-bar" aria-label={lang === "fr" ? "Navigation" : "التنقّل"}>
      <Link
        className="bar-logo"
        href="/"
        aria-label="Click26 — accueil"
        aria-current={pathname === "/" ? "page" : undefined}
        data-active={pathname === "/" ? "true" : undefined}
      >
        <span className="bar-icon bar-icon--logo">
          {/* Logo de la barre, tracé du logo officiel : au repos, version
              noire sans aucun bleu (glyphe noir sur blanc) ; actif, le
              fond se remplit du bleu du logo et le tracé passe en blanc
              (voir styles.css). */}
          <svg className="bar-logo-svg" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
            <rect className="logo-squircle" x="1.3" y="1.3" width="21.4" height="21.4" rx="5.4" />
            <path
              className="logo-frame"
              d="M9.8 19.2H16.9a2.7 2.7 0 0 0 2.7-2.7V7.5a2.7 2.7 0 0 0-2.7-2.7H7.5a2.7 2.7 0 0 0-2.7 2.7v7.4"
            />
            <path className="logo-arrow-head" d="M6.4 10.8 17.6 6.7 14.3 17.1 10.5 12.7Z" />
            <line className="logo-arrow-tail" x1="10.7" y1="13.1" x2="4.4" y2="19.7" />
          </svg>
        </span>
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
            <span className={item.icon === "heart" ? "bar-icon bar-icon--heart" : "bar-icon"}>
              <NavIcon name={item.icon} />
              {item.href === "/cart" && ready && count > 0 ? <span className="bar-count">{count}</span> : null}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
