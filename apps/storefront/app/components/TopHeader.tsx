"use client";

import Link from "next/link";
import { useLang } from "../providers";

// En-tête supérieur — deux états (décision du fondateur, 26 déc. 2026) :
// invité → « Bienvenue, se connecter ? » sur le modèle de la capture
// Zalando de référence ; connecté → salutation par le prénom.
// Seul l'état invité est actif pour l'instant : il n'y a ni compte ni
// mot de passe dans la phase actuelle (Build-Order §7.3). La branche
// connectée (`userName`) est prête et s'activera quand l'écran de
// connexion sera construit. En attendant, le lien « se connecter ? »
// mène à la destination compte actuelle (/orders, l'onglet personne).
// À la fin de l'en-tête : l'icône « 26lens » fournie par le
// fondateur le 26 déc. 2026 (24 px). Elle ouvre la page de
// recherche (/search : barre Rechercher + icône lens), étape
// suivante sur instruction du fondateur. Quand la connexion
// sera prête, le modèle de l'en-tête connecté changera.
// Le soir du 26 déc. 2026, le fondateur a ordonné de copier l'écriture
// et la taille de l'en-tête Zalando (« Salut, bienvenue ! ») en gardant
// notre phrase : grande et grasse (remplace la spec 16px/400).
export function TopHeader({ userName = null }: { userName?: string | null }) {
  const { t } = useLang();

  return (
    <header className="top-header">
      {userName ? (
        <p className="top-header-greeting">
          <span className="top-header-word">{t("مرحبا،", "Bienvenue,")}</span>{" "}
          <bdi className="top-header-name">{userName}</bdi>
        </p>
      ) : (
        <p className="top-header-greeting">
          <span className="top-header-word">{t("مرحبا،", "Bienvenue,")}</span>{" "}
          <Link className="top-header-signin" href="/orders">
            {t("تسجيل الدخول؟", "se connecter ?")}
          </Link>
        </p>
      )}
      <Link className="top-header-lens" href="/search" aria-label={t("بحث", "Recherche")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- icône SVG, pas d'optimisation */}
        <img src="/icons/header-lens.svg" alt="" width={24} height={24} />
      </Link>
    </header>
  );
}
