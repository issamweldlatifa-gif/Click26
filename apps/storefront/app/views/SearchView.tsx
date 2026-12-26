"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "../components/Icon";
import { useLang } from "../providers";

// Écran de recherche — modèle de la capture du fondateur (26 déc. 2026) :
// retour, champ bordé, caméra de NOTRE famille d'icônes, bouton de
// recherche noir. La soumission mène aux résultats du catalogue
// (/products?q=…). La recherche par image elle-même n'est pas encore
// construite : le bouton caméra ouvre le sélecteur de photo et mène
// au catalogue en attendant la phase « recherche visuelle ».
export function SearchView() {
  const { t } = useLang();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="search-screen">
      <div className="search-bar-row">
        <button
          type="button"
          className="search-back"
          aria-label={t("رجوع", "Retour")}
          onClick={() => router.back()}
        >
          <Icon name="Back" size={24} />
        </button>

        <form
          className="search-field"
          onSubmit={(event) => {
            event.preventDefault();
            router.push(query.trim() ? `/products?q=${encodeURIComponent(query.trim())}` : "/products");
          }}
        >
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("قلّب على منتج…", "Rechercher un produit…")}
            aria-label={t("البحث في المتجر", "Rechercher dans la boutique")}
            autoFocus
          />
          <button
            type="button"
            className="search-cam"
            aria-label={t("بحث بالكاميرا", "Recherche par caméra")}
            onClick={() => fileRef.current?.click()}
          >
            <Icon name="Camera" size={22} />
          </button>
          <input
            ref={fileRef}
            className="search-file"
            type="file"
            accept="image/*"
            aria-hidden="true"
            tabIndex={-1}
            onChange={() => router.push("/products")}
          />
          <button type="submit" className="search-go" aria-label={t("ابحث", "Rechercher")}>
            <Icon name="Search" size={22} />
          </button>
        </form>
      </div>
    </div>
  );
}
