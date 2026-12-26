"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "../components/Icon";
import { useLang } from "../providers";

// 26lens — صفحة التصوير (اعتماد المؤسس، 26 ديسمبر 2026): على نموذج
// Google Lens المحلول المعدّل — شريط فوقاني أسود نحيف (رجوع + عنوان
// «26lens» بلا أي pill)، كاميرا مالية الشاشة بين الشريطين، وشريط
// سفلي أسود نحيف فيه المعرض وزر البحث الدائري الكبير. بلا QR وبلا
// AI وبلا فلاش. البحث البصري نفسه (تحليل الصورة) مرحلة لاحقة:
// توّة الصورة المختارة/الملتقطة تتحول للكتالوج.
export function LensView() {
  const { t } = useLang();
  const router = useRouter();
  const [current, setCurrent] = useState<string | null>(null);
  const [streamOn, setStreamOn] = useState(false);
  const [camFailed, setCamFailed] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStreamOn(false);
  }, []);

  const startCamera = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setStreamOn(true);
      setCamFailed(false);
    } catch {
      setCamFailed(true);
    }
  }, []);

  useEffect(() => {
    void startCamera();
    return stopStream;
    // مرة واحدة عند الدخول
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  return (
    <div className="lens-page">
      <header className="lens-topbar">
        <button
          type="button"
          className="lens-icon-btn"
          aria-label={t("رجوع", "Retour")}
          onClick={() => {
            stopStream();
            router.back();
          }}
        >
          <Icon name="Back" size={24} />
        </button>
        <span className="lens-title">26lens</span>
        <span className="lens-top-spacer" aria-hidden="true" />
      </header>

      <div className="lens-camera">
        <video ref={videoRef} className="lens-video" autoPlay playsInline muted />
        {current ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="lens-current" src={current} alt={t("صورة مختارة", "Photo sélectionnée")} />
        ) : null}
        <span className="lens-corner lens-corner--tl" aria-hidden="true" />
        <span className="lens-corner lens-corner--tr" aria-hidden="true" />
        <span className="lens-corner lens-corner--bl" aria-hidden="true" />
        <span className="lens-corner lens-corner--br" aria-hidden="true" />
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
          <Icon name="Search" size={30} />
        </button>
        <span className="lens-bottom-spacer" aria-hidden="true" />
      </footer>
    </div>
  );
}
