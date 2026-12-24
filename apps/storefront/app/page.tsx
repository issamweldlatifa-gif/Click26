import { listProducts } from "../lib/catalog";
import { HomeView } from "./views/HomeView";

// Live catalogue: never prerendered.
export const dynamic = "force-dynamic";

export default async function Home() {
  const result = await listProducts({ limit: 6 });
  return <HomeView products={result.ok ? result.items : []} />;
}
