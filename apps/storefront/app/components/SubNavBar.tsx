"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLang } from "../providers";

// Barre de sous-navigation horizontale (Quick Nav) — placée juste sous
// l'en-tête, à la manière de la sous-barre mobile d'Amazon (ordre du
// fondateur, 26 déc. 2026, avec la vidéo de référence dans Drive).
//
// Ce que la barre fait, point par point :
// · une liste horizontale d'accès rapides (points relais, recharge,
//   suivi de colis, ventes flash, meilleures ventes, puis les grandes
//   catégories) rendue depuis un simple tableau de configuration —
//   demain, ce tableau peut venir de l'API sans toucher au composant ;
// · défilement horizontal tactile, `scroll-behavior: smooth`, barre de
//   défilement du navigateur masquée, et le dernier élément reste
//   légèrement coupé sur le bord (fondu) pour montrer qu'on peut faire
//   glisser — c'est l'indice de la référence ;
// · un **trait fin** apparaît sous la barre pendant le défilement (il
//   suit la position) et **disparaît** dès que le doigt s'arrête —
//   ~650 ms après le dernier scroll ;
// · état actif : la destination courante passe en gras, encre pleine,
//   avec un soulignement de 2 px ; retour tactile `opacity: .75` ;
// · au montage et à chaque changement de route, l'élément actif est
//   ramené au centre en douceur (jamais de saut de page) ;
// · propriétés logiques partout (`inset-inline`, `padding-inline`,
//   `gap`) : le même composant marche en français (LTR) et en arabe
//   (RTL) sans duplication ;
// · clavier : flèches gauche/droite font défiler la bande.
//
// NOTE ROUTES (26 déc. 2026) : les pages « Recharger » et « Ventes
// flash » n'existent pas encore. Les liens pointent donc sur des
// destinations réelles (`/info/contact`, `/products?promo=flash`) —
// aucune 404 — et se remplaceront par les vraies pages une fois
// construites, sans changer le composant.
export type SubNavItem = {
  id: string;
  href: string;
  label: { fr: string; ar: string };
};

export const SUB_NAV_ITEMS: SubNavItem[] = [
  { id: "points-relais", href: "/info/delivery", label: { fr: "Points Relais", ar: "نقاط الاستلام" } },
  { id: "recharger", href: "/info/contact", label: { fr: "Recharger", ar: "شحن الرصيد" } },
  { id: "suivi-colis", href: "/orders", label: { fr: "Suivi Colis", ar: "تتبّع طردي" } },
  { id: "ventes-flash", href: "/products?promo=flash", label: { fr: "Ventes Flash", ar: "عروض الفلاش" } },
  { id: "meilleures-ventes", href: "/products?tri=top", label: { fr: "Meilleures Ventes", ar: "الأكثر مبيعاً" } },
  { id: "electronique", href: "/products?cat=electronique", label: { fr: "Électronique", ar: "إلكترونيات" } },
  { id: "maison-cuisine", href: "/products?cat=maison-cuisine", label: { fr: "Maison & Cuisine", ar: "دار ومطبخ" } },
  { id: "mode", href: "/products?cat=mode", label: { fr: "Mode", ar: "أزياء" } },
];

function subscribeToUrl(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

function readSearch() {
  return window.location.search;
}

export function SubNavBar({ items = SUB_NAV_ITEMS }: { items?: SubNavItem[] }) {
  const { lang } = useLang();
  const pathname = usePathname();
  const scroller = useRef<HTMLDivElement | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scrolling, setScrolling] = useState(false);
  const [progress, setProgress] = useState(0);
  // true au départ : aucun fondu tant que la mesure n'a pas dit qu'il
  // reste du contenu à droite (évite un flash sur grand écran).
  const [atEnd, setAtEnd] = useState(true);

  // La query n'est pas fournie par usePathname : on l'observe comme une
  // source externe (`useSyncExternalStore`). Côté serveur et à
  // l'hydratation la valeur est vide, puis React relit la vraie query —
  // donc pas de divergence d'hydratation et aucun setState dans un effet.
  const search = useSyncExternalStore(subscribeToUrl, readSearch, () => "");

  const sync = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    // En RTL, scrollLeft est négatif : on prend la valeur absolue.
    const position = Math.abs(el.scrollLeft);
    setProgress(max > 0 ? Math.min(1, position / max) : 0);
    setAtEnd(max <= 1 || position >= max - 1);
  }, []);

  // Première mesure + remesure quand la largeur change (rotation, clavier).
  // Les setState sont dans des callbacks (rAF / ResizeObserver), jamais
  // synchrones dans l'effet : pas de rendu en cascade au montage.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const frame = requestAnimationFrame(() => sync());
    const observer = new ResizeObserver(() => sync());
    observer.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [sync]);

  const onScroll = () => {
    sync();
    // Le trait apparaît pendant le défilement…
    setScrolling(true);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    // … et disparaît quand le geste s'arrête.
    idleTimer.current = setTimeout(() => setScrolling(false), 650);
  };

  useEffect(
    () => () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
    },
    [],
  );

  // Ramène l'élément actif au centre, en douceur (respecte reduced-motion).
  useEffect(() => {
    const container = scroller.current;
    const active = container?.querySelector<HTMLElement>('[data-active="true"]');
    if (!container || !active) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const box = container.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    // Delta calculé par rectangles : identique en LTR et en RTL.
    const delta = item.left - box.left - (box.width - item.width) / 2;
    if (Math.abs(delta) > 4) {
      container.scrollBy({ left: delta, behavior: reduce ? "auto" : "smooth" });
    }
  }, [pathname, search, items]);

  const isActive = (href: string) => {
    const [path, query] = href.split("?");
    if (pathname !== path) return false;
    if (query) return search.includes(query);
    return search === "";
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const el = scroller.current;
    if (!el || (event.key !== "ArrowRight" && event.key !== "ArrowLeft")) return;
    const rtl = getComputedStyle(el).direction === "rtl";
    const forward = event.key === "ArrowRight" ? !rtl : rtl;
    const step = Math.round(el.clientWidth * 0.6);
    el.scrollBy({ left: forward ? step : -step, behavior: "smooth" });
    event.preventDefault();
  };

  return (
    <nav
      className="subnav"
      aria-label={lang === "fr" ? "Accès rapides" : "وصول سريع"}
      data-end={atEnd ? "true" : "false"}
    >
      <div
        className="subnav-scroll"
        ref={scroller}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        tabIndex={0}
        role="list"
      >
        {items.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.id}
              href={item.href}
              role="listitem"
              className="subnav-link"
              data-active={active ? "true" : undefined}
              aria-current={active ? "page" : undefined}
            >
              {lang === "fr" ? item.label.fr : item.label.ar}
            </Link>
          );
        })}
      </div>
      <span
        className="subnav-line"
        aria-hidden="true"
        data-visible={scrolling ? "true" : "false"}
        style={{ width: `${Math.round(progress * 100)}%` }}
      />
    </nav>
  );
}
