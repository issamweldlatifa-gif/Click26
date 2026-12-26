"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Splash — écran de lancement, même méthode que la vidéo de référence :
// le logo paraît sur fond blanc (wordmark en entrée lettre par lettre),
// puis un disque bleu (--logo-blue, celui de l'icône officielle) grandit
// depuis le centre du logo jusqu'à remplir l'écran — le bleu de l'icône
// se fond dans le disque — puis l'interface paraît.
// Monté une seule fois dans le layout racine : les navigations internes
// (client-side) ne le rejouent pas — seulement un chargement complet.
// Tap/clic ou Échap pour passer ; prefers-reduced-motion le supprime.

type Phase = "show" | "fill" | "out";

const SHOW_MS = 900; // logo + wordmark + barre de progression
const FILL_MS = 750; // le disque bleu grandit puis couvre l'écran
const OUT_MS = 320; // fondu sortant

export function Splash() {
  const [phase, setPhase] = useState<Phase>("show");
  const [done, setDone] = useState(false);
  const timers = useRef<number[]>([]);

  const finish = useCallback(() => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current.length = 0;
    setPhase("out");
    timers.current.push(window.setTimeout(() => setDone(true), OUT_MS));
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDone(true);
      return;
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
  }, [finish]);

  if (done) return null;

  return (
    <div
      className="splash"
      data-phase={phase}
      dir="ltr"
      aria-hidden="true"
      onPointerDown={phase === "show" ? finish : undefined}
    >
      <div className="splash-stage">
        <span className="splash-iconwrap">
          <span className="splash-water" />
          {/* eslint-disable-next-line @next/next/no-img-element -- logo local, pas d'optimisation requise */}
          <img className="splash-logo" src="/splash-logo.png" alt="" width={112} height={112} />
        </span>
        <p className="splash-word">
          {"click26".split("").map((letter, index) => (
            <span key={index} className="splash-letter" style={{ animationDelay: `${index * 35}ms` }}>
              {letter}
            </span>
          ))}
        </p>
        <p className="splash-tag">Your world in one click</p>
      </div>
      <div className="splash-foot">
        <span className="splash-track">
          <span className="splash-bar" />
        </span>
        <span className="splash-version">Version 1.0</span>
      </div>
    </div>
  );
}
