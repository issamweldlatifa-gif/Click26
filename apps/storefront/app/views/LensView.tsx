"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "../components/Icon";
import {
  enterFullscreenSilently,
  exitFullscreenSilently,
} from "../components/fullscreen";
import { useLang } from "../providers";

// 26lens — صفحة التصوير (اعتماد المؤسس، 26 ديسمبر 2026): على نموذج
// Google Lens المحلول المعدّل وفيديو النموذج — هيكل ثابت: قسم أسود
// فوقاني (رجوع + عنوان «26 lens» بلا أي pill)، الكاميرا في الوسط
// بين القسمين، وقسم أسود سفلي فيه المعرض وزر البحث الدائري الكبير.
// الهيكل داخل التدفق (مش فوق الكاميرا) باش ما يتنقلش وما يرمش:
// الأسود حاضر من أول فريم والفيديو يظهر بتلاشٍ كيف يبدا يلعب.
// بلا QR وبلا AI وبلا فلاش. البحث البصري نفسه (تحليل الصورة) مرحلة
// لاحقة: توّة الصورة المختارة/الملتقطة تتحول للكتالوج.
export function LensView() {
  const { t } = useLang();
  const router = useRouter();
  const [current, setCurrent] = useState<string | null>(null);
  const [streamOn, setStreamOn] = useState(false);
  const [camReady, setCamReady] = useState(false);
  const [camFailed, setCamFailed] = useState(false);
  const [exiting, setExiting] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  // تجميد الارتفاع أثناء الانزلاق: 100dvh يتبدّل حيّ مع شريط
  // المتصفح والكيبورد وخروج ملء الشاشة فيعمل تذبذباً. نثبّت
  // الارتفاع بـ --lens-h ونوقّف التحديث وقت الدخول والخروج.
  const animatingRef = useRef(true);

  const syncLensHeight = useCallback(() => {
    const el = pageRef.current;
    if (!el) return;
    const h = Math.round(window.visualViewport?.height ?? window.innerHeight);
    el.style.setProperty("--lens-h", `${h}px`);
  }, []);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStreamOn(false);
    setCamReady(false);
  }, []);

  const startCamera = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        // بلا انتظار: وعد play() يقدر يعلّق على Firefox Android
        // قبل ما يبدا اللعب، فكان يخلّي الشاشة سوداء. الإظهار
        // يعتمد على أحداث canplay/playing + فحص احتياطي تحت.
        void video.play().catch(() => undefined);
        if (video.readyState >= 2) setCamReady(true);
      }
      setStreamOn(true);
      setCamFailed(false);
      // فحص احتياطي: كان الفريمات وصلت، الستار يتحلّ حتى لو
      // المتصفح ما أطلقش playing
      window.setTimeout(() => {
        const v = videoRef.current;
        if (streamRef.current && v && v.readyState >= 2) setCamReady(true);
      }, 1500);
    } catch {
      setCamFailed(true);
    }
  }, []);

  // أي تكة على الصفحة تعاود تشغيل الفيديو كان واقف (سياسة
  // التشغيل التلقائي في بعض المتصفحات ترفض أول play)
  const nudgePlay = () => {
    const video = videoRef.current;
    if (video && streamRef.current && video.paused) {
      void video.play().catch(() => undefined);
    }
    if (video && video.readyState >= 2) setCamReady(true);
  };

  useEffect(() => {
    // بدء الكاميرا نظام خارجي يُزامن مرة واحدة عند الدخول؛
    // الحالات تتحدث عند وصول الستريم/أحداث الفيديو لا تزامنياً.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void startCamera();
    return stopStream;
  }, [startCamera, stopStream]);

  // ملء الشاشة كيف النموذج (يغطي شريط المتصفح): الطلب الأساسي
  // يصير من تكة أيقونة الـ lens في صفحة البحث، وهنا محاولة
  // احتياطية عند الفتح وتكة على الكاميرا (خارج الأزرار باش ما
  // يتعاركش مع الرجوع/المعرض/الزر)، والخروج عند المغادرة.
  // زيد: نطفي أي تركيز سابق (كيبورد البحث يبقى تحت الطبقة)
  // ونثبّت الارتفاع، مع مزامنة بعد انتهاء حركة الدخول.
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    enterFullscreenSilently();
    syncLensHeight();
    const settle = window.setTimeout(() => {
      animatingRef.current = false;
      syncLensHeight();
    }, 260);
    let scheduled = false;
    const onResize = () => {
      if (animatingRef.current || scheduled) return;
      scheduled = true;
      window.requestAnimationFrame(() => {
        scheduled = false;
        syncLensHeight();
      });
    };
    window.visualViewport?.addEventListener("resize", onResize);
    window.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(settle);
      window.visualViewport?.removeEventListener("resize", onResize);
      window.removeEventListener("resize", onResize);
      exitFullscreenSilently();
    };
  }, [syncLensHeight]);

  const captureFrame = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    setCurrent(canvas.toDataURL("image/jpeg", 0.85));
  };

  const onFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) setCurrent(URL.createObjectURL(file));
  };

  const onShutter = () => {
    if (current) {
      stopStream();
      router.push("/products");
      return;
    }
    if (streamOn) captureFrame();
    else if (camFailed) captureRef.current?.click();
    else void startCamera();
  };

  const navigateBack = useCallback(() => {
    stopStream();
    // الدخول المباشر بلا تاريخ: الرجوع يمشي لصفحة البحث بدل ما يخرج من الموقع
    if (window.history.length > 1) router.back();
    else router.push("/search");
  }, [router, stopStream]);

  // كيف النموذج في الفيديو: زر الرجوع يخلّي الصفحة ترجع منزلقة لليمين
  // وتختفي (is-exiting) وبعد ما تكمل الحركة يصير التنقل — بلا
  // اختفاء مفاجئ وبلا رمش. مع تقليل الحركة: تنقل فوري.
  const goBack = () => {
    if (exiting) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      navigateBack();
      return;
    }
    // قبل الانزلاق: نجمّد الارتفاع، نخرج من ملء الشاشة (الـ viewport
    // يعاود يتصغّر تحتو والصفحة مجمّدة فما يبان حتى تذبذب)،
    // ونوقف الفيديو باش الانزلاق يتحرك على آخر فريم ثابت.
    animatingRef.current = true;
    syncLensHeight();
    exitFullscreenSilently();
    videoRef.current?.pause();
    setExiting(true);
    // لازم يطابق مدة lens-out في الـ CSS (180ms): خروج خفيف كيف النموذج
    window.setTimeout(navigateBack, 180);
  };

  return (
    <div
      ref={pageRef}
      className={exiting ? "lens-page is-exiting" : "lens-page"}
      onPointerDown={(event) => {
        nudgePlay();
        // تكة على الكاميرا (مش على زر): دخول ملء الشاشة الاحتياطي
        if (!(event.target as HTMLElement).closest("button")) {
          enterFullscreenSilently();
        }
      }}
    >
      <header className="lens-topbar">
        <button
          type="button"
          className="lens-icon-btn"
          aria-label={t("رجوع", "Retour")}
          onClick={goBack}
        >
          <Icon name="Back" size={24} />
        </button>
        <span className="lens-title">26 lens</span>
        <span className="lens-top-spacer" aria-hidden="true" />
      </header>

      <div className="lens-camera">
        <video
          ref={videoRef}
          className={camReady ? "lens-video is-ready" : "lens-video"}
          autoPlay
          playsInline
          muted
          onPlaying={() => setCamReady(true)}
          onCanPlay={() => setCamReady(true)}
        />
        {current ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="lens-current" src={current} alt={t("صورة مختارة", "Photo sélectionnée")} />
        ) : null}
        {camFailed && !current ? (
          <button type="button" className="lens-open-cam" onClick={() => captureRef.current?.click()}>
            <Icon name="Camera" size={18} />
            {t("افتح الكاميرا", "Ouvrir la caméra")}
          </button>
        ) : null}
        <input
          ref={captureRef}
          className="lens-file"
          type="file"
          accept="image/*"
          capture="environment"
          aria-hidden="true"
          tabIndex={-1}
          onChange={onFile}
        />
        <input
          ref={galleryRef}
          className="lens-file"
          type="file"
          accept="image/*"
          aria-hidden="true"
          tabIndex={-1}
          onChange={onFile}
        />
      </div>

      <footer className="lens-bottombar">
        <button
          type="button"
          className="lens-icon-btn"
          aria-label={t("معرض الصور", "Galerie photos")}
          onClick={() => galleryRef.current?.click()}
        >
          <Icon name="Image" size={24} />
        </button>
        <button
          type="button"
          className="lens-shutter"
          aria-label={
            current
              ? t("ابحث بالصورة", "Rechercher avec la photo")
              : streamOn
                ? t("التقط وابحث", "Prendre et rechercher")
                : t("افتح الكاميرا والبحث", "Ouvrir la caméra et rechercher")
          }
          onClick={onShutter}
        >
          <Icon name="Search" size={34} />
        </button>
        <span className="lens-bottom-spacer" aria-hidden="true" />
      </footer>
    </div>
  );
}
