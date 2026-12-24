# PG Store · أدوات PostgreSQL المشتركة

أدوات صغيرة فوق `pg` في ملف واحد، [index.mjs](index.mjs). الحزمة مسمّاة `@c26/pg-store` (`private`، `type: module`، تصدير `.` إلى `./index.mjs`) واعتمادها الوحيد `pg`؛ المستهلكون يستوردونها بالاسم `@c26/pg-store`. موجودة لخدمة مسار الدفع التجريبي في PostgreSQL فقط، موش للخدمات المرجعية في الذاكرة.

## المحتوى

|الدالة|الدور|
|---|---|
|`createPool(connectionString)`|pool باتصال يملكه الخادم؛ غياب الرابط خطأ|
|`transaction(pool, fn)`|`BEGIN`/`COMMIT`، و`ROLLBACK` عند أي خطأ|
|`migrate(pool, schema, migrations)`|ترحيلات مرحّمة ومرتبة بـ SHA-256 لكل ملف، قفل advisory، ورفض أي ترحيل مجهول أو checksum مختلف|
|`fingerprint(value)`|بصمة JSON قانونية (مفاتيح مرتبة) بـ SHA-256|
|`requireId` / `requireMinor`|تحققات صارمة للمعرفات المعتمة والمبالغ بالملّيمات|
|`idempotent(...)`|تسجيل idempotency داخل نفس الترانزاكسيون، مع رفض إعادة استعمال المفتاح بحمولة مختلفة|

أسماء المخططات مجموعة مغلقة مُصدَّرة كثابت مجمّد `ALLOWED_SCHEMAS` (`commerce` و`fin_ledger` بالضبط) ولا تُؤخذ من الإعدادات أبداً. إضافة مخطط Core مستقبلاً تكون بتغيير مُراجَع في `ALLOWED_SCHEMAS` فقط (مع اختبار يثبت القائمة الجديدة)، لا من إعدادات أو مدخلات. اعتماد `pg` معلن في `package.json` هذه الحزمة، ويبقى في الجذر لاختبارات `tests/postgres` المباشرة.

## سكربت التطوير

[provision-dev-roles.mjs](provision-dev-roles.mjs) (`pnpm provision:dev-roles`) خطوة تطوير فقط: تنشئ الدور `c26_audit_app` بـ`NOLOGIN` وبلا كلمة سر ولا صلاحيات، لأن ترحيل `audit/002` يمنحه `USAGE` على التسلسل وPostgreSQL يرفض منحاً لدور غير موجود. idempotent، ترفض العمل بلا `C26_ALLOW_DEV_ROLE_SETUP=1` أو مع `NODE_ENV=production`، وما تصلحش كنموذج أدوار إنتاجي. أدوار قواعد الاختبار القابلة للإتلاف تُنشأ في [tests/postgres/provision.mjs](../../tests/postgres/provision.mjs).

## الحدود

- المستهلكون: `services/commerce-orders` و`services/fin-ledger` (مسار PostgreSQL التجريبي) و`tests/postgres`.
- حدود التجربة الكاملة في [اختبارات PostgreSQL](../../tests/postgres/README.md): مفاتيح اختبار فقط، وHOLD قائم، ولا اتصال بالمسار الإنتاجي.
