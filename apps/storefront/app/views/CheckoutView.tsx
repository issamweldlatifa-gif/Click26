"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { recordOrder } from "../../lib/orders";
import { useCart, useLang } from "../providers";
import { verifyCartLines } from "../checkout/actions";
import { EmptyState, Price } from "../components/ui";

const GOVERNORATES = [
  "تونس",
  "أريانة",
  "بن عروس",
  "منوبة",
  "نابل",
  "زغوان",
  "بنزرت",
  "باجة",
  "جندوبة",
  "الكاف",
  "سليانة",
  "سوسة",
  "المنستير",
  "المهدية",
  "صفاقس",
  "القيروان",
  "القصرين",
  "سيدي بوزيد",
  "قابس",
  "مدنين",
  "تطاوين",
  "قفصة",
  "توزر",
  "قبلي",
];

type Errors = Partial<Record<"name" | "phone" | "governorate" | "address" | "form", string>>;

export function CheckoutView() {
  const { t, lang } = useLang();
  const { lines, ready, subtotalMinor, clear, replaceAll } = useCart();
  const router = useRouter();
  const [form, setForm] = useState({ name: "", phone: "", governorate: "", address: "", note: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  if (!ready) return <p className="muted">{t("جاري التحميل…", "Chargement…")}</p>;

  if (lines.length === 0) {
    return (
      <EmptyState
        title={t("ما فمّاش شي في السلة", "Panier vide")}
        body={t("لازم قطعة وحدة على الأقل باش تكمّل الطلب.", "Au moins un article est nécessaire pour commander.")}
        cta={{ href: "/products", label: t("روح للمتجر", "Aller à la boutique") }}
      />
    );
  }

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  function validate(): boolean {
    const next: Errors = {};
    if (form.name.trim().length < 3) next.name = t("اكتب الاسم الكامل.", "Indiquez le nom complet.");
    if (!/^[0-9]{8}$/.test(form.phone.trim())) next.phone = t("رقم الهاتف لازم 8 أرقام.", "Le téléphone doit avoir 8 chiffres.");
    if (!form.governorate) next.governorate = t("اختار الولاية.", "Choisissez le gouvernorat.");
    if (form.address.trim().length < 10) next.address = t("العنوان يلزم يكون واضح (10 حروف على الأقل).", "Adresse trop courte (10 caractères minimum).");
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !validate()) return;
    setBusy(true);
    setErrors({});
    // الأسعار الموثّقة من السيرفر برك: أسععار localStorage ما تتسجلش أبداً.
    const verified = await verifyCartLines(lines.map((line) => ({ slug: line.slug, qty: line.qty })));
    if (!verified.ok) {
      setBusy(false);
      setErrors({
        form: t(
          "ما نجمناش نتأكدوا من الأسعار تو. صار شيء ما تسجّلش — عاود المحاولة.",
          "Impossible de vérifier les prix pour le moment. Rien n'a été enregistré — réessayez.",
        ),
      });
      return;
    }
    const changed =
      verified.subtotalMinor !== subtotalMinor ||
      verified.lines.some((line, index) => line.slug !== lines[index]?.slug || line.priceMinor !== lines[index]?.priceMinor);
    if (changed) {
      // السلة تتبدل بالأسعار الحالية والزبون يراجع ويأكد من جديد
      replaceAll(verified.lines);
      setBusy(false);
      setErrors({
        form: t(
          "الأسعار تبدّلت: حدّثنا السلة بالأسعار الحالية. راجع المجموع وأكّد من جديد.",
          "Les prix ont changé : panier mis à jour. Vérifiez le total puis confirmez à nouveau.",
        ),
      });
      return;
    }
    const order = recordOrder({
      lines: verified.lines.map((line) => ({
        slug: line.slug,
        name: lang === "fr" ? line.nameFr : line.nameAr,
        priceMinor: line.priceMinor,
        qty: line.qty,
      })),
      subtotalMinor: verified.subtotalMinor,
      customer: {
        name: form.name.trim(),
        phone: form.phone.trim(),
        governorate: form.governorate,
        address: form.address.trim(),
        note: form.note.trim(),
      },
      payment: "cod",
    });
    clear();
    router.push(`/orders/${order.ref}`);
  }

  return (
    <>
      <div className="page-head">
        <h1>{t("إتمام الطلب", "Commander")}</h1>
        <p className="muted">
          {t(
            "معلومات التوصيل فقط. ما تخلّصش توّا — الدفع عند التسليم.",
            "Uniquement les informations de livraison. Aucun paiement maintenant — paiement à la livraison.",
          )}
        </p>
      </div>

      <form className="checkout" onSubmit={submit} noValidate>
        <div className="form-card">
          <fieldset>
            <legend>{t("المستلم", "Destinataire")}</legend>

            <label>
              {t("الاسم واللقب", "Nom et prénom")}
              <input value={form.name} onChange={set("name")} autoComplete="name" aria-invalid={!!errors.name} />
              {errors.name ? <span className="error">{errors.name}</span> : null}
            </label>

            <label>
              {t("رقم الهاتف", "Téléphone")}
              <input
                value={form.phone}
                onChange={set("phone")}
                inputMode="numeric"
                placeholder="8 أرقام"
                autoComplete="tel"
                aria-invalid={!!errors.phone}
              />
              {errors.phone ? <span className="error">{errors.phone}</span> : null}
            </label>

            <label>
              {t("الولاية", "Gouvernorat")}
              <select value={form.governorate} onChange={set("governorate")} aria-invalid={!!errors.governorate}>
                <option value="">{t("اختار…", "Choisir…")}</option>
                {GOVERNORATES.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              {errors.governorate ? <span className="error">{errors.governorate}</span> : null}
            </label>

            <label>
              {t("العنوان", "Adresse")}
              <textarea value={form.address} onChange={set("address")} rows={3} aria-invalid={!!errors.address} />
              {errors.address ? <span className="error">{errors.address}</span> : null}
            </label>

            <label>
              {t("ملاحظة (اختياري)", "Note (facultatif)")}
              <textarea value={form.note} onChange={set("note")} rows={2} />
            </label>
          </fieldset>

          <fieldset>
            <legend>{t("طريقة الدفع", "Paiement")}</legend>
            <label className="radio">
              <input type="radio" checked readOnly name="payment" /> {t("الدفع عند التسليم", "Paiement à la livraison")}
            </label>
            <label className="radio muted">
              <input type="radio" disabled name="payment" /> {t("بطاقة بنكية — موش متاح تو", "Carte bancaire — non disponible")}
            </label>
            <p className="muted small">
              {t(
                "الخلاص الأونلاين موقوف حتى تُغلق البوابات المالية. ما تتسجّلش أي معطيات بنكية هنا.",
                "Le paiement en ligne est suspendu jusqu'à la validation des portails financiers. Aucune donnée bancaire n'est saisie ici.",
              )}
            </p>
          </fieldset>
        </div>

        <aside className="summary">
          <h2>{t("الطلب", "Commande")}</h2>
          <ul className="mini-lines">
            {lines.map((line) => (
              <li key={line.slug}>
                <span>
                  {lang === "fr" ? line.nameFr : line.nameAr} × {line.qty}
                </span>
                <Price amountMinor={line.priceMinor * line.qty} />
              </li>
            ))}
          </ul>
          <dl>
            <div>
              <dt>{t("المجموع الفرعي", "Sous-total")}</dt>
              <dd>
                <Price amountMinor={subtotalMinor} />
              </dd>
            </div>
            <div>
              <dt>{t("التوصيل", "Livraison")}</dt>
              <dd className="muted">{t("يتحدّد مع التأكيد", "Fixé à la confirmation")}</dd>
            </div>
          </dl>
          {errors.form ? (
            <p className="error" role="alert">
              {errors.form}
            </p>
          ) : null}
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? t("جاري التسجيل…", "Enregistrement…") : t("أكّد الطلب", "Confirmer la commande")}
          </button>
          <p className="muted small">
            {t("تأكيدك = قبولك للسعر الظاهر. تقدر ترجع للـ", "Confirmer vaut acceptation du prix affiché. Voir les ")}
            <Link href="/info/terms">{t("شروط الاستخدام", "conditions")}</Link>.
          </p>
        </aside>
      </form>
    </>
  );
}
