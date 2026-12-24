import { listProducts } from "../../lib/catalog";
import { CatalogView } from "../views/CatalogView";

export const dynamic = "force-dynamic";

export default async function Products({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; cursor?: string }>;
}) {
  const { q = "", cursor = "" } = await searchParams;
  const result = await listProducts({ limit: 24, q, cursor: cursor || null });
  return (
    <CatalogView
      products={result.ok ? result.items : []}
      query={q}
      nextCursor={result.ok ? result.nextCursor : null}
      failed={!result.ok}
    />
  );
}
