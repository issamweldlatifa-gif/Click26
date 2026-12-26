"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Lang } from "../lib/money";

type LangValue = { lang: Lang; setLang: (lang: Lang) => void; t: (ar: string, fr: string) => string };

const LangContext = createContext<LangValue | null>(null);

export function useLang() {
  const value = useContext(LangContext);
  if (!value) throw new Error("useLang must be used inside <StoreProvider>");
  return value;
}

export type CartLine = {
  slug: string;
  nameAr: string;
  nameFr: string;
  priceMinor: number;
  currency: string;
  imageUrl: string | null;
  qty: number;
};

type CartValue = {
  ready: boolean;
  lines: CartLine[];
  count: number;
  subtotalMinor: number;
  add: (line: Omit<CartLine, "qty">, qty?: number) => void;
  setQty: (slug: string, qty: number) => void;
  remove: (slug: string) => void;
  clear: () => void;
};

const CartContext = createContext<CartValue | null>(null);

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart must be used inside <StoreProvider>");
  return value;
}

type FavValue = {
  ready: boolean;
  favorites: string[];
  count: number;
  isFavorite: (slug: string) => boolean;
  toggleFavorite: (slug: string) => void;
};

const FavContext = createContext<FavValue | null>(null);

export function useFavorites() {
  const value = useContext(FavContext);
  if (!value) throw new Error("useFavorites must be used inside <StoreProvider>");
  return value;
}

const LANG_KEY = "c26.lang";
const CART_KEY = "c26.cart";
const FAV_KEY = "c26.favorites";

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("fr");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [favReady, setFavReady] = useState(false);

  // Restore after mount so the server-rendered markup and the first client render
  // agree (localStorage is not available during SSR).
  useEffect(() => {
    try {
      const storedLang = window.localStorage.getItem(LANG_KEY);
      if (storedLang === "ar" || storedLang === "fr") setLangState(storedLang);
      const storedCart = window.localStorage.getItem(CART_KEY);
      if (storedCart) {
        const parsed = JSON.parse(storedCart) as unknown;
        // Validate like favorites: corrupted storage must not crash renders
        // with undefined prices/quantities.
        if (Array.isArray(parsed)) {
          setLines(
            parsed.filter((line): line is CartLine => {
              if (!line || typeof line !== "object") return false;
              const c = line as Record<string, unknown>;
              return (
                typeof c.slug === "string" &&
                typeof c.nameAr === "string" &&
                typeof c.nameFr === "string" &&
                typeof c.currency === "string" &&
                typeof c.priceMinor === "number" &&
                Number.isFinite(c.priceMinor) &&
                (typeof c.imageUrl === "string" || c.imageUrl === null) &&
                typeof c.qty === "number" &&
                Number.isFinite(c.qty)
              );
            }),
          );
        }
      }
      const storedFav = window.localStorage.getItem(FAV_KEY);
      if (storedFav) {
        const parsed = JSON.parse(storedFav) as unknown;
        if (Array.isArray(parsed)) {
          setFavorites(parsed.filter((slug): slug is string => typeof slug === "string"));
        }
      }
    } catch {
      /* a blocked storage leaves the defaults in place */
    }
    setReady(true);
    setFavReady(true);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";
    document.body.dataset.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(LANG_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const persist = useCallback((next: CartLine[]) => {
    setLines(next);
    try {
      window.localStorage.setItem(CART_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const cart = useMemo<CartValue>(() => {
    const count = lines.reduce((sum, line) => sum + line.qty, 0);
    const subtotalMinor = lines.reduce((sum, line) => sum + line.priceMinor * line.qty, 0);
    return {
      ready,
      lines,
      count,
      subtotalMinor,
      add: (line, qty = 1) =>
        persist(
          lines.some((existing) => existing.slug === line.slug)
            ? lines.map((existing) =>
                existing.slug === line.slug ? { ...existing, qty: Math.min(99, existing.qty + qty) } : existing,
              )
            : [...lines, { ...line, qty }],
        ),
      setQty: (slug, qty) =>
        persist(
          qty <= 0
            ? lines.filter((line) => line.slug !== slug)
            : lines.map((line) => (line.slug === slug ? { ...line, qty: Math.min(99, qty) } : line)),
        ),
      remove: (slug) => persist(lines.filter((line) => line.slug !== slug)),
      clear: () => persist([]),
    };
  }, [lines, persist, ready]);

  const toggleFavorite = useCallback(
    (slug: string) => {
      const next = favorites.includes(slug) ? favorites.filter((item) => item !== slug) : [...favorites, slug];
      setFavorites(next);
      try {
        window.localStorage.setItem(FAV_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    },
    [favorites],
  );

  const favValue = useMemo<FavValue>(
    () => ({
      ready: favReady,
      favorites,
      count: favorites.length,
      isFavorite: (slug: string) => favorites.includes(slug),
      toggleFavorite,
    }),
    [favReady, favorites, toggleFavorite],
  );

  const langValue = useMemo<LangValue>(
    () => ({ lang, setLang, t: (ar, fr) => (lang === "fr" ? fr : ar) }),
    [lang, setLang],
  );

  return (
    <LangContext.Provider value={langValue}>
      <CartContext.Provider value={cart}>
        <FavContext.Provider value={favValue}>{children}</FavContext.Provider>
      </CartContext.Provider>
    </LangContext.Provider>
  );
}
