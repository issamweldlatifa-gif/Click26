"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLang } from "../providers";
import { enterFullscreenSilently } from "../components/fullscreen";

// صفحة البحث (/search): زر رجوع بجنب بار نحيف (قرار المؤسس، 26 ديسمبر 2026):
// أيقونة البحث تفسخت من بداية البار، وزر الرجوع ولّى هو اللي بجنبو —
// خاطر شريط التنقل السفلي يتحيّى من الصفحة هذي كيما الـ /26lens.
// الكلمة المكتوبة تتحول لبحث في الكتالوج، وأيقونة lens في نهاية البار
// تفتح صفحة التصوير /26lens. التركيز في الحقل ما يعمل حتى خط أزرق حولو.
export function SearchView() {
  const { t } = useLang();
  const router = useRouter();
  const [term, setTerm] = useState("");

  const goBack = () => {
    // رجوع فعلي كان جينا من داخل الموقع، وإلا الرئيسة (دخول مباشر للرابط)
    const fromInside = document.referrer.startsWith(window.location.origin);
    if (fromInside && window.history.length > 1) router.back();
    else router.push("/");
  };

  return (
    <div className="searchbar-page">
      <button
        type="button"
        className="searchbar-back"
        onClick={goBack}
        aria-label={t("رجوع", "Retour")}
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M20 12H4" />
          <path d="M10 6l-6 6 6 6" />
        </svg>
      </button>
      <form
        className="searchbar"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const q = term.trim();
          router.push(q ? `/products?q=${encodeURIComponent(q)}` : "/products");
        }}
      >
        <input
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder={t("ابحث…", "Rechercher…")}
          aria-label={t("البحث في المتجر", "Rechercher dans la boutique")}
          autoFocus
        />
        <Link className="searchbar-lens" href="/26lens" onClick={() => {
          // نطفي تركيز الحقل: الكيبورد يتسكر قبل انزلاق الـ lens
          (document.activeElement as HTMLElement | null)?.blur?.();
          enterFullscreenSilently();
        }} aria-label={t("26lens — بحث بالصورة", "26lens — recherche par image")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/header-lens.svg" alt="" width={24} height={24} />
        </Link>
      </form>
    </div>
  );
}
