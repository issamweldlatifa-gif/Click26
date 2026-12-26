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
// icônes, cœur rempli bleu quand il est actif, et le logo « 26 » qui
// ne devient jamais noir : il se comporte comme une icône d'accueil
// normale — bleu sur blanc au repos, inversé blanc sur bleu quand il
// est actif, le « 26 » lui-même ne change pas (décisions du fondateur
// du 26 déc. 2026). Aucun trait sous l'icône : le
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
          {/* Logo « 26 » de la barre : au repos bleu sur blanc (artwork
              d'origine), actif inversé blanc sur bleu — jamais noir,
              comme une icône d'accueil normale (voir styles.css). */}
          <img className="bar-logo-img" src="/favicon.png" width="28" height="28" alt="" />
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
