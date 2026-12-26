import { LensView } from "../views/LensView";

export const metadata = { title: "26lens | Click26" };

// صفحة 26lens المفتوحة — كاميرا مالية الشاشة (اعتماد المؤسس،
// 26 ديسمبر 2026): شريط فوقاني نحيف «26lens» بلا pill، وشريط
// سفلي نحيف فيه المعرض وزر البحث. بلا QR وبلا AI وبلا فلاش.
export default function Lens() {
  return <LensView />;
}
