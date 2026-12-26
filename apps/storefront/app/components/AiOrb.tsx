"use client";

import { useEffect, useState } from "react";
import { useLang } from "../providers";
import { NavIcon } from "./Icon";

// زر المساعد — عائلة sparkles-outline (نفس عائلة الشريط).
// السلوك: كي يهبط الحريف للأسفل يولي شفاف، وأول ما يحبس يرجع للونه.
export function AiOrb() {
  const { lang } = useLang();
  const [faded, setFaded] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      setFaded(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setFaded(false), 650);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (timer) clearTimeout(timer);
    };
  }, []);

  const label = lang === "fr" ? "Assistant Click26" : "مساعد كليك 26";

  return (
    <button
      type="button"
      className="ai-orb"
      data-faded={faded ? "true" : "false"}
      aria-label={label}
      title={label}
      onMouseEnter={() => setFaded(false)}
      onFocus={() => setFaded(false)}
    >
      <NavIcon name="spark" size={22} />
    </button>
  );
}
