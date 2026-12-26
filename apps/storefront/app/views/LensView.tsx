"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "../components/Icon";
import { useLang } from "../providers";

// 26lens — صفحة البحث البصري (اعتماد المؤسس، 26 ديسمبر 2026).
// النمط: كاميرا تملأ الشاشة + زر بحث كبير + شريط Album واطي من تحت
// (كيما مودال Alibaba المعدّل: بلا QR وبلا AI) + وضع «Mot clé»
// للبحث بالكلمات. الالتقاط/الاختيار من المعرض يرجّع للكتالوج توّة؛
// نتائج البحث البصري الحقيقية مرحلة لاحقة.
type Mode = "recherche" | "motcle";
type Filter = "toutes" | "appareil";
type Photo = { src: string; source: "camera" | "gallery" };

const SEEN_KEY = "c26.lensSeen";

export function LensView() {
  const { t } = useLang();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("recherche");
  const [keyword, setKeyword] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("toutes");
  const [albumOpen, setAlbumOpen] = useState(false);
  const [flashOn, setFlashOn] = useState(false);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [streamOn, setStreamOn] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStreamOn(false);
  }, []);

  const startCamera = useCallback(
    async (face: "environment" | "user") => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: face },
          audio: false,
        });
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setStreamOn(true);
      } catch {
        // رفض الإذن أو ما فماش كاميرا: نرجعو لمنتقي الصور بالالتقاط.
        captureRef.current?.click();
      }
    },
    [],
  );

  // أول دخول للصفحة: علم «شاف الواجهة» + فتح الوضع المطلوب من واجهة أول-استعمال.
  useEffect(() => {
    try {
      localStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch {
      // localStorage غير متاح: نتجاهل.
    }
    const open = new URLSearchParams(window.location.search).get("open");
    if (open === "motcle") {
      setMode("motcle");
    } else if (open === "gallery") {
      galleryRef.current?.click();
    } else if (open === "camera") {
      void startCamera("environment");
    }
    // مرة واحدة عند الدخول
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => stopStream, [stopStream]);

  const addPhoto = (src: string, source: Photo["source"]) => {
    setPhotos((prev) => [{ src, source }, ...prev]);
    setCurrent(src);
  };

  const captureFrame = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    addPhoto(canvas.toDataURL("image/jpeg", 0.85), "camera");
  };

  const onBigButton = () => {
    if (current) {
      // البحث البصري نفسه مرحلة لاحقة: النتيجة توّة هي الكتالوج.
      router.push("/products");
      return;
    }
    if (streamOn) captureFrame();
    else void startCamera(facing);
  };

  const onFile = (source: Photo["source"]) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    addPhoto(URL.createObjectURL(file), source);
  };

  const switchCamera = () => {
    const next = facing === "environment" ? "user" : "environment";
    setFacing(next);
    if (streamOn) void startCamera(next);
  };

  const toggleFlash = async () => {
    const next = !flashOn;
    setFlashOn(next);
    try {
      const track = streamRef.current?.getVideoTracks()[0];
      await track?.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      } as MediaTrackConstraints);
    } catch {
      // الـ torch ما يتخدمش في كل المتصفحات: الزر يبقى حالة بصرية.
    }
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    if (next === "motcle") stopStream();
  };

  const visiblePhotos = photos.filter((p) => filter === "toutes" || p.source === "camera");

  return (
    <div className="lens-page">
      <header className="lens-topbar">
        <button
          type="button"
          className="lens-icon-btn"
          aria-label={t("إغلاق", "Fermer")}
          onClick={() => {
            stopStream();
            router.back();
          }}
        >
          <Icon name="Close" size={24} />
        </button>
        <span className="lens-brand">
          <img src="/icons/header-lens.svg" alt="" width={24} height={24} />
          <span>26lens</span>
        </span>
        <span className="lens-top-actions">
          <button
            type="button"
            className="lens-icon-btn"
            aria-label={t("الفلاش", "Flash")}
            aria-pressed={flashOn}
            disabled={mode !== "recherche"}
            onClick={() => void toggleFlash()}
          >
            <Icon name="Zap" size={22} />
          </button>
          <button
            type="button"
            className="lens-icon-btn"
            aria-label={t("تبديل الكاميرا", "Changer de caméra")}
            disabled={mode !== "recherche"}
            onClick={switchCamera}
          >
            <Icon name="Refresh" size={22} />
          </button>
        </span>
      </header>

      {mode === "recherche" ? (
        <div className="lens-viewfinder">
          <video ref={videoRef} className="lens-video" autoPlay playsInline muted />
          {current ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="lens-current" src={current} alt={t("صورة مختارة", "Photo sélectionnée")} />
          ) : (
            <>
              <span className="lens-corner lens-corner--tl" aria-hidden="true" />
              <span className="lens-corner lens-corner--tr" aria-hidden="true" />
              <span className="lens-corner lens-corner--bl" aria-hidden="true" />
              <span className="lens-corner lens-corner--br" aria-hidden="true" />
              {!streamOn ? (
                <span className="lens-hint">
                  <Icon name="Camera" size={18} />
                  {t("صوّر منتج باش تقلّب عليه", "Prenez une photo pour chercher")}
                </span>
              ) : null}
            </>
          )}
          <input
            ref={captureRef}
            className="lens-file"
            type="file"
            accept="image/*"
            capture="environment"
            aria-hidden="true"
            tabIndex={-1}
            onChange={onFile("camera")}
          />
          <input
            ref={galleryRef}
            className="lens-file"
            type="file"
            accept="image/*"
            aria-hidden="true"
            tabIndex={-1}
            onChange={onFile("gallery")}
          />
        </div>
      ) : (
        <form
          className="lens-keyword"
          onSubmit={(event) => {
            event.preventDefault();
            router.push(keyword.trim() ? `/products?q=${encodeURIComponent(keyword.trim())}` : "/products");
          }}
        >
          <label className="lens-keyword-label" htmlFor="lens-keyword-input">
            {t("قلّب بكلمة", "Rechercher par mot-clé")}
          </label>
          <div className="lens-keyword-row">
            <input
              id="lens-keyword-input"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder={t("قلّب على منتج…", "Rechercher un produit…")}
              autoFocus
            />
            <button type="submit" aria-label={t("ابحث", "Rechercher")}>
              <Icon name="Search" size={22} />
            </button>
          </div>
        </form>
      )}

      {mode === "recherche" ? (
        <button
          type="button"
          className="lens-shutter"
          aria-label={
            current
              ? t("ابحث بالصورة", "Rechercher avec la photo")
              : streamOn
                ? t("التقط الصورة", "Prendre la photo")
                : t("افتح الكاميرا", "Ouvrir la caméra")
          }
          onClick={onBigButton}
        >
          <Icon name="Search" size={30} />
        </button>
      ) : null}

      <div className="lens-segments" role="tablist" aria-label={t("نوع البحث", "Type de recherche")}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "recherche"}
          className={mode === "recherche" ? "lens-segment lens-segment--on" : "lens-segment"}
          onClick={() => switchMode("recherche")}
        >
          {t("بحث", "Recherche")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "motcle"}
          className={mode === "motcle" ? "lens-segment lens-segment--on" : "lens-segment"}
          onClick={() => switchMode("motcle")}
        >
          {t("كلمة مفتاح", "Mot clé")}
        </button>
      </div>

      {mode === "recherche" ? (
        <section className={albumOpen ? "lens-album lens-album--open" : "lens-album"} aria-label={t("الألبوم", "Album")}>
          <button
            type="button"
            className="lens-album-head"
            aria-expanded={albumOpen}
            onClick={() => setAlbumOpen((v) => !v)}
          >
            <span>{t("الألبوم", "Album")}</span>
            <Icon name="ChevronDown" size={20} className={albumOpen ? "lens-album-chevron" : "lens-album-chevron lens-album-chevron--up"} />
          </button>
          <div className="lens-album-filters">
            <button
              type="button"
              aria-pressed={filter === "toutes"}
              className={filter === "toutes" ? "lens-pill lens-pill--on" : "lens-pill"}
              onClick={() => setFilter("toutes")}
            >
              {t("الكل", "Toutes")}
            </button>
            <button
              type="button"
              aria-pressed={filter === "appareil"}
              className={filter === "appareil" ? "lens-pill lens-pill--on" : "lens-pill"}
              onClick={() => setFilter("appareil")}
            >
              {t("الكاميرا", "Appareil photo")}
            </button>
            <button
              type="button"
              className="lens-pill lens-pill--ghost"
              onClick={() => galleryRef.current?.click()}
            >
              <Icon name="Image" size={18} />
              {t("من المعرض", "Depuis la galerie")}
            </button>
          </div>
          <div className="lens-album-thumbs">
            {visiblePhotos.length === 0 ? (
              <p className="lens-album-empty">
                {t("ما فمّا حتى صورة بعد — صوّر ولا اختار من المعرض.", "Aucune photo — prenez ou choisissez une photo depuis la galerie.")}
              </p>
            ) : (
              visiblePhotos.map((photo, index) => (
                <button
                  key={`${photo.src}-${index}`}
                  type="button"
                  className={current === photo.src ? "lens-thumb lens-thumb--on" : "lens-thumb"}
                  aria-label={t("اختار الصورة", "Choisir la photo")}
                  onClick={() => setCurrent(photo.src)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.src} alt="" />
                </button>
              ))
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
