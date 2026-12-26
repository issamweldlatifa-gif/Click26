import type { Metadata, Viewport } from "next";
import "./styles.css";
import { BottomBar } from "./components/BottomBar";
import { StoreProvider } from "./providers";

export const metadata: Metadata = {
  title: "Click26 | متجر",
  description: "Click26 — متجر تونسي: توصيل لكل الولايات، الدفع عند التسليم، إرجاع 7 أيام.",
  // Not launched: keep the development deployment out of search results.
  robots: { index: false, follow: false },
  applicationName: "Click26",
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
};

// أثناء إعادة بناء واجهة الحريف: صفحة بيضاء + شريط سفلي فقط.
// كل شاشة تُعاد واحدة واحدة، وما تترابطش إلا كي تكون كاملة.
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <StoreProvider>
          <main className="stage">{children}</main>
          <BottomBar />
        </StoreProvider>
      </body>
    </html>
  );
}
