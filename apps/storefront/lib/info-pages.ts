// Customer-facing information pages.
//
// These are DRAFTS. They summarise policies that still need a licence-holder's
// review (docs/legal/Company-Policies.md, part B) and must not be presented as
// final terms before that review. Every page therefore carries the draft banner.

export type Bi = { ar: string; fr: string };

export type InfoBlock = { h: Bi; bodyAr: string[]; bodyFr: string[] };

export type InfoPage = {
  slug: string;
  title: Bi;
  intro: Bi;
  blocks: InfoBlock[];
};

const P = (h: string, f: string, bodyAr: string[], bodyFr: string[]): InfoBlock => ({
  h: { ar: h, fr: f },
  bodyAr,
  bodyFr,
});

export const INFO_PAGES: InfoPage[] = [
  {
    slug: "delivery",
    title: { ar: "التوصيل والمدد", fr: "Livraison et délais" },
    intro: {
      ar: "كيفاش يوصلك الطلب، قدّاش ياخذ وقت، وشنوّة تعمل كان تأخّر.",
      fr: "Comment votre commande arrive, en combien de temps, et quoi faire en cas de retard.",
    },
    blocks: [
      P(
        "المدد",
        "Délais",
        [
          "المدّة المعلنة تظهر مع الطلب. الولاية والمندوبية تحدّدو المدّة، مو المنتج.",
          "يوم العمل ما يشملش الجمعة بعد الزوال والأعياد الرسمية.",
        ],
        [
          "Le délai annoncé s'affiche avec la commande. Le gouvernorat détermine le délai, pas le produit.",
          "Les jours ouvrables excluent le vendredi après-midi et les jours fériés.",
        ],
      ),
      P(
        "التتبّع",
        "Suivi",
        [
          "كل تغيير في حالة الطلب ينزل في صفحة «طلبيتي» بنفس الرقم المرجعي.",
          "كان الطلب ما تحرّكش في المدّة المعلنة، اتّصل بينا بالرقم المرجعي.",
        ],
        [
          "Chaque changement d'état apparaît dans « Mes commandes » avec la même référence.",
          "Si la commande ne bouge pas dans le délai annoncé, contactez-nous avec la référence.",
        ],
      ),
      P(
        "نقطة الاستلام",
        "Point relais",
        [
          "تنجّم تختار الاستلام من نقطة معتمدة بدل الباب. النقطة تحفظ الطرد أمانة، ما تملكوش.",
          "الطرد يبقى في النقطة مدّة محدودة، وبعدها يرجع للمخزن بعد إشعار.",
        ],
        [
          "Vous pouvez retirer votre colis dans un point agréé. Le point garde le colis en dépôt, sans en être propriétaire.",
          "Le colis reste un temps limité, puis retourne au dépôt après notification.",
        ],
      ),
    ],
  },
  {
    slug: "returns",
    title: { ar: "الإرجاع والاستبدال", fr: "Retours et échanges" },
    intro: {
      ar: "شنوّة تنجّم ترجّع، في قدّاش، وشنوّة ما يترجّعش.",
      fr: "Ce que vous pouvez retourner, sous quel délai, et ce qui n'est pas repris.",
    },
    blocks: [
      P(
        "المدّة",
        "Délai",
        [
          "7 أيام من الاستلام للمنتج غير المستعمل وفي تغليفه الأصلي.",
          "العيب المصنعي يترجّع في أي وقت خلال الضمان المعلن.",
        ],
        [
          "7 jours après réception, produit non utilisé dans son emballage d'origine.",
          "Un défaut de fabrication est couvert pendant la garantie annoncée.",
        ],
      ),
      P(
        "ما يترجّعش",
        "Exclusions",
        ["المنتجات الصحية والمفتوحة، والمنتجات المخصّصة، والتحف المفتوحة."],
        ["Produits d'hygiène ouverts, articles personnalisés, produits descellés."],
      ),
      P(
        "الإجراء",
        "Procédure",
        [
          "بلّغ بالرقم المرجعي وصورة المنتج. نأكّدو لك الإرجاع أو الاستبدال.",
          "المبلغ يرجع بنفس وسيلة الدفع اللي خلّصت بيها.",
        ],
        [
          "Signalez avec la référence et une photo. Nous confirmons le retour ou l'échange.",
          "Le remboursement suit le moyen de paiement utilisé.",
        ],
      ),
    ],
  },
  {
    slug: "privacy",
    title: { ar: "الخصوصية", fr: "Confidentialité" },
    intro: {
      ar: "شنوّة ناخذو من معطيات، علاش، وقدّاش نحفظوها.",
      fr: "Quelles données nous collectons, pourquoi, et combien de temps.",
    },
    blocks: [
      P(
        "اللي ناخذوه",
        "Données collectées",
        [
          "الاسم، رقم الهاتف، العنوان، ومحتوى الطلب — باش نوصّلو ونخدمو الطلب.",
          "ما نطلبوش معطيات ما تحتاجهاش الخدمة، وما نبيعوش المعطيات.",
        ],
        [
          "Nom, téléphone, adresse et contenu de la commande — pour livrer et servir la commande.",
          "Nous ne demandons pas de données inutiles et ne vendons aucune donnée.",
        ],
      ),
      P(
        "الحفظ",
        "Conservation",
        [
          "معطيات الطلب تُحفظ المدّة اللي يفرضها القانون والمحاسبة، وبعدها تتحذف.",
          "تنجّم تطلب الحذف أو التصحيح برقم الطلب.",
        ],
        [
          "Les données de commande sont conservées le temps légal et comptable, puis supprimées.",
          "Vous pouvez demander suppression ou rectification avec la référence.",
        ],
      ),
    ],
  },
  {
    slug: "terms",
    title: { ar: "شروط الاستخدام", fr: "Conditions d'utilisation" },
    intro: {
      ar: "القواعد بيناتنا وبينك كي تستعمل الموقع وتطلب.",
      fr: "Les règles entre vous et nous lorsque vous utilisez le site et commandez.",
    },
    blocks: [
      P(
        "الطلب",
        "Commande",
        [
          "تأكيد الطلب = قبولك للسعر والرسوم الظاهرة قبل التأكيد.",
          "السعر نهائي بالمليم، ويظهر بالدينار التونسي.",
        ],
        [
          "Confirmer la commande vaut acceptation du prix et des frais affichés.",
          "Le prix est final, exprimé en dinars tunisiens.",
        ],
      ),
      P(
        "الحساب والاستعمال",
        "Compte et usage",
        [
          "المعطيات لازم تكون صحيحة، والحساب مسؤوليتك.",
          "ممنوع استعمال آلي مكثّف، أو محاولة اختراق، أو التحايل على السقوف.",
        ],
        ["Les informations doivent être exactes, le compte relève de votre responsabilité.", "Usage automatisé intensif, intrusion et contournement des plafonds sont interdits."],
      ),
    ],
  },
  {
    slug: "about",
    title: { ar: "من نحن", fr: "À propos" },
    intro: {
      ar: "Click26 — منصة تونسية للبيع والتوصيل، تخدم مع تجّار ونقاط استلام.",
      fr: "Click26 — plateforme tunisienne de vente et de livraison, avec des commerçants et des points relais.",
    },
    blocks: [
      P(
        "الطريقة",
        "La méthode",
        [
          "التاجر يعرض، إحنا نوصّلو، والنقطة تحفظ — كل طرف يعرف حدودو.",
          "الأسعار نهائية، والتوصيل عند الباب أو من نقطة معتمدة.",
        ],
        [
          "Le commerçant vend, nous livrons, le point relais garde — chacun connaît ses limites.",
          "Prix finals, livraison à domicile ou en point relais agréé.",
        ],
      ),
    ],
  },
  {
    slug: "contact",
    title: { ar: "اتصل بنا", fr: "Contact" },
    intro: {
      ar: "قناة واحدة واضحة لكل سؤال أو مشكل.",
      fr: "Un canal clair pour chaque question ou problème.",
    },
    blocks: [
      P(
        "القنوات",
        "Canaux",
        [
          "الهاتف: 〔…〕 · البريد: 〔…〕 — ينتعمّرو قبل التشغيل.",
          "من أجل الطلبات: اذكر الرقم المرجعي (C26-…) في أول رسالة.",
        ],
        [
          "Téléphone : 〔…〕 · E-mail : 〔…〕 — à compléter avant le lancement.",
          "Pour une commande : indiquez la référence (C26-…) dès le premier message.",
        ],
      ),
    ],
  },
];

export function findInfoPage(slug: string) {
  return INFO_PAGES.find((page) => page.slug === slug) ?? null;
}
