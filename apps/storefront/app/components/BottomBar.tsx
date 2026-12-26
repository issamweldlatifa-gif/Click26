"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart, useLang } from "../providers";
import { Icon } from "./Icon";
import type { GlyphName } from "../../lib/icons";

// Barre inférieure — la seule navigation de l'interface pendant la refonte.
// Cinq emplacements : logo · favoris · rayons · panier · compte.
type Item = { href: string; fr: string; ar: string; icon: GlyphName };

const ITEMS: Item[] = [
  { href: "/favorites", fr: "Favoris", ar: "المفضّلة", icon: "Heart" },
  { href: "/products", fr: "Rayons", ar: "الأقسام", icon: "Search" },
  { href: "/cart", fr: "Panier", ar: "السلة", icon: "Bag" },
  { href: "/orders", fr: "Compte", ar: "حسابي", icon: "Person" },
];

export function BottomBar() {
  const pathname = usePathname();
  const { lang } = useLang();
  const { count, ready } = useCart();

  return (
    <nav className="bottom-bar" aria-label={lang === "fr" ? "Navigation" : "التنقّل"}>
      <Link className="bar-logo" href="/" aria-label="Click26" aria-current={pathname === "/" ? "page" : undefined}>
        <img src="/logo.jpg" width="26" height="26" alt="" />
      </Link>

      {ITEMS.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} data-active={active ? "true" : undefined}>
            <span className="bar-icon">
              <Icon name={item.icon} />
              {item.href === "/cart" && ready && count > 0 ? <span className="bar-count">{count}</span> : null}
            </span>
            <span className="bar-label">{lang === "fr" ? item.fr : item.ar}</span>
          </Link>
        );
      })}
    </nav>
  );
}
