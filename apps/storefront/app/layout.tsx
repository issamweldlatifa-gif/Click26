import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "./generated/brand.css";
import "./styles.css";
import { BottomBar } from "./components/BottomBar";
import { DesktopHeader } from "./components/DesktopHeader";
import { Footer } from "./components/Footer";
import { Splash } from "./components/Splash";
import { StoreProvider } from "./providers";

export const metadata: Metadata = {
  // ختم البناء: منو نعرفو أش من commit يخدم فعلاً على Render.
  other: { "c26-build": (process.env.RENDER_GIT_COMMIT ?? "dev").slice(0, 7) },
  title: "Click26 | Boutique",
  description: "Click26 — boutique tunisienne : livraison dans tous les gouvernorats, paiement à la livraison, retour 7 jours.",
  // Not launched: keep the development deployment out of search results.
  robots: { index: false, follow: false },
  applicationName: "Click26",
  icons: { icon: "/favicon.png" },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  // الصفحة توصل حتى تحت شريط حالة الهاتف (حواف الأمان تخدم بـ env())
  viewportFit: "cover",
};

// Refonte de l'interface client : page blanche + une seule barre
// inférieure. L'en-tête supérieur ne vit que sur l'accueil (décision
// du fondateur, 26 déc. 2026) — il est monté par la page elle-même.
// Sur desktop (≥1024px), DesktopHeader prend le relais en haut et le
// CSS masque la barre inférieure (plan responsive P2, approuvé).
// Chaque écran sera reconstruit un par un, et relié seulement une fois complet.
// خانة @lens (parallel route): التنقل الناعم لـ /26lens يتعرض فيها
// كطبقة فوق الصفحة الحالية اللي تبقى مركّبة تحتها (intercepting
// route) — الرجوع يكشفها بثبات بلا ما تتعاود تتركب. الدخول المباشر
// أو التحديث يعرض صفحة /26lens الحقيقية في children.
export default async function Layout({
  children,
  lens,
}: {
  children: React.ReactNode;
  lens: React.ReactNode;
}) {
  // اللغة من كوكي يكتبه setLang: السيرفر يرندر باللغة الصحيحة من الأول
  // (بلا وميض فرنسي وبلا تبديل اتجاه بعد التحميل). غياب الكوكي = فرنسي.
  const cookieStore = await cookies();
  const initialLang = cookieStore.get("c26.lang")?.value === "ar" ? "ar" : "fr";
  return (
    <html lang={initialLang} dir={initialLang === "ar" ? "rtl" : "ltr"}>
      <body>
        <StoreProvider initialLang={initialLang}>
          <Splash />
          <DesktopHeader />
          <main className="stage">{children}</main>
          <Footer />
          {lens}
        <BottomBar />
        </StoreProvider>
      </body>
    </html>
  );
}
