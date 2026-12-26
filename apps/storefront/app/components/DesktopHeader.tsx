"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart, useFavorites, useLang } from "../providers";
import { NavIcon } from "./Icon";
import type { NavGlyphName } from "../../lib/nav-icons";

// هيدر الحاسوب (≥1024px) — خطة الـ responsive P2 (موافقة المؤسس،
// 26 ديسمبر 2026): على الحاسوب شريط التنقّل السفلي متاع الهاتف
// يتحيّى (CSS) ويظهر هذا الهيدر العلوي الدائم: لوجو + روابط
// (رئيسة/أقسام/مفضلة/حساب) + بحث ولنس وسلة. تحت 1024 الـ CSS
// يخفيه بالكل (الهاتف والتابلت يبقاو بالشريط السفلي)، وفي صفحة
// /26lens ما يظهرش — الكاميرا ملء الشاشة (نفس قاعدة الشريط).
// العدّادات أسود برقم أبيض كيما الشريط بالضبط.
type Item = { href: string; label: string; icon: NavGlyphName; badge: number };

export function DesktopHeader() {
  const pathname = usePathname();
  const { t } = useLang();
  const { count, ready } = useCart();
  const { count: favCount, ready: favReady } = useFavorites();

  if (pathname === "/26lens") return null;

  const items: Item[] = [
    { href: "/", label: t("الرئيسة", "Accueil"), icon: "home", badge: 0 },
    { href: "/products", label: t("الأقسام", "Rayons"), icon: "categories", badge: 0 },
    { href: "/favorites", label: t("المفضّلة", "Favoris"), icon: "heart", badge: favReady ? favCount : 0 },
    { href: "/orders", label: t("حسابي", "Compte"), icon: "person", badge: 0 },
  ];

  return (
    <header className="desktop-header">
      <div className="desktop-header-inner">
        <Link className="desktop-logo" href="/" aria-label="Click26 — accueil">
          <Image src="/logo-26-active.png" width={36} height={36} alt="" priority />
        </Link>
        <nav className="desktop-nav" aria-label={t("التنقّل", "Navigation")}>
          {items.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="desktop-link"
                data-active={active ? "true" : undefined}
                aria-current={active ? "page" : undefined}
              >
                <span className="desk-icon">
                  <NavIcon name={item.icon} size={20} />
                  {item.badge > 0 ? <span className="desk-count">{item.badge}</span> : null}
                </span>
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="desktop-actions">
          <Link className="desktop-icon-btn" href="/search" aria-label={t("بحث", "Recherche")}>
            <NavIcon name="search" size={22} />
          </Link>
          <Link
            className="desktop-icon-btn"
            href="/search"
            aria-label={t("26lens — بحث بالصورة", "26lens — recherche par image")}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- icône SVG, pas d'optimisation */}
            <img src="/icons/header-lens.svg" alt="" width={24} height={24} />
          </Link>
          <Link className="desktop-icon-btn" href="/cart" aria-label={t("السلة", "Panier")}>
            <span className="desk-icon">
              <NavIcon name="bag" size={22} />
              {ready && count > 0 ? <span className="desk-count">{count}</span> : null}
            </span>
          </Link>
        </div>
      </div>
    </header>
  );
}
