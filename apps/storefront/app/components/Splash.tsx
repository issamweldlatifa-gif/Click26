"use client";

import Image from "next/image";
import Script from "next/script";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

// Splash — même méthode que le modèle de la vidéo (Temu) :
// le logo seul paraît au centre sur fond blanc, puis un disque bleu
// (--logo-blue, celui du logo) grandit lentement depuis le centre du
// logo jusqu'à remplir l'écran — le bleu du logo se fond dans le disque —
// puis le panneau se fond en fondu et disparaît entièrement du DOM
// (décision du fondateur, 26 déc. 2026 : pas de chargement trop rapide,
// et suppression de la dernière scène où le bleu montait). Ni wordmark,
// ni barre, ni version. Aucune teinte ne reste sur la page.
//
// Quand il paraît (décision du fondateur, 2026-12-26) : seulement pour une
// première visite sur cet appareil/navigateur (device inconnu) ou après
// 24 h d'absence. Le script beforeInteractive ci-dessous lit l'horodatage
// « c26.splashSeenAt » AVANT le premier rendu : visite fraîche (< 24 h) →
// html[data-splash="skip"] masque le splash en CSS dès le départ (aucun
// flash). Sinon le composant marque la visite et joue l'animation une fois.
// Tap/clic ou Échap pour passer ; prefers-reduced-motion le supprime.

type Phase = "show" | "fill" | "out";

const SEEN_KEY = "c26.splashSeenAt";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

const SHOW_MS = 1100; // le logo paraît au centre et s'y tient
const FILL_MS = 1400; // le disque bleu grandit lentement puis couvre l'écran
const OUT_MS = 500; // fondu sortant (aucun glissement)

const GATE_SCRIPT = `try{var k='c26.splashSeenAt';var t=parseInt(window.localStorage.getItem(k)||'',10);var now=Date.now();var fresh=!isNaN(t)&&now-t>=0&&now-t<86400000;document.documentElement.dataset.splash=fresh?'skip':'show';}catch(e){document.documentElement.dataset.splash='show';}`;

// Gate lu comme un magasin externe : le script beforeInteractive a posé
// data-splash avant l'hydratation ; le snapshot serveur garde le rendu
// « show » côté SSR, puis le client bascule sur la vraie valeur.
const subscribeNever = () => () => undefined;

function getGateSnapshot(): string {
  const gate = document.documentElement.dataset.splash;
  if (gate) return gate;
  // Secours si le script n'a pas tourné : même règle, lue en direct.
  try {
    const seen = parseInt(window.localStorage.getItem(SEEN_KEY) || "", 10);
    const fresh = !isNaN(seen) && Date.now() - seen >= 0 && Date.now() - seen < MAX_AGE_MS;
    return fresh ? "skip" : "show";
  } catch {
    return "show";
  }
}

function getGateServerSnapshot(): string {
  return "show";
}

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getReducedMotionSnapshot(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

export function Splash() {
  const [phase, setPhase] = useState<Phase>("show");
  const [done, setDone] = useState(false);
  const timers = useRef<number[]>([]);

  const finish = useCallback(() => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current.length = 0;
    // Continuité splash → barre : la barre rejoue sa pulsation quand
    // le panneau commence à se fondre (même bleu que le disque ici).
    window.dispatchEvent(new CustomEvent("c26:splash-done"));
    setPhase("out");
    timers.current.push(window.setTimeout(() => setDone(true), OUT_MS));
  }, []);

  const gate = useSyncExternalStore(subscribeNever, getGateSnapshot, getGateServerSnapshot);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );

  useEffect(() => {
    if (gate === "skip" || reducedMotion) return;
    // Visite reconnue comme « nouvelle » : on la marque dès maintenant,
    // pour que les prochaines entrées (< 24 h) sautent le splash.
    try {
      window.localStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch {
      /* stockage bloqué : le splash se rejouera à la prochaine visite sur cet appareil */
    }
    timers.current.push(window.setTimeout(() => setPhase("fill"), SHOW_MS));
    timers.current.push(window.setTimeout(finish, SHOW_MS + FILL_MS));
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish();
    };
    window.addEventListener("keydown", onKey);
    const owned = timers.current;
    return () => {
      owned.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener("keydown", onKey);
    };
  }, [finish, gate, reducedMotion]);

  if (done || gate === "skip" || reducedMotion) return null;

  return (
    <>
      <Script id="c26-splash-gate" strategy="beforeInteractive">
        {GATE_SCRIPT}
      </Script>
      <div
        className="splash"
        data-phase={phase}
        dir="ltr"
        aria-hidden="true"
        onPointerDown={phase === "out" ? undefined : finish}
      >
        <span className="splash-iconwrap">
          <span className="splash-water" />
          <Image className="splash-logo" src="/splash-logo.png" alt="" width={112} height={112} priority />
        </span>
      </div>
    </>
  );
}
