# Click26

## شنوّة هو Click26؟

تعريف المؤسس المعتمد · 22 ديسمبر 2026. يصف الرؤية، لا ما هو منفّذ اليوم.

**Click26** منصة تونسية تجمع ثلاثة أجزاء مترابطة: **تجارة إلكترونية**، **لوجستيك ومستودعات**، و**نظام دفع مصغّر داخلي (C26 Pay)** لتأكيد الطلبيات.

**علاش تأسّست:** باش تحل مشكلة الثقة بين الحريف والتاجر، بلوجستيك ودفع موثّقين. تنقّص الطلبيات الوهمية على التاجر، وتحمي الحريف من التاجر المتحيّل.

- **الطلبية ما تتأكّد إلا بدفع:** مبلغ تأكيد، جزء من الثمن موش زيادة عليه، وإلا المبلغ الكامل. مبلغ التأكيد يعاون على تغطية مصاريف الرجوع كي الكولي ما يتسلّمش.
- **الفلوس والسلعة يتعدّاو عن طريق Click26:** القبض عندنا ثم خلاص التاجر، والفرز والتغليف النهائي في مخازننا. هكّا نجمو نحلّو المشاكل.
- **الحريف اللي موش متوفّر موش حريف وهمي:** نقطة الاستلام (C26 Point) تعطيه وقت ياخو طلبيتو. هي توجّه معتمد، والشبكة ما زالت ما تفتحتش؛ تبدا بتجار متعاقدين يولّيو نقاط ويعملو مدخول إضافي. القواعد في [POINT-D02](docs/architecture/FIN-Flow-Map.md).

المتجر موش مجرد قائمة منتجات: هو تجربة اكتشاف وتفاعل، يعاونها الذكاء الاصطناعي حسب اهتمامات الحريف. البطاقة تحكي على روحها، باش تنقّص وقت التفكير وتأمّن الشراء.

المنتجات حالياً متاع التجار. منتجات أو علامة خاصة بـClick26 فكرة تحت الدراسة، موش قرار.

التصفّح والمشاركة بلا حساب. الإعجاب والتعليق والشراء بحساب.

الحريف يخلّص كيما يحب: بالوسائل المعروفة، بطاقة بنكية أو محفظة إلكترونية (مثل Flouci وD17)، وإلا بقسيمة Voucher C26، وإلا بـQR أو رابط دفع في نقطة دفع. Flouci وD17 أمثلة: الربط يستنّى العقود، وما فمّاش مزوّد مختار بعد.

C26 Pay ينسّق ويطابق الدفع داخل المنصة: موش بنك ولا محفظة ولا يحوّل فلوس.

## حالة المستودع

مستودع Click26 يجمع الوثائق المرجعية ونماذج إثبات المفهوم. **ليس نظاماً إنتاجياً**: واجهة المتجر ما زالت محاكاة تفاعلية؛ أضيف إلى API مسار طلب تجريبي اختياري يعمل في الذاكرة وبمحاكاة C26 Pay والنقل. لا يوجد دفع حقيقي أو تخزين دائم للطلبات أو تكامل ناقل فعّال.

## أين وصلنا؟

- **المسار الحالي:** Phase 0 لتحضير المنصة وفق SAD V1.1؛ هيكل الخدمات لم يُنشأ بعد، والخطة تُعرض قبل الملفات.
- **SAD V1.1 معتمد كهدف هندسي تحضيري:** خمس مجموعات نشر للواجهات وسبع خدمات خلفية ضمن Monorepo؛ راجع [ADR-005](docs/architecture/ADR-005-ARCH-01-Modular-Core.md) و[ADR-006](docs/architecture/ADR-006-ARCH-02-Core-Module-Map.md). هذا لا يعني التنفيذ أو النشر.
- **جرد الأدوات المعتمد:** [docs/functional-inventory.md](docs/functional-inventory.md). يثبت الاحتياجات وتجميع الأدوات، لا اختيار التقنية أو المزوّد ولا الشراء أو التنفيذ.
- **تجهيز الهندسة:** [جاهزية المستودع](docs/architecture/Engineering-Readiness.md) و[المخطط المنطقي الأولي](docs/architecture/Logical-Architecture-Blueprint.md)؛ يميّزان هدف SAD V1.1 عن التنفيذ الحالي وعن اختيار مزود/تخزين كائني.
- **أول مسار تجريبي:** [Walking Skeleton](docs/architecture/Walking-Skeleton.md) — API محاكى، بيانات داخل الذاكرة، لا أموال حقيقية.
- **ابدأ من هنا:** [START](docs/START.md) · [وين وصلنا](docs/STATUS.md) · [القرارات](docs/DECISIONS.md) · [الخطة المقترحة](docs/PLAN.md) · [الأمن](docs/SECURITY.md) · [فهرس الوثائق](docs/README.md).
- [الحوكمة والأولويات](docs/Governance.md) · [المخطط الهندسي](docs/architecture/Master-Plan.md) · [سجل التنفيذ](docs/Execution.md).

## خريطة المستودع

|المسار|محتواه|كيف نقرأه|
|---|---|---|
|`apps/storefront/`|واجهة عربية/فرنسية تجريبية من الهيرو إلى البطاقة والسلة|محاكاة محلية، لا متجر أو طلب محفوظ فعلياً|
|`apps/api/`|نقطة صحة ومسار Walking Skeleton اختياري للتطوير|المسار محاكى ومؤقت ومعطل افتراضياً؛ ليس API إنتاجياً|
|`packages/checkout/`|حساب تجريبي للتسبقة لكل طرد واختباراته|منطق محلي مستقل، لا معالجة دفع|
|`docs/journeys/`|رحلات الحريف والبائع والمستودع والنقل والنقاط|مرجع احتياج وسيناريوهات؛ القبول والتنفيذ لكل مسار له دليله|
|`docs/architecture/`|سجل الأنظمة وقرارات ADR وخطة الهندسة|تميّز القرارات المعتمدة عن المقترحات والخدمات غير المنفذة|
|`docs/prototypes/`|تجارب محلية واختبارات مساندة|نماذج، وليست تلقائياً وحدات تطبيق أو إثبات تشغيل إنتاجي|
|`docs/reference/`|الخطط والمواد والأصول المرجعية|أرشيف مرجعي؛ لا يُعامل ككود تشغيل أو كدليل تنفيذ|

## بوابات العمل

- [رحلة مريم](docs/journeys/Maryam.md) · [إغلاق مراجعة الرحلة](docs/journeys/Maryam-Closeout.md) · [سجل الفجوات](docs/journeys/Gaps.md) · [خطة التحقق](docs/journeys/Validation.md)
- [مدخل الرحلة CJ-00](docs/journeys/CJ-00.md) · [الشراء CJ-01](docs/journeys/CJ-01.md) · [حفظ الشراء CJ-02](docs/journeys/CJ-02.md) · [خريطة الخدمة](docs/journeys/Maryam-Service-Map.md)
- [تدفق المستودع WJ-00](docs/journeys/WJ-00.md) · [التدفق WJ-Flux](docs/journeys/WJ-Flux.md) · [التجهيز والقدرات WJ-Pilotage](docs/journeys/WJ-Pilotage.md)
- [قيمة البائع SJ-00](docs/journeys/seller/SJ-00.md) · [قرار SJ-00](docs/journeys/seller/SJ-00-Decision.md) · [SJ-01](docs/journeys/seller/SJ-01.md) · [SJ-02](docs/journeys/seller/SJ-02.md) · [SJ-03](docs/journeys/seller/SJ-03.md) · [SJ-04](docs/journeys/seller/SJ-04.md) · [القبول](docs/journeys/seller/Acceptance.md)
- [نقطة C26](docs/journeys/seller/C26-Point.md) · [التجارة الاجتماعية](docs/journeys/Social-Commerce.md) · [اقتصاديات البائع](docs/journeys/seller/Seller-Economics.xlsx)
- [تتبّع المتطلبات والأدلة](docs/Traceability.md) · [الأصول الرقمية](docs/strategy/Digital-Assets.md) · [قصة المؤسس](docs/strategy/Founder.md) · [خطة الإطلاق](docs/strategy/Launch.md)

## تشغيل النماذج محلياً

المتطلبات المسجّلة في المشروع: **Node.js 22** و**pnpm 10.34.10**.

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm dev
```

- Storefront: `http://localhost:3000`
- API: `http://localhost:3001/api/health` (`API_PORT` محلياً أو `PORT` في Render)
- `pnpm test` يشغّل اختبارات checkout وshared-utils ونواة API التجريبية وfin-ledger؛ و`pnpm test:commerce-orders` و`pnpm test:e2e-rejeu` مجموعتان منفصلتان. اختبارات PostgreSQL (`pnpm test:postgres-stores`) تحتاج قاعدتي بيانات محليتين منفصلتين حسب `tests/postgres/README.md`. وCI يشغّل أيضاً فحوص الهيكل والتنفيذ والرحلات والبائع واختبارات النماذج والبناء.
- لتجربة API المحلي فقط: `NODE_ENV=development C26_ENABLE_DEMO_SKELETON=1 pnpm --filter @c26/api dev`. المسارات التجريبية مخفية افتراضياً وممنوعة خارج وضع التطوير.
- `render.yaml` يصف خدمتي staging يدويتين محتملتين فقط. لا تنشئ موارد أو تنشر من غير مراجعة واعتماد منفصلين.

## مواد مرجعية

- [فهرس الحزمة المرجعية](docs/reference/README.md) · [بوابة المواد الثابتة](docs/reference/START.html)
- [الخطة التقنية المرجعية](docs/reference/03-Spec/01-Technology.md) · [الاكتشاف والتجارة الاجتماعية](docs/reference/03-Spec/02-Discovery-Commerce.md) · [الأسعار والحملات](docs/reference/03-Spec/03-Promotions.md)
- [خطة Click26 V10.1](docs/reference/01-Plans/Click26-v10-1.pdf)

**قاعدة القراءة:** وجود ملف أو اسم خدمة أو إعداد داخل المستودع لا يثبت امتلاكه أو تشغيله أو اختباره في الإنتاج. SAD V1.1 هدف هندسي تحضيري لا إثبات تنفيذ. لا تُثبت مزوداً سحابياً أو تخزيناً كائنياً في الكود؛ تمر قرارات التنفيذ ومفاتيح التشغيل عبر ADR وبوابات الحوكمة.
