"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLang } from "../providers";

// Footer — نموذج Amazon المختار من المؤسس (26 ديسمبر 2026):
// شريط «العودة للأعلى» (يطلّع لبداية الصفحة) + منطقة داكنة بأعمدة
// (براند + تنقل + مساعدة وتوصيل + Click26) + أزرار لغة/دولة/عملة
// + شريط قانوني سفلي. زر اللغة يخدم فعلياً (يبدّل fr/ar بالكوكي)؛
// الدولة والعملة مؤشرات حتى تتعدد (تونس/TND فقط توّة). روابط
// السوشيال مؤقتة (#) حتى تتوفر الحسابات الرسمية. يختفي في
// الصفحات المركّزة (/26lens و/search) كيما الشريط السفلي.
type FooterLink = { href: string; label: string };

function FacebookIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M13.5 21v-6.8h2.3l.35-2.7H13.5V9.75c0-.78.22-1.32 1.34-1.32h1.43V6.02c-.25-.03-1.1-.11-2.09-.11-2.07 0-3.49 1.26-3.49 3.58v2.01H8.4v2.7h2.29V21h2.81Z" />
    </svg>
  );
}

function XIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.67l7.73-8.84L1.25 2.25h6.83l4.71 6.23Zm-1.16 17.52h1.83L7.08 4.13H5.12Z" />
    </svg>
  );
}

function YoutubeIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M22.1 7.2a2.8 2.8 0 0 0-2-2C18.4 4.8 12 4.8 12 4.8s-6.4 0-8.1.4a2.8 2.8 0 0 0-2 2A29 29 0 0 0 1.5 12a29 29 0 0 0 .4 4.8 2.8 2.8 0 0 0 2 2c1.7.4 8.1.4 8.1.4s6.4 0 8.1-.4a2.8 2.8 0 0 0 2-2A29 29 0 0 0 22.5 12a29 29 0 0 0-.4-4.8ZM9.8 15.5v-7l6 3.5Z" />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3Z" />
    </svg>
  );
}

export function Footer() {
  const pathname = usePathname();
  const { lang, t, setLang } = useLang();

  if (pathname === "/26lens" || pathname === "/search") return null;

  const toTop = () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };

  const nav: FooterLink[] = [
    { href: "/", label: t("الرئيسة", "Accueil") },
    { href: "/products", label: t("كل المنتجات", "Tous les produits") },
    { href: "/favorites", label: t("المفضلة", "Favoris") },
    { href: "/cart", label: t("السلة", "Panier") },
    { href: "/orders", label: t("طلباتي", "Mes commandes") },
  ];
  const help: FooterLink[] = [
    { href: "/info/delivery", label: t("التوصيل والدفع عند الاستلام", "Livraison & paiement à la livraison") },
    { href: "/info/returns", label: t("الإرجاع خلال 7 أيام", "Retours sous 7 jours") },
    { href: "/orders", label: t("تتبع طلبي", "Suivre ma commande") },
    { href: "/info/contact", label: t("اتصل بنا", "Nous contacter") },
  ];
  const about: FooterLink[] = [
    { href: "/info/about", label: t("من نحن", "À propos") },
    { href: "/info/terms", label: t("الشروط العامة", "Conditions générales") },
    { href: "/info/privacy", label: t("سياسة الخصوصية", "Confidentialité") },
  ];

  const socials = [
    { label: "Facebook", icon: <FacebookIcon /> },
    { label: "X", icon: <XIcon /> },
    { label: "YouTube", icon: <YoutubeIcon /> },
    { label: "Instagram", icon: <InstagramIcon /> },
  ];

  return (
    <footer className="site-footer">
      <button type="button" className="footer-top" onClick={toTop}>
        {t("العودة للأعلى", "Retour en haut")}
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 19V5" />
          <path d="M5 12l7-7 7 7" />
        </svg>
      </button>

      <div className="footer-main">
        <div className="footer-grid">
          <div className="footer-brand">
            <Link href="/" className="footer-logo" aria-label="Click26 — accueil">
              <Image src="/logo-26-active.png" width={44} height={44} alt="" />
            </Link>
            <p>
              {t(
                "متجر تونسي: توصيل كل المحافظات، والدفع عند الاستلام.",
                "Boutique tunisienne : livraison dans tous les gouvernorats, paiement à la livraison.",
              )}
            </p>
            <div className="footer-socials">
              {socials.map((social) => (
                <a key={social.label} href="#" aria-label={social.label} title={social.label}>
                  {social.icon}
                </a>
              ))}
            </div>
          </div>

          <nav className="footer-col" aria-label={t("التنقل", "Navigation")}>
            <h3>{t("التنقل", "Navigation")}</h3>
            <ul>
              {nav.map((link) => (
                <li key={link.href + link.label}>
                  <Link href={link.href}>{link.label}</Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav className="footer-col" aria-label={t("المساعدة والتوصيل", "Aide et livraison")}>
            <h3>{t("المساعدة والتوصيل", "Aide & livraison")}</h3>
            <ul>
              {help.map((link) => (
                <li key={link.href + link.label}>
                  <Link href={link.href}>{link.label}</Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav className="footer-col" aria-label="Click26">
            <h3>Click26</h3>
            <ul>
              {about.map((link) => (
                <li key={link.href}>
                  <Link href={link.href}>{link.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="footer-pills">
          <button
            type="button"
            className="footer-pill"
            onClick={() => setLang(lang === "fr" ? "ar" : "fr")}
            aria-label={t("تبديل اللغة", "Changer de langue")}
          >
            <GlobeIcon />
            {lang === "fr" ? "Français" : "العربية"}
          </button>
          <span className="footer-pill">{t("تونس", "Tunisie")}</span>
          <span className="footer-pill">TND</span>
        </div>
      </div>

      <div className="footer-legal">
        <p>© 2026 Click26 — {t("كل الحقوق محفوظة.", "Tous droits réservés.")}</p>
        <nav className="footer-legal-links" aria-label={t("روابط قانونية", "Liens légaux")}>
          <Link href="/info/terms">{t("الشروط العامة", "Conditions générales")}</Link>
          <Link href="/info/privacy">{t("سياسة الخصوصية", "Confidentialité")}</Link>
          <Link href="/info/delivery">{t("التوصيل والدفع", "Livraison & paiement")}</Link>
        </nav>
      </div>
    </footer>
  );
}
