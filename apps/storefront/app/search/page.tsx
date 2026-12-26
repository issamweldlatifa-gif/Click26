import { SearchView } from "../views/SearchView";

export const metadata = { title: "بحث | Click26" };

// شاشة البحث — تُفتح من أيقونة Lens في الهيدر الفوقي (قرار المؤسس،
// 26 ديسمبر 2026). الشريط العلوي كيما الصورة المرجعية؛ البحث بالصورة
// نفسه ما زال ما تبناش (انظر SearchView).
export default function Search() {
  return <SearchView />;
}
