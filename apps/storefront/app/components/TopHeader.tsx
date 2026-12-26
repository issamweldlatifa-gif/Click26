"use client";

import Link from "next/link";
import { useLang } from "../providers";

// En-tête supérieur — deux états (décision du fondateur, 26 déc. 2026) :
// invité → « Bienvenue, connectez-vous ? » sur le modèle de la capture
// Zalando de référence ; connecté → salutation par le prénom.
// Seul l'état invité est actif pour l'instant : il n'y a ni compte ni
// mot de passe dans la phase actuelle (Build-Order §7.3). La branche
// connectée (`userName`) est prête et s'activera quand l'écran de
// connexion sera construit. En attendant, le lien « connectez-vous ? »
// mène à la destination compte actuelle (/orders, l'onglet personne).
export function TopHeader({ userName = null }: { userName?: string | null }) {
  const { t } = useLang();

  return (
    <header className="top-header">
      {userName ? (
        <p className="top-header-greeting">
          {t("مرحبا،", "Bienvenue,")} <bdi className="top-header-name">{userName}</bdi>
        </p>
      ) : (
        <p className="top-header-greeting">
          {t("مرحبا،", "Bienvenue,")}{" "}
          <Link className="top-header-signin" href="/orders">
            {t("تسجيل الدخول؟", "connectez-vous?")}
          </Link>
        </p>
      )}
    </header>
  );
}
