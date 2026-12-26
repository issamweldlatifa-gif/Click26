# تراخيص الأصول — واجهة الحريف

كل أصل مستعمل في `apps/storefront` مذكور هنا مع ترخيصه. لا يُضاف أصل بلا سطر في هذا الملف.

| الأصل | الملف | الترخيص |
|---|---|---|
الخط اللاتيني (متغيّر 200–900) | `public/fonts/c26-sans.woff2` | SIL Open Font License 1.1 — `public/fonts/c26-sans-OFL.txt` (مشتق من Zalando Sans Project؛ «Zalando» اسم محفوظ، ولا يُستعمل في أسماء الواجهة) |
الخط العربي Noto Sans Arabic | `public/fonts/noto-sans-arabic.woff2` | SIL Open Font License 1.1 — `public/fonts/noto-sans-arabic-OFL.txt` |
أيقونات الشريط (outline) | `lib/nav-icons.ts` | MIT — Ionicons 7.4.0, Copyright (c) 2015-present Ionic (https://ionic.io). المسارات منقولة كما هي من `dist/svg/*-outline.svg` |
عائلة الأيقونات الداخلية (112) | `lib/icons.ts` | هندسة المشروع — مسارات على شبكة 24، سماكة 1.5 |

## ملاحظات
- **لا يُعاد تسمية** ملف الخط من الداخل؛ الاسم في CSS فقط.
- أيقونات Ionicons تُرسم بـ `strokeWidth: 32` على شبكة `512` — أي **1.5** بالضبط على شبكة `24`، نفس عقد التصميم.
