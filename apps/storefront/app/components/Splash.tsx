"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";

// Splash — écran de lancement, même méthode que la vidéo de référence :
// le logo paraît sur fond blanc (wordmark en entrée lettre par lettre),
// puis un disque bleu (--logo-blue, celui de l'icône officielle) grandit
// depuis le centre du logo jusqu'à remplir l'écran — le bleu de l'icône
// se fond dans le disque — puis le panneau glisse vers le haut et disparaît
// entièrement (aucune teinte ne reste sur la page).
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

const SHOW_MS = 850; // logo + wordmark + barre de progression
const FILL_MS = 700; // le disque bleu grandit puis couvre l'écran
const OUT_MS = 480; // le panneau glisse vers le haut

const GATE_SCRIPT = `try{var k='c26.splashSeenAt';var t=parseInt(window.localStorage.getItem(k)||'',10);var now=Date.now();var fresh=!isNaN(t)&&now-t>=0&&now-t<86400000;document.documentElement.dataset.splash=fresh?'skip':'show';}catch(e){document.documentElement.dataset.splash='show';}`;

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
    const gate = document.documentElement.dataset.splash;
    if (gate === "skip") {
      setDone(true);
      return;
    }
    if (gate === undefined) {
      // Le script de gate n'a pas tourné (bloqué) : même règle, en secours.
      let fresh = false;
      try {
        const seen = parseInt(window.localStorage.getItem(SEEN_KEY) || "", 10);
        fresh = !isNaN(seen) && Date.now() - seen >= 0 && Date.now() - seen < MAX_AGE_MS;
      } catch {
        fresh = false;
      }
      if (fresh) {
        setDone(true);
        return;
      }
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDone(true);
      return;
    }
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
  }, [finish]);

  if (done) return null;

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
        </div>
      </div>
    </>
  );
}
