"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { getOrdersServerSnapshot, getOrdersSnapshot, subscribeOrders } from "../../lib/orders";
import { useLang } from "../providers";
import { EmptyState, Price } from "../components/ui";

export function OrdersView() {
  const { t, lang } = useLang();
  const orders = useSyncExternalStore(subscribeOrders, getOrdersSnapshot, getOrdersServerSnapshot);

  if (orders === null) return <p className="muted">{t("جاري التحميل…", "Chargement…")}</p>;

  if (orders.length === 0) {
    return (
      <EmptyState
        title={t("ما فمّاش طلبات", "Aucune commande")}
        body={t("الطلبات المسجّلة في هذا الجهاز تظهر هنا.", "Les commandes enregistrées sur cet appareil apparaissent ici.")}
        cta={{ href: "/products", label: t("ابدا من المتجر", "Commencer") }}
      />
    );
  }

  return (
    <>
      <div className="page-head">
        <h1>{t("طلبيتي", "Mes commandes")}</h1>
        <p className="muted">
          {t(
            "محفوظة في هذا الجهاز فقط. الإرسال للخادم يتفعّل في المرحلة الجاية.",
            "Enregistrées sur cet appareil uniquement. L'envoi au serveur arrive à la prochaine étape.",
          )}
        </p>
      </div>

      <ul className="orders">
        {orders.map((order) => (
          <li key={order.ref}>
            <Link href={`/orders/${order.ref}`}>
              <div>
                <b>{order.ref}</b>
                <span className="muted small">
                  {new Date(order.createdAt).toLocaleString(lang === "fr" ? "fr-FR" : "ar-TN")}
                </span>
              </div>
              <div className="order-meta">
                <span className="badge badge-soft">{t("مسجّل", "Enregistrée")}</span>
                <span className="small muted">
                  {order.lines.reduce((sum, line) => sum + line.qty, 0)} {t("قطعة", "article(s)")}
                </span>
                <Price amountMinor={order.subtotalMinor} />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
