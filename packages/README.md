# الحزم المشتركة

عقود وأدوات مشتركة فقط؛ لا تُنقل هنا ملكية مجال أو منطق خدمة خاص بلا ADR واختبار.

|المسار|الحالة|
|---|---|
|[`api-contracts/`](api-contracts/README.md)|عقود منطقية v1 مع JSON Schema واختبارات Rejeu (Sprint 0)؛ لا تختار API transport أو broker أو مزود تخزين|
|[`checkout/`](checkout/README.md)|حساب تسبقة تجريبي حقيقي (`preview`) مستعمل في محاكاة المتجر؛ معاينة فقط، الأسعار الحقيقية من سعر موقّع|
|[`shared-utils/`](shared-utils/README.md)|توقيع Ed25519 وأختام HMAC لتجربة دفع PostgreSQL؛ تثبت استعمال مفتاح ولا تثبت هوية حامله|
|[`pg-store/`](pg-store/README.md)|أدوات pool وترحيلات وidempotency فوق `pg`، لمسار PostgreSQL التجريبي فقط، بلا `package.json`|
|[`ui-kit/`](ui-kit/README.md)|وجهة مكونات واجهة مشتركة؛ وصفية فقط، لا بناء بصري قبل اعتماد نموذج مرجعي|

تفاصيل كل حزمة في README الخاص بها. حدود تجربة PostgreSQL موثقة في [`tests/postgres`](../tests/postgres/README.md).
