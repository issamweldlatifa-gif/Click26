# Storefront · محاكاة التسبقة والكتالوج

واجهة Next.js/React واحدة الصفحة ([app/page.tsx](app/page.tsx)) تجرّب حساب التسبقة تفاعلياً:

- تبديل عربي/فرنسي (`dir=rtl/ltr`)، اختيار طرد ثانٍ، وتعريفة تسبقة 5–8 د.ت لكل طرد من أزرار.
- الحساب من حزمة [`@c26/checkout`](../../packages/checkout/index.mjs) (`preview`): الإجمالي، «تخلّص اليوم»، والباقي عند التسليم.
- خطوط ذاتية الاستضافة في `app/styles.css` (Zalando Sans وNoto Sans Arabic، نصوص الترخيص OFL في `public/`)، و`robots: noindex` في [app/layout.tsx](app/layout.tsx).

## الكتالوج

[app/products/page.tsx](app/products/page.tsx) و[app/products/[slug]/page.tsx](app/products/[slug]/page.tsx)
صفحتان على السيرفر (`dynamic = "force-dynamic"`) تقران `GET /api/catalog/products` و`…/:slug` عبر
[lib/catalog.ts](lib/catalog.ts). المتصفح ما يعملش حتى نداء للـAPI: الطلب يخرج من عملية المتجر، فالـAPI يبقى
على شبكة خاصة وبلا CORS. الثمن يبقى بالمليم في الـAPI ويُنسَّق للعرض هنا فقط (`formatMinor`).

- `CATALOG_API_URL` (متغيّر سيرفر فقط، غير `NEXT_PUBLIC_`) — الافتراضي `http://127.0.0.1:3001`.
- إذا الـAPI ما جاوبش، الصفحة تقولها بصراحة وتعرض السبب؛ ما تخترعش معطيات.
- `pnpm --filter @c26/api dev` يشغّل الـAPI محلياً (بلا قاعدة بيانات يرجع لخمسة منتجات تجريبية في الذاكرة).

## الحدود

صفحة المحاكاة (`/`) محلية خالصة: حالة الصفحة في المتصفح، لا طلب، لا دفع، لا نداء شبكة. صفحات الكتالوج
تقرأ فقط من كتالوجنا العام — لا حساب، لا سلة، لا دفع، ولا أي نداء من المتصفح. الواجهة نفسها تقول هذا للمستعمل. أي عمل بصري إنتاجي يمر ببوابة اعتماد نموذج المؤسس وفق [Governance](../../docs/Governance.md)، وهذا النموذج الحالي مرجع تجربة لا تصميم معتمد للمنتج.

التشغيل المحلي من الجذر: `pnpm dev` (المتجر على `http://localhost:3000`).
