import { OrderView } from "../../views/OrderView";

export const metadata = { title: "طلب | Click26" };

export default async function OrderPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  return <OrderView reference={ref} />;
}
