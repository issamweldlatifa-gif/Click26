"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useCart, useFavorites, useLang } from "../providers";
import { NavIcon } from "./Icon";
import type { NavGlyphName } from "../../lib/nav-icons";

// Barre inférieure — seule navigation de l'interface pendant la refonte.
// Contrat repris de l'application ZAYROVI : icônes d'une seule famille
// (outline, 28 px), aucun libellé visible. Décision du fondateur
// (26 déc. 2026) : ordre logo · catégories · cœur · panier · compte ;
// la destination active passe en bleu (≤ 5 %) — contour seul pour les
// icônes, cœur rempli bleu quand il est actif, et la case accueil :
// au repos une icône maison normale (outline, comme ses voisines) ;
// quand elle est active, le logo « 26 » inversé blanc sur bleu — le
// logo ne devient jamais noir (décisions du fondateur du 26 déc.
// 2026). Aucun trait sous l'icône : le
// seul changement de couleur signale où se trouve le client. Le
// compteur du panier est noir à chiffre blanc, jamais bleu.
// Quatre idées du fondateur (26 déc. 2026), toutes actives :
// petite pulsation de l'icône à chaque changement d'onglet ;
// compteur du cœur (même style noir) suivant les favoris locaux ;
// continuité splash → barre (le disque du splash se fond dans le
// bleu du logo actif, qui pulse quand le splash s'efface) ;
// presser l'accueil alors qu'on y est déjà fait défiler en haut.
type Item = { href: string; fr: string; ar: string; icon: NavGlyphName };

const ITEMS: Item[] = [
  { href: "/products", fr: "Rayons", ar: "الأقسام", icon: "categories" },
  { href: "/favorites", fr: "Favoris", ar: "المفضّلة", icon: "heart" },
  { href: "/cart", fr: "Panier", ar: "السلة", icon: "bag" },
  { href: "/orders", fr: "Compte", ar: "حسابي", icon: "person" },
];

export function BottomBar() {
  const pathname = usePathname();
  const { lang } = useLang();
  const { count, ready } = useCart();
  const { count: favCount, ready: favReady } = useFavorites();
  // Continuité splash → barre : quand le splash annonce sa sortie
  // (« c26:splash-done »), on rejoue la pulsation du logo actif.
  const [popKey, setPopKey] = useState(0);

  useEffect(() => {
    const onSplashDone = () => setPopKey((key) => key + 1);
    window.addEventListener("c26:splash-done", onSplashDone);
    return () => window.removeEventListener("c26:splash-done", onSplashDone);
  }, []);

  // صفحتا البحث والـ 26lens صفحات مركّزة: شريط التنقل يتحيّى فيهم
  // (الرجوع موجود بجنب بار البحث نفسه، قرار المؤسس).
  if (pathname === "/26lens" || pathname === "/search") return null;

  return (
    <nav className="bottom-bar" aria-label={lang === "fr" ? "Navigation" : "التنقّل"}>
      <Link
        className="bar-logo"
        href="/"
        aria-label="Click26 — accueil"
        aria-current={pathname === "/" ? "page" : undefined}
        data-active={pathname === "/" ? "true" : undefined}
        onClick={(event) => {
          // Déjà sur l'accueil : le deuxième appui remonte en haut.
          if (pathname !== "/") return;
          event.preventDefault();
          const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
        }}
      >
        <span className="bar-icon bar-icon--logo" key={`home-${popKey}`}>
          {/* Case accueil : au repos l'icône maison normale de la famille
              (outline) ; active, le logo « 26 » inversé blanc sur bleu
              la remplace — le logo ne devient jamais noir. */}
          <NavIcon name="home" />
          <Image className="bar-logo-img bar-logo-img--active" src="/logo-26-active.png" width={28} height={28} alt="" />
        </span>
      </Link>

      {ITEMS.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-label={lang === "fr" ? item.fr : item.ar}
            aria-current={active ? "page" : undefined}
            data-active={active ? "true" : undefined}
          >
            <span className={item.icon === "heart" ? "bar-icon bar-icon--heart" : "bar-icon"}>
              <NavIcon name={item.icon} />
              {item.href === "/cart" && ready && count > 0 ? <span className="bar-count">{count}</span> : null}
              {item.href === "/favorites" && favReady && favCount > 0 ? <span className="bar-count">{favCount}</span> : null}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
