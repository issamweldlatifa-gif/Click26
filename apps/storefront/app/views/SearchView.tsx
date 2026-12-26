"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLang } from "../providers";
import { enterFullscreenSilently } from "../components/fullscreen";

// صفحة البحث — على نموذج البار النحيف في صورة المؤسس (26 ديسمبر 2026):
// أيقونة بحث في بداية البار (بلاصة شعار 26)، حقل Rechercher في الوسط،
// وأيقونة lens الرسمية الجديدة في النهاية. الكلمة المكتوبة تتحول
// لبحث في الكتالوج. أيقونة lens في النهاية تفتح صفحة التصوير /26lens.
export function SearchView() {
  const { t } = useLang();
  const router = useRouter();
  const [term, setTerm] = useState("");

  return (
    <div className="searchbar-page">
      <form
        className="searchbar"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const q = term.trim();
          router.push(q ? `/products?q=${encodeURIComponent(q)}` : "/products");
        }}
      >
        <span className="searchbar-search" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/search-bold.svg" alt="" width={22} height={22} />
        </span>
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
