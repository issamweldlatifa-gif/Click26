import { notFound } from "next/navigation";
import { catalogHint, getProduct } from "../../../lib/catalog";
import { ProductView } from "../../views/ProductView";

export const dynamic = "force-dynamic";

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await getProduct(slug);

  if (!result.ok && result.reason === "missing") notFound();

  if (!result.ok) {
    return (
      <div className="empty">
        <h2>الكتالوج موش متاح تو</h2>
        <p>
          الـAPI ما جاوبش على <bdi dir="ltr">{catalogHint()}</bdi>.
        </p>
        <a className="btn btn-primary" href="/products">
          رجوع للكتالوج
        </a>
      </div>
    );
  }

  return <ProductView product={result.product} />;
}
