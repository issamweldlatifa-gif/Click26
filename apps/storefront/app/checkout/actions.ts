"use server";

import { getProduct } from "../../lib/catalog";

// تسعير الخروج الموثّق: أسعار السلة في المتصفح (localStorage) ما تصلحش
// أساساً لطلب — الزبون ولا أي سكربت ينجم يبدّلها. قبل تسجيل الطلب،
// السيرفر يعاود يجبد سعر كل منتج من الكاتالوج ويرجّع السطور الموثّقة؛
// الخروج يكمل بيها برك، وإلا يفشل بصوت عالي (ما يتسجل حتى شيء).
// وقت يتبنى Orders API، نفس التحقق يصير عند إنشاء الطلب في السيرفر.

export type VerifiedLine = {
  slug: string;
  nameAr: string;
  nameFr: string;
  priceMinor: number;
  currency: string;
  imageUrl: string | null;
  qty: number;
};

export type VerifyResult =
  | { ok: true; lines: VerifiedLine[]; subtotalMinor: number }
  | { ok: false; unavailable: true };

const MAX_LINES = 100;

export async function verifyCartLines(input: { slug: string; qty: number }[]): Promise<VerifyResult> {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_LINES) {
    return { ok: false, unavailable: true };
  }
  const lines: VerifiedLine[] = [];
  let subtotalMinor = 0;
  for (const item of input) {
    if (
      !item ||
      typeof item.slug !== "string" ||
      !Number.isInteger(item.qty) ||
      item.qty < 1 ||
      item.qty > 99
    ) {
      return { ok: false, unavailable: true };
    }
    const result = await getProduct(item.slug);
    if (!result.ok) return { ok: false, unavailable: true };
    const product = result.product;
    lines.push({
      slug: product.slug,
      nameAr: product.name.ar,
      nameFr: product.name.fr,
      priceMinor: product.price.amountMinor,
      currency: product.price.currency,
      imageUrl: product.imageUrl,
      qty: item.qty,
    });
    subtotalMinor += product.price.amountMinor * item.qty;
  }
  return { ok: true, lines, subtotalMinor };
}
