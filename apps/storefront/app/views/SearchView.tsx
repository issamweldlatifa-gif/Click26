"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLang } from "../providers";

// صفحة البحث — على نموذج بار المتصفح في صورة المؤسس (26 ديسمبر 2026):
// شعار «26» على الجنب يرجّع للواجهة الرئيسية، بار Rechercher في الوسط،
// وأيقونة lens على الجنب الآخر. الكلمة المكتوبة تتحول لبحث في الكتالوج.
// الأيقونة visual توّة؛ وظيفتها تجي في مرحلة لاحقة بأمر المؤسس.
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
        <Link className="searchbar-home" href="/" aria-label={t("الرجوع للرئيسية", "Retour à l’accueil")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.jpg" alt="" width={28} height={28} />
        </Link>
        <input
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder={t("ابحث…", "Rechercher…")}
          aria-label={t("البحث في المتجر", "Rechercher dans la boutique")}
          autoFocus
        />
        <span className="searchbar-lens" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/header-lens.svg" alt="" width={26} height={26} />
        </span>
      </form>
    </div>
  );
}
