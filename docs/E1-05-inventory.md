# E1-05 — جرد مرجع التصميم ayrovi_beta1 / Inventaire de la référence de conception ayrovi_beta1

- الفرع / Branche : `arena/2392a310-click26` — الأساس / Base : `64d47a35dd46daff5b9639b399ffc4217f5ea623`
- النطاق / Portée : جرد مرجعي فقط (المرحلة 1). بلا نموذج، بلا برمجة، بلا نسخ أي ملف مرجعي.
  / Inventaire uniquement (phase 1). Aucune maquette, aucun code, aucune copie de fichier de référence.
- المصدر الموثّق / Source documentée : `docs/reference/README.md` يسمّي الأصل
  `https://github.com/issamweldlatifa-gif/ayrovi_beta1.git` (main، ‏`cb627a166db75ff8169e8c18c8ed12a2ff50ecf1`)
  ويقرأ: «لا تنفّذ هذا المجلد كبرنامج… لا إنتاج قبل استبدال الارتباطات ومراجعة الحقوق والخصوصية والأمن».
  / `docs/reference/README.md` nomme l'origine `ayrovi_beta1` et interdit toute exécution directe du dossier.

## 0. خريطة المرجع / Carte de la référence

| المسار / Chemin | الحجم / Volume | الدور / Rôle |
| --- | --- | --- |
| `docs/reference/01-Plans/` | 5 ملفات | خطط Click26 ‏v9/v10/v10.1 (PDF/Word) / Plans Click26 |
| `docs/reference/02-Brand/` | 15 ملفاً | هوية: شعار، خطوط+تراخيص OFL، `Guide.md`، `c26.tokens.json`، معاينة `C26-UI.html` / Identité : logo, polices+OFL, guide, aperçu |
| `docs/reference/03-Spec/` | 3 ملفات | مواصفات تقنية وتجارية / Spécifications |
| `docs/reference/04-Audit/` | 4 ملفات | تدقيق وتسعير وتبعيات / Audit |
| `docs/reference/05-Reference/` | 198 ملفاً | **الكود المرجعي** (عميل + خوادم مشتركة) / **Code de référence** |
| `docs/reference/06-Tests/` | 76 ملفاً | اختبارات مرجعية / Tests de référence |
| `docs/reference/07-Inventory/` | 3 CSV | `Origins.csv` (مسار git ← أرشيف + SHA256)، `Imports.csv` (قرارات الاستيراد)، `Packages.csv` (تراخيص التبعيات من القفل) |

- جذر التصميم داخل المرجع: `docs/reference/05-Reference/client/src/` (‏`design/`، ‏`design/editorial/`،
  `design/ui/`، ‏`components/icons/ayrovi/`). / Racine design : `05-Reference/client/src/`.
- `docs/reference/START.html` فهرس محلي للمرجع (يربط `C26-UI.html` بوصفه «معاينة الواجهة والأيقونات») —
  أداة تنقّل، ليست أساس تصميم. / Index local de navigation, pas une base de conception.

## أ) الخط الرسمي / Polices officielles

**يوجد خط أصلي في المرجع، بتراخيص OFL مرافقة لكل ملف.** / **Il existe une police originale dans la référence, avec licences OFL jointes.**

- عميل الويب / Client web — `docs/reference/02-Brand/client/public/fonts/editorial/`:
  - `noto-sans-arabic.woff2` + `noto-sans-arabic-OFL.txt`
  - `zalando-sans.woff2` + `zalando-sans-OFL.txt`
- تطبيق الهاتف / Application mobile — `docs/reference/02-Brand/apps/mobile/assets/fonts/`:
  - `NotoSansArabic-Regular.ttf`، `NotoSansArabic-Bold.ttf` (+ `NotoSansArabic-OFL.txt`)
  - `ZalandoSans-Regular.ttf`، `ZalandoSans-SemiBold.ttf`، `ZalandoSans-Bold.ttf` (+ `ZalandoSans-OFL.txt`)
- الترخيص / Licence : SIL Open Font License 1.1 (رأس ملف Noto: «Copyright 2022 The Noto Project Authors»).
- الربط الفعلي / Branchement réel :
  - `@font-face` في `design/editorial/tokens.generated.css` (أسطر 2–3): ‏"Zalando Sans" متغيّر 200–900
    وعرض 75–125%، ‏"Noto Sans Arabic" متغيّر 100–900، من `/fonts/editorial/*.woff2` مع `font-display: swap`.
  - `design/editorial/identity.json` قسم `fonts[]`: الدور `latin-ui-and-numbers` لـ Zalando و`arabic-ui` لـ Noto،
    مع مسار الترخيص وبصمة SHA256 لكل ملف.
  - `02-Brand/Guide.md`: ‏WOFF2 محلي للويب وTTF للهاتف «لا تُسقط إشعارات التراخيص»؛ أوزان الهاتف لا تطابق
    كل الأوزان المتغيّرة ويجب اختبار التعيين.
- **خارج المرجع (تُسمّى كما هي، لا تُخلط بالمرجع)** / **Hors référence (nommée telle quelle)** :
  `apps/storefront/public/noto-sans-arabic.woff2` + `noto-sans-arabic-OFL.txt` و`zalando-sans.woff2` +
  `zalando-sans-OFL.txt` — نسخ مطابقة بايتاً بايتاً (تحقق MD5) لملفي المرجع، موجودة أصلاً في واجهة Click26.
  / Copies octets-identiques des fichiers de la référence, déjà présentes dans le storefront Click26 ;
  inventoriées séparément, hors `docs/reference/`.

## ب) الأيقونات / Icônes

**النظام الأصلي: ‏`design/editorial/` هو مصدر الحقيقة، و`components/icons/ayrovi/` طبقة توافق فقط.**

- `docs/reference/05-Reference/client/src/design/editorial/glyphs.json` — ‏**99 رسماً** (SVG shapes كبيانات JSON
  مع علم `mirrorRtl` لكل رسم). لا ملفات خط أيقونات: الرسوم بيانات SVG لا خط. / 99 glyphes en données SVG JSON,
  aucune police d'icônes.
- `design/editorial/identity.json` — هندسة الأيقونات (`iconGrid: 24`، ‏`iconStroke: 1.5`، ‏`controlRadius`…)
  ضمن هوية «ZAYROVI A — Official Identity» (إصدار 4.2.0).
- `design/editorial/Icon.tsx` — عارض `EditorialIcon`: هندسة محلية ثابتة فقط، انعكاس RTL بـ transform عند
  `mirrorRtl markedly` مع سياق اتجاه.
- `design/editorial/IconDirection.tsx` — سياق اتجاه (`ltr`/`rtl`) من اللغة.
- `design/editorial/CustomerIdentity.tsx` — غلاف الواجهة: لغة+اتجاه+`customerTheme`.
- `design/editorial/icon-exceptions.json` — الاستثناءات الموثّقة الوحيدة على SVG الخام: العارض نفسه،
  تصوّر `VoiceLevel` الصوتي، شاشة تحميل العلامة في `main.tsx`؛ وحدة العلامات `design/BrandIcon.tsx`.
- `design/editorial/index.ts` — حدّ الهوية: «presentation only, no API or commerce dependencies».

طبقة التوافق / Couche de compatibilité — `docs/reference/05-Reference/client/src/components/icons/ayrovi/`:

- `AyroviIcon.tsx` — مصنع `createAyroviIcon(name)` يغلّف `EditorialIcon`؛ تعليقه: «Compatibility API only.
  No legacy renderer, geometry, or optional family remains.» لا رسوم خاصة به.
- `catalog.tsx` — ‏99 تصديراً مسمّى (`AyroviMenu`، `AyroviBack`…) كلها من المصنع نفسه؛ تعليقه: «Geometry lives
  only in editorial/glyphs.json».
- `index.ts` — إعادة تصدير فقط.

علامات خارجية / Marques tierces :

- `design/BrandIcon.tsx` — علامات الطرف الثالث من `react-icons` (`FcGoogle`؛ و`FaApple, FaFacebookF,
  FaInstagram, FaTiktok, FaWhatsapp` من `fa6`) — موثّقة في `icon-exceptions.json` تحت `brandImports`،
  ومفصولة صراحة عن عائلة أيقونات الواجهة. لم يُعثر على أي مستورِد له في عيّنة العميل المؤرشفة (بحث grep ‏`.ts/.tsx`).
- `design/zMark.ts` — شعار Z الرسمي كمسار متجه واحد (1686.9×1000)؛ اللون من رموز الثيم عند الاستعمال؛
  نسخة مطابقة في تطبيق الهاتف يتحقق منها اختبار.

ما هو مفقود / Ce qui manque :

- **وحدة `QatafoIcons`: غير موجود في المرجع.** لا يوجد أي ملف أو مجلد بهذا الاسم في `docs/reference/` كاملاً،
  رغم أن **35 ملفاً** في عيّنة العميل تستورد منه (مثلاً إغلاق `Modal`، أسهم `AppHeader`، ‏`Loader2` في `Spinner`،
  كاميرا `LensCamera`). العيّنة المؤرشفة ناقصة بهذا المقدار؛ محتواها غير قابل للجرد.
  / Module absent de l'archive bien qu'importé par 35 fichiers ; l'échantillon archivé est incomplet sur ce point.
- **معاينة مساعد (مستبعدة كأساس، حسب حوكمة المؤسس):** `docs/reference/02-Brand/C26-UI.html` — صفحة HTML
  للمعاينة/التجربة المحلية يربطها `START.html` ودليل المرجع؛ و`Guide.md` يقرر: «لا تُعامل صورة التجربة في HTML
  كصورة متجر معتمدة». وبالمثل `docs/prototypes/Club.html` خارج المرجع. / Aperçu HTML de l'assistant,
  explicitement écarté comme base.

## ج) المسافات والرموز / Espacements et jetons (tokens)

| الملف / Fichier | ماذا يحدّد فعلاً / Ce qu'il définit réellement |
| --- | --- |
| `design/editorial/identity.json` | **مصدر الحقيقة للواجهة**: ألوان فاتح/داكن (canvas ‏`#FFFFFF`، ink ‏`#0A0A0A`، action بنفسجي ‏`#571EF6`)، هندسة (نصف أقطار 999/12/16/32/0، لمس أدنى 44، تحكم 48، محتوى 1280)، سلم مسافات `[4,8,12,16,24,32,48,64,96]`، سلم خط (12–40)، حركة (120/180/0)، طباعة (أوزان 500/650/700/600، أسطر 1.4/1.55/1.18/1.42)، خطوط+تراخيص+SHA256، حصة البنفسجي≈3% / Source de vérité client : couleurs, géométrie, échelle d'espacement, typographie, mouvement |
| `design/editorial/tokens.generated.css` (77 سطراً) | **مولّد** من `identity.json` (ترويسته: «edit identity.json, not this file»): ‏`@font-face`×2 + متغيرات `--ay-e-*` (فاتح، وداكن عبر `[data-tone="dark"]`) + قواعد `html/body/placeholder/.ay-number` / Généré depuis identity.json : polices + variables |
| `design/editorial/primitives.css` (57 سطراً) | جلد مكوّنات محصور بـ `[data-ay-design="editorial"]`: ‏`.ay-e-display/-label/-caption/-number`، ‏`.ay-e-button` (+ثانوي/معطّل)، ‏`.ay-e-input`، تركيز مرئي، ‏`.ay-e-card/-rule/-marker/-error`، دعم `prefers-reduced-motion` و`forced-colors`. بلا إعادة ضبط عام / Peau de composants scopée, sans reset global |
| `design/editorial/content.css` (4 أسطر) | أداتان: ‏`.ay-readable` و`.ay-readable-label` — منع تقصير النص لمطابقة بطاقة / Utilitaires anti-troncature de texte |
| `design/editorial/customer.css` (61 سطراً) | تركيبات شاشات داخل `.ay-customer-root` (أسطر عربية/اتجاه، حقول، أسعار) + كتل `editorial-hero__*` و`lens-feature__*` و`lens-home__*` ومساعد — تستهلك متغيرات `--ayrovi-*` / Compositions d'écran consommant les variables injectées |
| `design/editorial/customerTheme.ts` | محوّل توافق: يحوّل `identity.json` إلى متغيرات `--ayrovi-*` مضمّنة لكل لغة (ar/fr بنفس الخط). عقده المعلن: الـCMS يملك المحتوى والترتيب، وعقد التحرير يملك ألوان/خط/هندسة الواجهة / Adaptateur identité → variables CSS par locale |
| `design/tokens.css` (612 سطراً) | **طبقة توافق قديمة v1.1** لشاشات خارج `CustomerIdentity` (الإدارة أساساً): مسح البادئات `--admin-*` ‏267، `--ayrovi-*` ‏99، `--text-*` ‏58، `--color-*` ‏27… أسماء Tailwind ‏`@theme` وتعليقات ميثاق (مقياس محايد واحد، بنفسجي للفعل فقط، حركة 140/200/320 — **مقياس حركة ثانٍ يختلف عن identity.json**) / Couche legacy admin, avec une seconde échelle de mouvement |
| `02-Brand/c26.tokens.json` | رموز هوية Click26 (أزرق `#1B77F2`/`#1455B2`، حبر `#18314B`، نفس الهندسة والأسماء الخطية) — **لوحة مختلفة عن بنفسجي ZAYROVI**؛ تعايش المصدريْن قرار مؤسس (§و) / Palette Click26 bleue, distincte du violet éditorial |

## د) البطاقات والمكوّنات / Cartes et composants UI

`design/ui/` — ثلاثة عشر ملفاً، يعيد `index.ts` تصديرها من نقطة واحدة (`Button` من `../Button`):

| المكوّن / Composant | الدور والاستخدام / Rôle et usage |
| --- | --- |
| `Card.tsx` | سطح + حدّ + نصف قطر بطاقة؛ `accent` يضيف مسطّرة هوية بنفسجية 3px (الطريقة الوحيدة لحمل العلامة) / Surface + bordure, variante accent |
| `Badge.tsx` | شارات محايدة/داكنة/نجاح/خطر/على-داكن؛ قاعدة الميثاق: شارة بلا بنفسجي مملوء أبداً / Badges, jamais de pastille violette pleine |
| `StatusBadge.tsx` | خريطة حالات طلب/دفع ← متغير Badge (مدفوع/مؤكد/قيد… بلا بنفسجي) / Statuts commande/paiement |
| `Price.tsx` | عرض مبالغ TND القانوني: تنسيق `fr-TN`، عملة «DT»، أرقام جدولية، ‏`<bdi dir=ltr>`، سعر أصلي مشطوب اختياري / Montants TND canoniques |
| `Field.tsx` | ‏`Field/Input/Select/Textarea` + `fieldErrorClass`: حد أدنى للمس 44px، تركيز مرئي دائماً، سهم `Select` كـ data-URI مضمّن / Champs standards, focus visible |
| `Modal.tsx` | حوار مركزي: Escape + نقرة خلفية + تركيز أولي + قفل تمرير؛ أيقونة الإغلاق من `QatafoIcons` (الغائب) / Dialogue, dépend du module absent |
| `ManualAuthInput.tsx` | سياسة منع الملء التلقائي المبكر: قراءة-فقط حتى تفاعل صريح — **سلوك تشغيلي داخل مكوّن واجهة** / Politique anti-remplissage automatique |
| `EmptyState.tsx` | مفردات «فارغ/خطأ» الوحيدة: أيقونة بقرص، عنوان، نص، إجراء / États vide/erreur |
| `SectionHeader.tsx` | إيقاع قسم: eyebrow + عنوان + عنوان فرعي (يستوردون `Badge` دون استعماله في المتن) / En-tête de section |
| `Container.tsx` | حاوية محتوى 75rem (و56rem ضيّقة) بحواف 16/24/32 / Conteneur de contenu |
| `Skeleton.tsx` | تحميل نابض + `Spinner` بأيقونة `Loader2` من `QatafoIcons` (الغائب) / Chargement |
| `Toast.tsx` | إشعار قصير (نجاح/خطر/معلومة)؛ الإغلاق التلقائي على المستدعي / Notification éphémère |

في جذر `design/` أيضاً: ‏`Button.tsx` (متغيرات primary/secondary/ghost/cta؛ الأساسي كبسولة وفق DS v3.1)،
‏`AppHeader.tsx` (ترويسة مشتركة واعية باللغة، أسهم من `QatafoIcons`)، ‏`BrandIcon.tsx` (§ب)، ‏`zMark.ts` (§ب).
روابط الاستعمال الغالبة: أصناف Tailwind على رموز `tokens.css`، أو جلد `primitives.css`، أو متغيرات
`customerTheme.ts` — اعتماداً على سطح الواجهة (إدارة/واجهة قديمة/واجهة عميل).
/ Au niveau `design/` : `Button`, `AppHeader`, `BrandIcon`, `zMark`. Les composants consomment
les jetons selon la surface (admin, ancien client, client éditorial).

## هـ) التفاعلات: Hero وSocial وLens / Interactions : Hero, Social, Lens

### Hero — عرض + تشغيل / affichage + opérationnel

- **عرض عميل**: `client/src/components/HeroCarousel.tsx` — يجلب `/api/public/hero-slides` و`/api/public/hero-carousel-settings`؛
  حقول ثنائية اللغة (`title`/`titleAr`…)؛ روابط آمنة عبر `safePublicHref`؛ بلا بطاقة منشورة أو بإعداد معطّل لا يُعرض شيء.
- **جلد بصري**: كتل `editorial-hero__*` في `design/editorial/customer.css`.
- **عقد مشترك**: `docs/reference/05-Reference/shared/heroDestinations.ts` — أنواع وجهات مغلقة مربوطة بمسارات Ayrovi
  (`/promotions`، `/catalog?arrivalId=`، `/product/`، `/news`، `/stories`، `/lens`، `/aywebs`، `/assistant`، خارجي).
- **إدارة (تشغيلي)**: `client/src/admin/HeroSettingsPanel.tsx`، `HeroSlidesManagePage.tsx`.
- **خادم (تشغيلي)**: `src/services/heroSlideDrafts.ts` (مسودات ← نشر بمعاملة واحدة)، `heroImageStore.ts`، `heroPalette.ts`.

### Lens — محرّك كامل لا مجرد عرض / un moteur complet, pas un simple affichage

- **كتلة عرض**: `client/src/components/LensFeature.tsx` — قسم تحريري يُغذّى من `/api/public/lens-hero` (إيقاع مستوحى
  من Zalando.fr صراحة في تعليقه؛ نص/وسائط من CMS، لا شيء مثبّت).
- **عميل تفاعلي**: `client/src/ayrovix/components/` — ‏`LensCamera` (التقاط بكاميرا الخلفية مع احتياط منتقي ملفات)،
  `LensUpload`، ‏`InteractiveLensResults` (+`lens-results.css`)، `LensHistory`، `LensHelp`، `LensLauncher`،
  `LensNavigation`، `LiveCamera`، `MerchantRating`، خطّافات `useLensFavorites`/`useLensResultsSheet`، `lens-camera.css`.
- **خدمات عميل**: `client/src/ayrovix/services/lensApi.ts` (العميل يرسل المدخل الخام فقط؛ مفتاح الذكاء عند الخادم)،
  `lensStream.ts` (تحليل SSE)، `lensSelectionGeometry.ts`.
- **خادم (تشغيلي بالكامل)**: `src/ayrovix/services/lensEngine.ts` (تنسيق وحيد: رؤية + بحث بصري + OCR + باركود؛
  وُحّد بعد تدقيق 2026-09-25)، `lensPipeline.ts`، `lensSignals.ts`، `lensRecognitionCache.ts`، `lensCache.ts`،
  `lensDeadline.ts` (+اختبار)، `lensLiveStock.ts`، `lensPerformanceTrace.ts`، `lensStreamClient.test.ts`؛
  و`src/services/lensMedia.ts`.
- **إدارة**: `client/src/admin/LensSectionPage.tsx` — «مصدر الحقيقة الوحيد لقسم LENS» (تحرير ← معاينة ← حفظ).

### Social — تبويب كامل وتحرير إداري / onglet complet et édition admin

- **عرض وسلوك عميل**: `client/src/social/StoryTab.tsx` (منشورات/ريلز/قصص/تعليقات؛ تفاعلات مقيّدة بالمصادقة،
  الضيوف قراءة فقط) مع مكوّنات `client/src/social/components/` (`StoryCircles`، `StoryViewer`، `StoryFeed`،
  `CommentSheet`، `ReelsViewer`)، وقسم الرئيسية `client/src/components/StoriesShowcase.tsx` (يُدار من الإدارة).
- **خدمة عميل**: `client/src/social/storyService.ts` — «backend-ready»: محتوى عبر `/api/public`، تفاعلات
  (إعجاب/تعليق/مشاهدة/مشاركة) محفوظة خادمياً عبر `/api/public/social/*` بأخطاء صريحة وبلا نجاح محلي زائف؛
  ترويسات جلسة/CSRF؛ حالة مشاهدة محلية بالمفتاح `ayrovi_stories_seen_v1`.
- **إدارة (تشغيلي)**: `client/src/admin/SocialAdminPage.tsx` (تبويبات Publication/Reel/Story/Produits temporaires،
  CRUD عبر `adminApi`، رفع وسائط، تطبيع روابط عبر `shared/mediaLinks.ts` شاملاً تحويل روابط Cloudinary أو رفضها)،
  `client/src/admin/StoriesStudio.tsx`.
- **أيقونات العلامات الاجتماعية**: وحدة `BrandIcon` (§ب) موجودة دون أي مستورِد في العيّنة.

## و) الفروقات المقترحة عند النقل إلى Click26 — مقترح فقط، لا تنفيذ / Écarts proposés — proposition uniquement

1. **الهوية**: أسماء ZAYROVI/Ayrovi، شعار `zMark`، منظومة البنفسجي `#571EF6`، تسمية «ZAYROVI A» في
   `identity.json` — كلها قرارات هوية Ayrovi. في المرجع نفسِه تعايش لوحة Click26 زرقاء
   (`02-Brand/c26.tokens.json`) مع لوحة ZAYROVI البنفسجية: الاختيار والتوحيد قرار مؤسس، لا يُورث صامتاً.
   / L'identité (noms, emblème, violet) se décide pour Click26 ; deux palettes coexistent dans la référence.
2. **العربية/الفرنسية وRTL/LTR**: المرجع يحمل منظومة لغة كاملة (`LocaleContext`، انعكاس أيقونات `mirrorRtl`،
   قواعد `:lang(ar)`، تنسيق `fr-TN`). النقل يعيد التعبير عنها بعقود Click26 للتدويل والاتجاه،
   ولا يستورد أشكال إعداد Ayrovi (`config/interfaceConfig`، ‏`PublicInterfaceConfig`).
   / Ré-exprimer la localisation dans les contrats Click26, sans importer les formes de configuration Ayrovi.
3. **منع استيراد مسارات/بيانات Ayrovi**: مسارات مثل `/api/public/hero-slides` و`/lens` و`/promotions` و`/aywebs`،
   جدول `heroDestinations`، أشكال حمولات CMS، وقيم `identity.json`/`glyphs.json` كبيانات — كلها تحتاج
   قرار تبنٍّ صريحاً وإعادة توجيه إلى وحدات Click26. / Aucun chemin ni donnée Ayrovi importé sans décision explicite.
4. **منع الأسرار وقواعد التشغيل**: أنماط `adminApi` والجلسة/CSRF، نقاط SSE، مسارات الرفع وتطبيع الوسائط
   (`mediaLinks`) مستبعدة افتراضياً؛ أي تبنٍّ يحتاج مراجعة أمنية منفصلة. / Aucun secret ni câblage opérationnel
   adopté par défaut ; revue de sécurité séparée requise.
5. **قواعد تشغيل قديمة**: سياسة `ManualAuthInput` المضادة للملء، وجهات Hero المغلقة، تنسيق محرك Lens وتخزينه،
   نموذج حفظ تفاعلات Social، سياسة `icon-exceptions` (أيقونات تحريرية فقط)، وطبقة `tokens.css` القديمة
   للإدارة مقابل نطاق العميل التحريري، ومقياسا الحركة (120/180 مقابل 140/200/320) — كلها قرارات إعادة اعتماد،
   لا ترحيل ضمني. / Les règles d'exploitation historiques exigent une ré-adoption explicite.
6. **الوسائط**: معالجة وسائط Hero/Lens/Story (`heroImageStore`، `lensMedia`، تحويل روابط Cloudinary) ملكية
   ومعالجة منفصلتان عن التخطيط البصري؛ قرار مستقل. / Le traitement des médias est une décision distincte.
7. **الوحدة الغائبة**: أي نقل يعتمد على `QatafoIcons` الغائب يحتاج قرار استبدال (رسوم تحريرية موجودة للمفاهيم
   نفسها: إغلاق، أسهم، محمّل…) بدل افتراض محتوى غير موجود. / Le module absent exige une décision de remplacement.

## ز) الحقوق / Droits

| المستند / Document | أين / Où | ما يثبته / Ce qu'il établit |
| --- | --- | --- |
| رخصتا SIL OFL 1.1 للخطوط (×4 في المرجع: ملفان للعميل وملفان للهاتف) | `docs/reference/02-Brand/client/public/fonts/editorial/*-OFL.txt` و`docs/reference/02-Brand/apps/mobile/assets/fonts/*-OFL.txt` | حق استعمال الخطوط بشروط OFL مع بقاء الإشعارات / Usage des polices sous OFL, notices à conserver |
| نسختا OFL في الواجهة | `apps/storefront/public/*-OFL.txt` | نفس ترخيص الخطوط للنسخ الموجودة في Click26 / Même licence pour les copies storefront |
| `07-Inventory/Packages.csv` | `docs/reference/07-Inventory/Packages.csv` | تراخيص تبعيات القفل الأصلي (منها MIT لأمثلة مثل `clsx`) — مستوى تبعيات فقط / Licences des dépendances du lock d'origine |
| `02-Brand/Guide.md` + `docs/reference/README.md` | داخل المرجع | `Guide.md`: «احتفظ بالرسوم العامة بعد مراجعة الحقوق»؛ وREADME: لا إنتاج قبل «مراجعة الحقوق والخصوصية والأمن» / Révision des droits explicitement requise avant production |

- **غير موجود في المرجع**: أي رخصة (LICENSE/COPYING/NOTICE) تغطي كود المرجع أو CSS أو رسوم `glyphs.json`
  أو مسار `zMark` أو أصول العلامة. لا توجد رخصة في جذر المستودع أيضاً.
  / Aucune licence couvrant le code, les CSS, les glyphs ou l'emblème dans l'arbre.
- **يبقى غير محسوم**: حق إعادة استعمال كود وأصول تصميم المرجع **غير موثّق في الشجرة** — ‏**B-06 يبقى مفتوحاً**.
  لا يُعلَن أي حق لم توثّقه الملفات أعلاه. / Le droit de réutilisation du code et des actifs reste non documenté ;
  B-06 reste ouvert. Aucun droit n'est déclaré au-delà des documents ci-dessus.

## غيابات صريحة / Absences explicites

- وحدة `QatafoIcons` — **غير موجود في المرجع** (35 مستورِداً، ملف واحد غائب). / Module absent malgré 35 importateurs.
- نموذج HTML مستقل لسيناريو Checkout تجريبي — **غير موجود في المرجع** بهذا الشكل؛ الموجود الوحيد مرتبط بالدفع
  هو اختبار مرجعي `docs/reference/06-Tests/tests/shop-checkout-screen.test.tsx`. / Aucun prototype HTML autonome
  de checkout ; seul un test de référence existe.
- رخصة كود/تصميم — **غير موجود في المرجع** (انظر §ز). / Aucune licence de code/design.
- ملفات خط أيقونات — **غير موجود في المرجع**؛ الرسوم بيانات SVG في `glyphs.json`. / Aucun fichier de police d'icônes.

## نقطة التوقف / Point d'arrêt

هذا الجرد ينتهي هنا. **لا أي نموذج قبل قرار المؤسس الصريح على النطاق والإذن**، ولا نقل لأي ملف مرجعي،
ولا تعديل على المرجع. / Cet inventaire s'arrête ici. **Aucune maquette avant la décision explicite du fondateur
sur le périmètre et l'autorisation**, aucune copie depuis la référence, aucune modification de la référence.
