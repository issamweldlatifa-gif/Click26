"use client";

import Link from "next/link";
import { useCallback, useSyncExternalStore } from "react";
import { getOrderServerSnapshot, getOrderSnapshot, subscribeOrders } from "../../lib/orders";
import { useLang } from "../providers";
import { EmptyState, Price } from "../components/ui";

export function OrderView({ reference }: { reference: string }) {
  const { t, lang } = useLang();
  const getSnapshot = useCallback(() => getOrderSnapshot(reference), [reference]);
  const order = useSyncExternalStore(subscribeOrders, getSnapshot, getOrderServerSnapshot);

  if (order === undefined) return <p className="muted">{t("جاري التحميل…", "Chargement…")}</p>;

  if (!order) {
    return (
      <EmptyState
        title={t("الطلب ما لقيناهش", "Commande introuvable")}
        body={t(
          "الطلبات محفوظة في الجهاز اللي طلبت بيه. كان بدّلت التليفون ولا حيّدت المعطيات، ما يظهرش.",
          "Les commandes sont stockées sur l'appareil utilisé. Sur un autre appareil, elles n'apparaissent pas.",
        )}
        cta={{ href: "/orders", label: t("طلبيتي", "Mes commandes") }}
      />
    );
  }

  return (
    <>
      <div className="page-head">
        <h1>{t("طلب", "Commande")} <bdi dir="ltr">{order.ref}</bdi></h1>
        <p className="muted">
          {new Date(order.createdAt).toLocaleString(lang === "fr" ? "fr-FR" : "ar-TN")} ·{" "}
          {t("الدفع عند التسليم", "Paiement à la livraison")}
        </p>
      </div>

      <div className="track">
        <ol>
          <li className="done">{t("تسجّل الطلب", "Enregistrée")}</li>
          <li>{t("الإرسال للخادم", "Envoi au serveur")}</li>
          <li>{t("تأكيد التاجر", "Confirmation vendeur")}</li>
          <li>{t("في الطريق", "En route")}</li>
          <li>{t("تسلّم وخلّص", "Livrée et payée")}</li>
        </ol>
        <p className="muted small">
          {t(
            "الخطوة الأولى فقط مفعّلة: الطلب مسجّل في هذا الجهاز ولا وصلش لأي خادم، وما تسجّلش أي خلاص.",
            "Seule la première étape est active : la commande est sur cet appareil, aucun serveur n'a été contacté et aucun paiement n'a eu lieu.",
          )}
        </p>
      </div>

      <div className="detail">
        <section className="panel">
          <h2>{t("القطع", "Articles")}</h2>
          <ul className="mini-lines">
            {order.lines.map((line) => (
              <li key={line.slug}>
                <span>
                  {line.name} × {line.qty}
                </span>
                <Price amountMinor={line.priceMinor * line.qty} />
              </li>
            ))}
          </ul>
          <dl className="totals">
            <div>
              <dt>{t("المجموع الفرعي", "Sous-total")}</dt>
              <dd>
                <Price amountMinor={order.subtotalMinor} />
              </dd>
            </div>
            <div>
              <dt>{t("التوصيل", "Livraison")}</dt>
              <dd className="muted">{t("يتحدّد مع التأكيد", "Fixé à la confirmation")}</dd>
            </div>
          </dl>
        </section>

        <section className="panel">
          <h2>{t("التوصيل", "Livraison")}</h2>
          <p>
            {order.customer.name}
            <br />
            <bdi dir="ltr">{order.customer.phone}</bdi>
            <br />
            {order.customer.governorate}
            <br />
            {order.customer.address}
          </p>
          {order.customer.note ? <p className="muted small">{order.customer.note}</p> : null}
          <p className="muted small">
            {t("معلوماتك ما تنشرتش ولا تنباعت لأي حد.", "Vos informations ne sont ni publiées ni transmises.")}
          </p>
        </section>
      </div>

      <p className="more">
        <Link className="btn" href="/products">
          {t("كمّل التسوّق", "Continuer les achats")}
        </Link>{" "}
        <Link className="btn btn-ghost" href="/orders">
          {t("كل الطلبات", "Toutes les commandes")}
        </Link>
      </p>
    </>
  );
}
