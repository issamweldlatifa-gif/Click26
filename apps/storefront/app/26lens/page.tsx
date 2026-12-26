import type { Viewport } from "next";
import { LensView } from "../views/LensView";

export const metadata = { title: "26lens | Click26" };

// الصفحة تتحلّ Full: الكاميرا والشريط الأسود يوصلوا حتى تحت شريط
// حالة الهاتف (viewport-fit cover + ثيم أسود لهذه الصفحة برك)،
// والرجوع والعنوان يقعدوا تحت أيقونات الهاتف بحاشية الأمان.
export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// صفحة 26lens المفتوحة — كاميرا مالية الشاشة (اعتماد المؤسس،
// 26 ديسمبر 2026): شريط فوقاني نحيف «26 lens» بلا pill، وشريط
// سفلي نحيف فيه المعرض وزر البحث. بلا QR وبلا AI وبلا فلاش.
export default function Lens() {
  return <LensView />;
}
