import type { Viewport } from "next";
import { LensView } from "../../views/LensView";

export const metadata = { title: "26lens | Click26" };

// نسخة الطبقة: التنقل الناعم لـ /26lens (من صفحة البحث) يتعرض هنا
// فوق الصفحة الحالية اللي تبقى مركّبة تحتها، فالانزلاق للدخول
// والرجوع يكشف صفحة ثابتة بلا إعادة تركيب وبلا تذبذب. الدخول
// المباشر/التحديث يعرض app/26lens/page.tsx الحقيقية.
export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function LensLayer() {
  return <LensView />;
}
