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
// icônes, cœur rempli bleu quand il est actif, et la case accueil :
// au repos une icône maison normale (outline, comme ses voisines) ;
// quand elle est active, le logo « 26 » inversé blanc sur bleu — le
// logo ne devient jamais noir (décisions du fondateur du 26 déc.
// 2026). Aucun trait sous l'icône : le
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
          {/* Case accueil : au repos l'icône maison normale de la famille
              (outline) ; active, le logo « 26 » inversé blanc sur bleu
              la remplace — le logo ne devient jamais noir. */}
          <NavIcon name="home" />
          <img className="bar-logo-img bar-logo-img--active" src="/logo-26-active.png" width="28" height="28" alt="" />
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
