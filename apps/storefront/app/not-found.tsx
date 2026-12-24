import Link from "next/link";

export default function NotFound() {
  return (
    <div className="empty">
      <h2>الصفحة ما موجوداش</h2>
      <p>الرابط غالط ولا الصفحة تبدّلت.</p>
      <Link className="btn btn-primary" href="/">
        رجوع للرئيسية
      </Link>
    </div>
  );
}
