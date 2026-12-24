# API · نماذج التطوير المحلية

نقطة الدخول [src/main.ts](src/main.ts) (NestJS/TypeScript). في التشغيل الافتراضي لا تُحمّل وحدة الهوية التجريبية؛ يبقى المسار العام الأساسي `GET /api/health` بصيغة `demo`، ولا يوجد API تجاري أو مالي إنتاجي.

## الكتالوج (قراءة عامة)

- `GET /api/catalog/products?limit=&cursor=&q=` — صفحة منتجات `ACTIVE` فقط، الأحدث أولاً، ترقيم بمؤشر غير شفاف (keyset على `created_at` و`id`).
- `GET /api/catalog/products/:slug` — منتج واحد أو `404`.
- لا مصادقة: التصفّح بلا حساب. الشكل العام لا يُرجع `seller_ref` ولا `status`، والأسعار تبقى بالمليم (`amountMinor` + `currency`) بلا تنسيق أو إعادة حساب في الخادم.
- المصدر: `CATALOG_DATABASE_URL` (أو `COMMERCE_DATABASE_URL`) عبر مخطط `catalog`؛ بلا رابط قاعدة تُخدم خمسة منتجات تجريبية من الذاكرة كي يبقى التصفّح متاحاً. الكتابة (إنشاء منتج وتسعيره) ليست في هذه الوحدة.

## أعلام التجارب

- `/api/skeleton/orders`: يتطلب الشرطين معاً `NODE_ENV=development` و`C26_ENABLE_DEMO_SKELETON=1`.
- مسارات الهوية/Passkey/الأدوار/الاسترداد: تتطلب `NODE_ENV=development` و`C26_ENABLE_IDENTITY_EXPERIMENT=1`؛ وحدة الهوية لا تُحمّل في التشغيل الافتراضي ولا تقبل هذا العلم في بيئة إنتاج.
- كل تشغيل غير إنتاجي يربط `127.0.0.1`. `NODE_ENV=production` يربط واجهة الحاوية، لكنه لا يجعل التطبيق جاهزاً للنشر ولا يفعّل وحدات الهوية.
- `PORT` له الأولوية على `API_PORT`، والقيمة المحلية الافتراضية `3001`. القيم غير الصحيحة أو خارج المجال تُرفض عند البدء.

## حدود التجارب

Walking Skeleton والهوية والتدقيق يستخدمون الذاكرة محلياً افتراضياً. توجد محولات PostgreSQL وترحيلات واختبارات مستقلة للهوية والتدقيق والدفع الاصطناعي؛ وجودها لا يعني ربطاً إنتاجياً أو قاعدة دائمة مُدارة.

محول OTP في وحدة الهوية لا يرسل رسالة. رؤوس `x-demo-role` ليست مصادقة. لا تستخدم مستخدمين أو بيانات أو أموالاً حقيقية، ولا تعرض التجارب على الإنترنت. لا توجد حالياً مصادقة إنتاجية أو مزود SMS أو عقد ناقل أو تشغيل مالي.

## التشغيل والتحقق

```sh
corepack pnpm --filter @c26/api dev
NODE_ENV=development C26_ENABLE_DEMO_SKELETON=1 corepack pnpm --filter @c26/api dev
NODE_ENV=development C26_ENABLE_IDENTITY_EXPERIMENT=1 corepack pnpm --filter @c26/api dev
corepack pnpm --filter @c26/api build
corepack pnpm test
```

لا تشغّل أكثر من عملية API على المنفذ نفسه. الاختبارات المرجعية في `src/core/*.test.js` واختبارات الوحدات مذكورة من الجذر؛ بناء ناجح أو `GET /api/health` لا يثبت جاهزية نشر أو قبول رحلة.
