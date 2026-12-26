# تراخيص الأصول — واجهة الحريف

كل أصل مستعمل في `apps/storefront` مذكور هنا مع ترخيصه. لا يُضاف أصل بلا سطر في هذا الملف.

| الأصل | الملف | الترخيص |
|---|---|---|
شعار المنصة («26» أزرق على أبيض) | `public/logo.jpg` + `public/favicon.png` | أصل قدّمه المؤسّس في 2026-12-26 (النسخة المعكوسة) وحلّ محل أيقونة السهم في الموقع الكامل بقراره في نفس اليوم — قُصّ على الـ squircle (1024×1024) وأُعيد توليده بلون أزرق صافي `#0342FF` من قناع الأرقام، ويُستعمل في الـ Header وبدائل صور المنتجات الفارغة؛ الـ favicon مشتق منه (512×512 بخلفية شفافة) |
نسخة شفافة من الشعار (أرقام برك) للـ Splash والشريط | `public/splash-logo.png` | من نفس الأصل أعلاه (512×512): الأرقام الزرقاء وحدها على شفافية — القرص الأزرق متاع الـ Splash (`--logo-blue` = `#0342ff`، لون الشعار الجديد) يذوب فيها، والشريط السفلي يستعمل نفس الملف (أسود في الراحة بالفلتر، أزرق وقت النشاط) |
الخط اللاتيني الرسمي المشترك (متغيّر 200–900) | `public/fonts/zayrovi-extracted-sans.woff2` | SIL Open Font License 1.1 — `public/fonts/zayrovi-extracted-OFL.txt` + `public/fonts/zayrovi-extracted-NOTICE.txt` (مشتق من Zalando Sans Project؛ «Zalando» اسم محفوظ، فالاسم المشتق هو **Zayrovi Extracted Sans**). نفس ملف ZAYROVI بالبايت — تحقق SHA-256 ‏`9d72f105…` من `ayrovi_beta1` ‏(2026-12-26)؛ كان يُسمّى `C26 Sans` قبلها بنفس الملف |
الخط العربي Noto Sans Arabic | `public/fonts/noto-sans-arabic.woff2` | SIL Open Font License 1.1 — `public/fonts/noto-sans-arabic-OFL.txt` |
أيقونات الشريط (outline) | `lib/nav-icons.ts` | MIT — Ionicons 7.4.0, Copyright (c) 2015-present Ionic (https://ionic.io). المسارات منقولة كما هي من `dist/svg/*-outline.svg` — **باستثناء `categories`** |
أيقونة الفئات (`categories`) | `lib/nav-icons.ts` | هندسة المشروع — مرسومة على شبكة 24 بسماكة 1.5، متتبّعة الشكل من مرجع قدّمه المؤسّس في 2026-12-26 (`Screenshot_20261226_013733.jpg`) |
عائلة الأيقونات الداخلية (112) | `lib/icons.ts` | هندسة المشروع — مسارات على شبكة 24، سماكة 1.5 |

## ملاحظات
- **لا يُعاد تسمية** ملف الخط من الداخل؛ الاسم في CSS فقط.
- أيقونات Ionicons تُرسم بـ `strokeWidth: 32` على شبكة `512` — أي **1.5** بالضبط على شبكة `24`، نفس عقد التصميم.
