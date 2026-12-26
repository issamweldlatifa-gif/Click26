import { LensIntro } from "./components/LensIntro";
import { TopHeader } from "./components/TopHeader";

// الواجهة الرئيسية — الهيدر الفوقي هنا برك (قرار المؤسس، 26 ديسمبر 2026)،
// مو على كل الشاشات. بقية الواجهة تُبنى شاشة بشاشة، كل واحدة بقرار مكتوب.
export default function Home() {
  return (
    <>
      <TopHeader />
      <LensIntro />
    </>
  );
}
