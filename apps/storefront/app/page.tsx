"use client";
import { useState } from "react";
import { preview } from "@c26/checkout";
export default function Demo() {
  const [fr, lang] = useState(false),
    [many, toggle] = useState(true),
    [rates, set] = useState([5, 8]);
  const t = (ar: string, f: string) => (fr ? f : ar);
  const money = (n: number) => (
    <bdi dir="ltr">
      {(n / 1000).toFixed(3)} {fr ? "DT" : "د.ت"}
    </bdi>
  );
  const parcels = (many ? [100000, 60000] : [100000]).map((amount, i) => ({
    amount,
    deposit: rates[i] * 1000,
  }));
  const { advance, total, due } = preview(parcels);
  return (
    <main dir={fr ? "ltr" : "rtl"} lang={fr ? "fr" : "ar"}>
      <header>
        <strong>
          <img src="/logo.jpg" width="44" height="44" alt="" />
          Click26
        </strong>
        <nav>
          <a className="chip" href="/products">
            {t("الكتالوج", "Catalogue")}
          </a>
          <button onClick={() => lang(!fr)}>{fr ? "العربية" : "Français"}</button>
        </nav>
      </header>
      <small>
        {t("مختبر الشراء  /  تجربة تفاعلية", "LAB ACHAT  /  SIMULATION")}
      </small>
      <h1>{t("قدّاش تخلّص اليوم؟", "Combien payer aujourd’hui ?")}</h1>
      <p>
        {t(
          "التسبقة من 5 إلى 8 د لكل طرد. نطرحوها من الإجمالي، موش مصاريف إضافية.",
          "L’avance de 5 à 8 DT par colis est déduite du total, sans frais supplémentaires.",
        )}
      </p>
      <section>
        <article>
          <div>
            <h2>{t("الطرود", "Colis")}</h2>
            <button onClick={() => toggle(!many)}>
              {many
                ? t("حذف الطرد الثاني", "Retirer le 2ᵉ colis")
                : t("+ إضافة طرد", "+ Ajouter un colis")}
            </button>
          </div>
          {parcels.map(({ amount, deposit }, i) => (
            <fieldset key={i}>
              <div>
                <b>
                  {t("الطرد", "Colis")} 0{i + 1}
                </b>
                {money(amount)}
              </div>
              <p>{t("جرّب تعريفة التسبقة", "Simuler une avance")}</p>
              <nav>
                {[5, 6, 7, 8].map((n) => (
                  <button
                    key={n}
                    aria-pressed={n === rates[i]}
                    onClick={() => set(rates.map((v, j) => (i === j ? n : v)))}
                  >
                    {n} {t("د", "DT")}
                  </button>
                ))}
              </nav>
              <div>
                {t("عند التسليم", "À la livraison")}
                {money(amount - deposit)}
              </div>
            </fieldset>
          ))}
        </article>
        <aside aria-live="polite">
          <h2>{t("ملخّص الطلبية", "Récapitulatif")}</h2>
          <div>
            {t("شامل التوصيل", "Livraison comprise")}
            {money(total)}
          </div>
          <hr />
          {t("تخلّص اليوم", "À payer maintenant")}
          <output>{money(advance)}</output>
          <div>
            {t("عند التسليم", "À la livraison")}
            {money(due)}
          </div>
        </aside>
      </section>
      <p>
        {t(
          "محاكاة فقط. في المتجر تحدّد المنصة التعريفة. ما تمّ حتى دفع أو تسجيل طلبية.",
          "Simulation uniquement. La plateforme fixe le tarif réel. Aucun débit ni commande.",
        )}
      </p>
    </main>
  );
}
