"use client";

import Link from "next/link";
import type { InfoPage } from "../../lib/info-pages";
import { useLang } from "../providers";

export function InfoView({ page }: { page: InfoPage }) {
  const { t, lang } = useLang();

  return (
    <>
      <p className="draft-banner">
        {t(
          "مسودة: هذه الصفحة تُراجع من مختص قبل ما تنتشر كوثيقة نهائية. ما تصلحش كمرجع قانوني.",
          "Brouillon : cette page doit être revue par un spécialiste avant publication définitive. Elle ne vaut pas référence juridique.",
        )}
      </p>

      <div className="page-head">
        <h1>{lang === "fr" ? page.title.fr : page.title.ar}</h1>
        <p className="muted">{lang === "fr" ? page.intro.fr : page.intro.ar}</p>
      </div>

      <div className="info-body">
        {page.blocks.map((block, index) => (
          <section key={index}>
            <h2>{lang === "fr" ? block.h.fr : block.h.ar}</h2>
            <ul>
              {(lang === "fr" ? block.bodyFr : block.bodyAr).map((line, lineIndex) => (
                <li key={lineIndex}>{line}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <p className="more">
        <Link className="btn btn-ghost" href="/products">
          {t("رجوع للمتجر", "Retour à la boutique")}
        </Link>
      </p>
    </>
  );
}
