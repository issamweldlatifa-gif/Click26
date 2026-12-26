"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "./Icon";
import { useLang } from "../providers";

// واجهة أول-استعمال لميزة 26lens (قرار المؤسس، 26 ديسمبر 2026):
// أول مرة الحريف يدخل، تتحل الواجهة الرئيسية مغبّشة ورا لوحة 26lens
// فيها الكاميرا ولا المعرض. بعد أي اختيار/إغلاق ما عادش تتعاود.
const SEEN_KEY = "c26.lensSeen";

export function LensIntro() {
  const { t } = useLang();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(SEEN_KEY)) setOpen(true);
    } catch {
      // localStorage غير متاح: ما نعرضوش الواجهة.
    }
  }, []);

  const close = () => {
    try {
      localStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch {
      // نتجاهل.
    }
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const go = (target: "camera" | "gallery") => {
    close();
    router.push(`/26lens?open=${target}`);
  };

  return (
    <div className="lens-intro" role="dialog" aria-modal="true" aria-label={t("مرحبا بيك في 26lens", "Bienvenue sur 26lens")}>
      <div className="lens-intro-panel">
        <button type="button" className="lens-intro-close" aria-label={t("إغلاق", "Fermer")} onClick={close}>
          <Icon name="Close" size={20} />
        </button>
        <img className="lens-intro-logo" src="/icons/header-lens.svg" alt="" width={44} height={44} />
        <p className="lens-intro-title">26lens</p>
        <span className="lens-intro-frame" aria-hidden="true">
          <Icon name="Camera" size={34} />
        </span>
        <p className="lens-intro-text">
          {t("صوّر منتج ولا اختار صورة من المعرض باش تلقى كيفو في المتجر.", "Prenez une photo ou choisissez une image de la galerie pour trouver l’article correspondant.")}
        </p>
        <button type="button" className="lens-intro-btn lens-intro-btn--primary" onClick={() => go("camera")}>
          <Icon name="Camera" size={20} />
          {t("افتح الكاميرا", "Ouvrir la caméra")}
        </button>
        <button type="button" className="lens-intro-btn" onClick={() => go("gallery")}>
          <Icon name="Image" size={20} />
          {t("اختار من المعرض", "Choisir dans la galerie")}
        </button>
      </div>
    </div>
  );
}
