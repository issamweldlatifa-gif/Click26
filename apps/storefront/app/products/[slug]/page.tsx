import { notFound } from "next/navigation";
import { catalogHint, formatMinor, getProduct } from "../../../lib/catalog";

export const dynamic = "force-dynamic";

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await getProduct(slug);

  if (!result.ok && result.reason === "missing") notFound();

  if (!result.ok) {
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
        <article className="notice">
          <h2>الكتالوج موش متاح تو</h2>
          <p>
            الـAPI ما جاوبش على <bdi dir="ltr">{catalogHint()}</bdi>.
          </p>
          <p className="note">
            <a href="/products">رجوع للكتالوج</a>
          </p>
        </article>
      </main>
    );
  }

  const product = result.product;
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

      <small>FICHE PRODUIT / بطاقة المنتج</small>
      <h1>{product.name.ar}</h1>
      <p>{product.name.fr}</p>

      <section className="detail">
        <article>
          <h2>الوصف</h2>
          <p>{product.description.ar ?? "بلا وصف بالعربية تو."}</p>
          <p>{product.description.fr ?? "Pas encore de description en français."}</p>
        </article>
        <aside>
          <h2>الثمن</h2>
          <output>{formatMinor(product.price.amountMinor)}</output>
          <p className="note">
            <bdi dir="ltr">{product.slug}</bdi>
          </p>
          <hr />
          <p className="note">
            العرض فقط: الشراء والدفع موقوفين في هذه المرحلة.
          </p>
        </aside>
      </section>
    </main>
  );
}
