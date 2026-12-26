"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart, useLang } from "../providers";

// الشريط السفلي — التنقّل الوحيد في الواجهة أثناء إعادة البناء.
// خمس خانات فقط، بلا هيدر ولا تذييل: الشعار · المفضّلة · الأقسام · السلة · حسابي.
const ITEMS = [
  { href: "/favorites", ar: "المفضّلة", fr: "Favoris" },
  { href: "/products", ar: "الأقسام", fr: "Rayons" },
  { href: "/cart", ar: "السلة", fr: "Panier" },
  { href: "/orders", ar: "حسابي", fr: "Compte" },
];

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function HeartIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M12 20.5 4.7 13.2a4.6 4.6 0 0 1 0-6.5 4.6 4.6 0 0 1 6.5 0l.8.8.8-.8a4.6 4.6 0 0 1 6.5 0 4.6 4.6 0 0 1 0 6.5Z" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 4 4" />
    </svg>
  );
}

function CartIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M4 5h2l2.2 9.5a1.6 1.6 0 0 0 1.6 1.3h7.6a1.6 1.6 0 0 0 1.6-1.3L20.5 8H6.4" />
      <circle cx="10" cy="19" r="1.3" />
      <circle cx="17.5" cy="19" r="1.3" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <circle cx="12" cy="8.5" r="3.7" />
      <path d="M4.8 20c.9-3.4 3.7-5.2 7.2-5.2s6.3 1.8 7.2 5.2" />
    </svg>
  );
}

const ICONS = [HeartIcon, SearchIcon, CartIcon, UserIcon];

export function BottomBar() {
  const pathname = usePathname();
  const { lang } = useLang();
  const { count, ready } = useCart();

  return (
    <nav className="bottom-bar" aria-label={lang === "fr" ? "Navigation" : "التنقّل"}>
      <Link className="bar-logo" href="/" aria-label="Click26" aria-current={pathname === "/" ? "page" : undefined}>
        <img src="/logo.jpg" width="26" height="26" alt="" />
      </Link>

      {ITEMS.map((item, index) => {
        const Icon = ICONS[index];
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            data-active={active ? "true" : undefined}
          >
            <span className="bar-icon">
              <Icon />
              {item.href === "/cart" && ready && count > 0 ? <span className="bar-count">{count}</span> : null}
            </span>
            <span className="bar-label">{lang === "fr" ? item.fr : item.ar}</span>
          </Link>
        );
      })}
    </nav>
  );
}
