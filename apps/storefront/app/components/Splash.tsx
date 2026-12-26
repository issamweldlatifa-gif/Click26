"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Splash — écran de lancement, même méthode que la vidéo de référence :
// le logo s'affiche sur fond blanc, puis la page se remplit de bleu
// (var --logo-blue, celui de l'icône officielle), puis l'interface paraît.
// Monté une seule fois dans le layout racine : les navigations internes
// (client-side) ne le rejouent pas — seulement un chargement complet.
// Tap/clic ou Échap pour passer ; prefers-reduced-motion le supprime.

type Phase = "show" | "fill" | "out";

const SHOW_MS = 1050; // logo + wordmark + barre de progression
const FILL_MS = 700; // la page se remplit de bleu, de bas en haut
const OUT_MS = 350; // fondu sortant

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
      <div className="splash-water" />
      <div className="splash-stage">
        {/* eslint-disable-next-line @next/next/no-img-element -- logo local, pas d'optimisation requise */}
        <img className="splash-logo" src="/logo.jpg" alt="" width={112} height={112} />
        <p className="splash-word">click26</p>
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
