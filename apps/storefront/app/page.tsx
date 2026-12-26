import { MobileHeroSection } from "./components/MobileHeroSection";
import { SponsoredProductStrip, type SponsoredProduct } from "./components/SponsoredProductStrip";
import { SubNavBar } from "./components/SubNavBar";
import { TopHeader } from "./components/TopHeader";

// الواجهة الرئيسية — من فوق لتحت (أوامر المؤسس، 26 ديسمبر 2026):
// الهيدر الفوقي (ثابت) ← الشريط الفرعي الأفقي (Quick Nav) ← كاروسيل
// الهيرو (بطاقات عريضة تتقصّ على الجوانب) ← الشريط المموّل (منتج واحد).
// بقية الواجهة تُبنى شاشة بشاشة، كل واحدة بقرار مكتوب.
//
// المنتج المموّل توّة بيانات تجريبية (`SPONSORED_DEMO`) — كي يتوصّل
// كتالوج التجّار/الـAPI متاع الحملات، يتعوّض بالنداء بلا ما يتبدّل
// المكوّن. الصورة غايبة عن قصد: الشريط يعرض شعار «26» كبديل مؤقت.
const SPONSORED_DEMO: SponsoredProduct = {
  id: "sponsored-demo-1",
  slug: "ecouteurs-sans-fil-bluetooth",
  name: {
    ar: "سماعات لاسلكية بلوتوث بعزل الضجيج — بطارية 30 ساعة",
    fr: "Écouteurs sans fil Bluetooth à réduction de bruit — 30 h d'autonomie",
  },
  price: { amountMinor: 49900, currency: "TND" },
  imageUrl: null,
  sponsor: "SoundLab",
};

export default function Home() {
  return (
    <>
      <TopHeader />
      <SubNavBar />
      <MobileHeroSection />
      <SponsoredProductStrip product={SPONSORED_DEMO} />
    </>
  );
}
