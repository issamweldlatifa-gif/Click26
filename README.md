# Click26 · Foundation P0
**[ابدأ هنا — الحالة والسؤال التالي](docs/START.md)**

[سجل القيادة والأولويات](docs/Governance.md)
[القرار المعماري المعتمد ADR-001](docs/architecture/ADR-001.md) · [مرجع المشروع](docs/reference/README.md)

واجهة تجريبية عربية وفرنسية لحساب التسبقة لكل طرد، وواجهة NestJS لفحص الحياة. لا بيانات حقيقية، لا دفع، ولا نشر إنتاجي. الأرشيف `docs/reference` خارج تطبيقات التشغيل.

## تشغيل محلي | Node 22 + pnpm 10.15.1

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm dev
```

- Storefront: http://localhost:3000
- API: http://localhost:3001/api/health (API_PORT locally, PORT on Render)
- `packages/checkout`: محاكاة بالمليم. مثال طردين 100 و60 د، 13 د الآن و147 د عند التسليم.
- `.github/workflows/ci.yml`: tests, build, reference checksums. `render.yaml`: two optional manual staging services. Review plans and costs before provisioning. No database or cloud credentials required for P0.

## المراجع

- [خطة التنفيذ والوحدات الـ26](docs/reference/03-Spec/01-Technology.md)
- [البحث والتجارة الاجتماعية](docs/reference/03-Spec/02-Discovery-Commerce.md)
- [الأسعار والحملات](docs/reference/03-Spec/03-Promotions.md)
- [الخطة 10.1](docs/reference/01-Plans/Click26-v10-1.pdf)
- [دليل الحزمة](docs/reference/README.md)

للمعاينة محلياً افتح `docs/reference/START.html`. أول مرحلة: واجهة عربية وفرنسية ببيانات تجريبية من الهيرو إلى البطاقة والسلة، دون دفع حقيقي. تُنشأ التطبيقات في apps والحزم في packages، ولا يُعدّل أرشيف المرجع.

## Customer journey · CJ-01

[رحلة أول شراء](docs/journeys/CJ-01.md) · [سجل نواقص البناء](docs/journeys/Gaps.md) · [خطة التحقق](docs/journeys/Validation.md)

[تقرير 02 · حفظ الشراء 24 ساعة وأولوية آخر قطعة](docs/journeys/CJ-02.md)

**[ابدأ هنا: رحلة مريم الشاملة ومتطلبات القبول](docs/journeys/Maryam.md)** · [سجل البناء](docs/journeys/Gaps.md)

[مدخل الرحلة CJ-00: من فيديو التاجر وGoogle والإشعارات إلى الوجهة الصحيحة](docs/journeys/CJ-00.md)

[خريطة خدمة مريم: المسؤوليات والسهولة والأدوات البديلة والتداخل الإعلاني](docs/journeys/Maryam-Service-Map.md)

[إقفال اكتشاف مريم · 11 شاشة، الأدلة وحواجز التشغيل](docs/journeys/Maryam-Closeout.md)

## رحلة البائع قبل التسجيل
[SJ-00: قيمة Click26](docs/journeys/seller/SJ-00.md) · [شروط الاختبار](docs/journeys/seller/Acceptance.md) · [حاسبة المقارنة](docs/journeys/seller/Seller-Economics.xlsx)

[محضر اعتماد SJ-00 · Express Checkout وMarketplace والخدمات الاختيارية](docs/journeys/seller/SJ-00-Decision.md)

[ADR-002 · أولوية التخزين والعبور عبر مركز Click26 والتغليف المركزي](docs/architecture/ADR-002.md)

[مرجع Zayrovi واختبارات التجارة بالمحتوى](docs/journeys/Social-Commerce.md)

[قصة المؤسس ومبادئ التجربة](docs/strategy/Founder.md) · [SJ-01 أول زيارة لأنيس](docs/journeys/seller/SJ-01.md)

[خطة الإطلاق · نادي التجار أولاً](docs/strategy/Launch.md)

[التأهيل والبطاقة وواجهة المحل SJ-03](docs/journeys/seller/SJ-03.md)

[ADR-003](docs/architecture/ADR-003.md) · [SJ-04 جواز الوحدة](docs/journeys/seller/SJ-04.md)
