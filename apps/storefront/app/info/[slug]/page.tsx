import { notFound } from "next/navigation";
import { INFO_PAGES, findInfoPage } from "../../../lib/info-pages";
import { InfoView } from "../../views/InfoView";

export function generateStaticParams() {
  return INFO_PAGES.map((page) => ({ slug: page.slug }));
}

export default async function Info({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = findInfoPage(slug);
  if (!page) notFound();
  return <InfoView page={page} />;
}
