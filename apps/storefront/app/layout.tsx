import "./styles.css";
export const metadata = {
  title: "Click26 | محاكاة التسبقة",
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
