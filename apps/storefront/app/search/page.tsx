import { SearchView } from "../views/SearchView";

export const metadata = { title: "بحث | Click26" };

// صفحة البحث — تتحل من أيقونة lens في الهيدر. بار Rechercher كيف بار
// المتصفح: شعار 26 يرجّع للرئيسية، والكلمة تتحول لبحث في الكتالوج.
export default function Search() {
  return <SearchView />;
}
