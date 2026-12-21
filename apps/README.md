# التطبيقات المستهدفة

مجلدات التطبيقات تمثل مشاريع كود؛ لا يلزم أن يساوي عددها عدد مجموعات النشر. وفق SAD V1.1، تطبيقا `client-web` و`client-mobile` ينتميان إلى مجموعة نشر Client Domain (SYS-01) واحدة، مع حزمة ويب Edge/CDN منفصلة عن حزم متاجر Android/iOS. مجموعات النشر الخمس المستهدفة: Client Domain، Seller، WMS، Point & Transport، وHQ.

هذه ملفات Scaffold توثيقية فقط؛ لا تطبيق جديد معلن كمنفذ إنتاجياً. يبقى `apps/storefront/` كما هو إلى أن تُعتمد خطة انتقال واختبارات. يبقى `apps/api/` وWalking Skeleton في موضعهما مرجعاً `DEMO_ONLY`، من دون نقل أو كسر البناء: [مصدر API الحالي](api/)، [شرح Walking Skeleton](../docs/architecture/Walking-Skeleton.md)، و[فهرس المقارنة](../docs/archive/walking-skeleton/README.md).
