import type { Metadata, Viewport } from "next";
import "./styles.css";
import { SiteFooter } from "./components/SiteFooter";
import { SiteHeader } from "./components/SiteHeader";
import { StoreProvider } from "./providers";

export const metadata: Metadata = {
  title: "Click26 | متجر",
  description: "Click26 — متجر تونسي: توصيل لكل الولايات، الدفع عند التسليم، إرجاع 7 أيام.",
  // Not launched: keep the development deployment out of search results.
  robots: { index: false, follow: false },
  applicationName: "Click26",
};

export const viewport: Viewport = {
  themeColor: "#1455b2",
  width: "device-width",
  initialScale: 1,
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <StoreProvider>
          <div className="shell">
            <SiteHeader />
            <main className="page">{children}</main>
            <SiteFooter />
          </div>
        </StoreProvider>
      </body>
    </html>
  );
}
