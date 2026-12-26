import { SearchView } from "../views/SearchView";

export const metadata = { title: "بحث | Click26" };

// صفحة البحث — تتحل من أيقونة lens في الهيدر. بار Rechercher نحيف كيف
// النموذج: أيقونة بحث في البداية، والكلمة تتحول لبحث في الكتالوج.
export default function Search() {
  return <SearchView />;
}
