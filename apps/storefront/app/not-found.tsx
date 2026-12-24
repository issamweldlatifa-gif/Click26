export default function NotFound() {
  return (
    <main>
      <header>
        <strong>
          <a href="/" className="brand">
            <img src="/logo.jpg" width="44" height="44" alt="" />
            Click26
          </a>
        </strong>
        <nav>
          <a className="chip" href="/products">
            الكتالوج
          </a>
        </nav>
      </header>
      <small>404</small>
      <h1>ما لقيناش الصفحة</h1>
      <article className="notice">
        <p>الرابط اللي طلبتو ما موجودش، ولا المنتج تبدّل ولا تنحّى.</p>
        <p className="note">
          <a href="/products">رجوع للكتالوج</a>
        </p>
      </article>
    </main>
  );
}
