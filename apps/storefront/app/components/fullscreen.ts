// دخول/خروج ملء الشاشة لصفحة 26lens — كيف النموذج في الفيديو:
// الصفحة تغطي شريط المتصفح وأيقونات الهاتف. الطلب يصير من
// إيماءة مستخدم صريحة (تكة أيقونة الـ lens في صفحة البحث،
// أو محاولة عند فتح الصفحة، أو تكة على الكاميرا) والخروج
// عند مغادرة الصفحة. أي فشل (متصفح بلا دعم، iPhone Safari)
// يُبتلع بصمت وتبقى الصفحة على viewport-fit cover.
export function enterFullscreenSilently() {
  if (typeof document === "undefined") return;
  if (document.fullscreenElement) return;
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  try {
    const result = el.requestFullscreen({ navigationUI: "hide" }) as
      | Promise<void>
      | undefined;
    result?.catch(() => {
      try {
        el.webkitRequestFullscreen?.();
      } catch {
        // بلا دعم
      }
    });
  } catch {
    try {
      el.webkitRequestFullscreen?.();
    } catch {
      // بلا دعم
    }
  }
}

export function exitFullscreenSilently() {
  if (typeof document === "undefined") return;
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => undefined);
  }
}
