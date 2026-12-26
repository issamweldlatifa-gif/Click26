import Link from "next/link";
import { notFound } from "next/navigation";
import { getProduct } from "../../../lib/catalog";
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
          الـAPI ما جاوبش. جرّب بعد شوية.
          <br />
          L&apos;API ne répond pas. Réessayez dans un instant.
        </p>
        <Link className="btn btn-primary" href="/products">
          رجوع للكتالوج
        </Link>
      </div>
    );
  }

  return <ProductView product={result.product} />;
}
