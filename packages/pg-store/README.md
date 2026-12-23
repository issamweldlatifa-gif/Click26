# PG Store · أدوات PostgreSQL المشتركة

أدوات صغيرة فوق `pg` في ملف واحد، [index.mjs](index.mjs)، بلا `package.json`: المستهلكون يستوردونها بمسار نسبي (`../../../packages/pg-store/index.mjs`). موجودة لخدمة مسار الدفع التجريبي في PostgreSQL فقط، موش للخدمات المرجعية في الذاكرة.

## المحتوى

|الدالة|الدور|
|---|---|
|`createPool(connectionString)`|pool باتصال يملكه الخادم؛ غياب الرابط خطأ|
|`transaction(pool, fn)`|`BEGIN`/`COMMIT`، و`ROLLBACK` عند أي خطأ|
|`migrate(pool, schema, migrations)`|ترحيلات مرحّمة ومرتبة بـ SHA-256 لكل ملف، قفل advisory، ورفض أي ترحيل مجهول أو checksum مختلف|
|`fingerprint(value)`|بصمة JSON قانونية (مفاتيح مرتبة) بـ SHA-256|
|`requireId` / `requireMinor`|تحققات صارمة للمعرفات المعتمة والمبالغ بالملّيمات|
|`idempotent(...)`|تسجيل idempotency داخل نفس الترانزاكسيون، مع رفض إعادة استعمال المفتاح بحمولة مختلفة|

أسماء المخططات مجموعة مغلقة (`commerce` و`fin_ledger`) ولا تُؤخذ من الإعدادات. حزمة `pg` مصرّح بها في `package.json` الجذري.

## الحدود

- المستهلكون: `services/commerce-orders` و`services/fin-ledger` (مسار PostgreSQL التجريبي) و`tests/postgres`.
- حدود التجربة الكاملة في [اختبارات PostgreSQL](../../tests/postgres/README.md): مفاتيح اختبار فقط، وHOLD قائم، ولا اتصال بالمسار الإنتاجي.
