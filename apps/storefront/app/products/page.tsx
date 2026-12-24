import { catalogHint, formatMinor, listProducts } from "../../lib/catalog";

// Never prerendered: the catalog is live data from the API.
export const dynamic = "force-dynamic";

export default async function Products() {
  const result = await listProducts();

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
          <a className="chip" href="/">
            محاكاة التسبقة
          </a>
        </nav>
      </header>

      <small>CATALOGUE / الكتالوج</small>
      <h1>المنتجات</h1>

      {result.ok ? (
        <>
          <p>
            <bdi dir="ltr">{result.items.length}</bdi> منتج معروض من الـAPI. الأسعار نهائية بالمليم، والدفع ما زال موقوف.
          </p>
          <section className="products">
            {result.items.map((product) => (
              <a className="card" key={product.id} href={`/products/${product.slug}`}>
                {product.imageUrl ? (
                  <img className="thumb" src={product.imageUrl} alt="" width="52" height="52" />
                ) : (
                  <img className="thumb" src="/logo.jpg" alt="" width="52" height="52" />
                )}
                <h2>{product.name.ar}</h2>
                <p className="fr">{product.name.fr}</p>
                <b className="price">
                  <bdi dir="ltr">{formatMinor(product.price.amountMinor)}</bdi>
                </b>
              </a>
            ))}
          </section>
          {result.nextCursor ? (
            <p className="note">
              ثمة منتجات أخرى في الصفحة الموالية (الترقيم بالمؤشّر).
            </p>
          ) : null}
        </>
      ) : (
        <article className="notice">
          <h2>الكتالوج موش متاح تو</h2>
          <p>
            الـAPI ما جاوبش على <bdi dir="ltr">{catalogHint()}</bdi>. شغّل الخدمة من الجذر بـ{" "}
            <bdi dir="ltr">pnpm --filter @c26/api dev</bdi>، ولا اضبط <bdi dir="ltr">CATALOG_API_URL</bdi> على عنوان
            الخدمة المنشورة.
          </p>
          <p className="note">السبب: <bdi dir="ltr">{result.reason}</bdi></p>
          <p className="note">
            إذا كانت خدمة الـAPI على خطة مجانية، فهي ترقد بعد 15 دقيقة خمول وأول طلب ياخذ حتى دقيقة.
            أعد تحميل الصفحة بعد شويّة؛ كان الخطأ يتعاود، تحقّق من <bdi dir="ltr">CATALOG_API_URL</bdi> في
            خدمة المتجر.
          </p>
        </article>
      )}

      <footer>
        <p className="note">
          المعطيات من <bdi dir="ltr">GET /api/catalog/products</bdi>. وقت يكون
          <bdi dir="ltr"> CATALOG_DATABASE_URL</bdi> مربوط، الصفحة تقرا من PostgreSQL (Supabase)؛ وإلا
          الخدمة ترجع لخمسة منتجات تجريبية في الذاكرة.
        </p>
      </footer>
    </main>
  );
}
