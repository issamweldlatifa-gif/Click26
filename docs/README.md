# فهرس الوثائق

ابدأ من [START](START.md). أُبقيت وثائق المتطلبات والقرارات الأصلية للتتبع؛ نُظّفت بعض وجهات Scaffold التمهيدية غير المختارة.

## القاعدة

[STATUS](STATUS.md) الحالة · [DECISIONS](DECISIONS.md) القرارات · [PLAN](PLAN.md) الخطة · [SECURITY](SECURITY.md) الأمن · [Governance](Governance.md) قواعد العمل · [Execution](Execution.md) تنفيذ قرارات الأمن D01–D07 · [Traceability](Traceability.md) ربط القرار بالاختبار

## الرحلات

|الموضوع|المرجع الأول|يكمّله|
|---|---|---|
|مريم، الحريف|[Maryam](journeys/Maryam.md)|[CJ-00](journeys/CJ-00.md) · [CJ-01](journeys/CJ-01.md) · [CJ-02](journeys/CJ-02.md) · [خريطة الخدمة](journeys/Maryam-Service-Map.md) · [إغلاق المراجعة](journeys/Maryam-Closeout.md) · [التجربة](journeys/Validation.md) · [الاجتماعي](journeys/Social-Commerce.md)|
|أنيس، التاجر|[SJ-00-Decision](journeys/seller/SJ-00-Decision.md)|[SJ-00](journeys/seller/SJ-00.md) · [SJ-01](journeys/seller/SJ-01.md) · [SJ-02](journeys/seller/SJ-02.md) · [SJ-03](journeys/seller/SJ-03.md) · [SJ-04](journeys/seller/SJ-04.md) · [الأسعار](journeys/seller/Pricing.md) · [النادي](journeys/seller/Seller-Club.md) · [العدة](journeys/seller/Inbound.md) · [القبول](journeys/seller/Acceptance.md)|
|المستودع|[WJ-00](journeys/WJ-00.md)|[التدفقات](journeys/WJ-Flux.md) · [القيادة](journeys/WJ-Pilotage.md) · [Core-WH](journeys/seller/Core-WH.md)|
|النقطة|[C26-Point](journeys/seller/C26-Point.md)|قرارات POINT في [FIN](architecture/FIN-Flow-Map.md)|
|الرجوع ورد المال|[Refund-Plan](journeys/seller/Refund-Plan.md)|PAY-D01 في [FIN](architecture/FIN-Flow-Map.md)|
|الفجوات J01–J42|[Gaps](journeys/Gaps.md)||

## المعمارية

مرجع الحقيقة المعمارية الحالية هو [ADR-009](architecture/ADR-009.md) مع هذا الفهرس و[سجل القرارات](DECISIONS.md). عند التعارض، تُحدّث الوثائق القديمة لتتفق مع قرار 17 ديسمبر 2026؛ أما اعتماد التقنية فلا يثبت التنفيذ أو النشر.

|الموضوع|الوثيقة|الحالة|
|---|---|---|
|الوظائف F001–F538|[Systems](architecture/Systems.md)|جرد|
|الأدوات والتكاملات|[functional-inventory](functional-inventory.md)|جرد معتمد|
|المال وقرارات المؤسس|[FIN-Flow-Map](architecture/FIN-Flow-Map.md)|معتمد وظيفياً، J42 مفتوح|
|نظام التصميم (استخراج)|[Design-System](architecture/Design-System.md)|مسوّدة استخراج من ZAYROVI؛ تنتظر قرار اللون (D1–D2)، لا بناء|
|نماذج المحتوى|[Content-Models](architecture/Content-Models.md)|هييرو · منشور · ريل · ستوري · واتساب — اختيار بلا بناء؛ واتساب أولًا|
|خط الأساس المعماري|[ADR-009](architecture/ADR-009.md) · [ADR-005](architecture/ADR-005-ARCH-01-Modular-Core.md)|**معتمد تصميمياً** (17 ديسمبر 2026): Core + FIN، PostgreSQL، Kafka وKubernetes؛ لا تنفيذ أو نشر مثبت؛ Temporal وIstio غير معتمدين|
|قرارات سابقة|[001](architecture/ADR-001.md) · [002](architecture/ADR-002.md) · [003](architecture/ADR-003.md) · [004](architecture/ADR-004.md) · [005](architecture/ADR-005-ARCH-01-Modular-Core.md) · [006](architecture/ADR-006-ARCH-02-Core-Module-Map.md) · [008](architecture/ADR-008.md)|معتمدة كأصول؛ ADR-001/004 مؤشّرة بالتناسق مع ADR-009 وتفاصيل مرحلة غير ملزمة|
|حدود الوحدات|[Core-Module-Map](architecture/Core-Module-Map.md) · [Blueprint](architecture/Logical-Architecture-Blueprint.md) · [Master-Plan](architecture/Master-Plan.md)|مرجع تصميم|
|ترتيب بناء المتجر|[Storefront-Build-Order](architecture/Storefront-Build-Order.md)|**قرار 24 ديسمبر 2026:** هوية → وجهات → تنقّل → سلة → الطلبية (M6)؛ كل مرحلة بتثبيت مؤسس مكتوب|
|جاهزية الخدمة الفعلية|[Service-Readiness](architecture/Service-Readiness.md)|**حكم 24 ديسمبر 2026:** المنصّة جاهزة، الخدمة لا — الطلبية لا تصل إلى القاعدة؛ 5 مهام مرتّبة قبل أول بيع|
|بنية المستودع|[Platform-Scaffold](architecture/Platform-Scaffold.md) · [Engineering-Readiness](architecture/Engineering-Readiness.md) · [Walking-Skeleton](architecture/Walking-Skeleton.md)|لقطات تاريخية؛ الحالة اليوم في STATUS|
|الأمن والمفاتيح|[AR-02](architecture/AR-02.md) · [Key-Ownership](architecture/Key-Ownership.md) · [Review-01](architecture/Review-01.md)|تصميم وإفادات؛ AR-01 أرشيف نقاش غير ملزم|
|الاستضافة والتخزين ومكان البيانات|[قرار المرحلة ADR-010](architecture/ADR-010.md) · [الخطة المدفوعة](architecture/Render-Paid-Plan.md) · [مخاطر المزوّد](architecture/Vendor-Risk-Render.md) · [قدرة الميزات](architecture/Feature-Capacity.md) · [الكاش](architecture/Caching-Strategy.md) · [مراجعة الخيارات](architecture/Hosting-Options.md) · [إعداد البنية](../infra/README.md)|Render Frankfurt ومتغيرات R2 لتهيئة dev فقط؛ قواعد Core/FIN مهيأة وRustFS محلي؛ لا موارد سحابية مطبقة أو تكامل وسائط، واستضافة الإنتاج ومراجعته القانونية مفتوحتان|
|خطة البنية التحتية والتشغيل|[infra/PLAN.md](../infra/PLAN.md)|تصميم محايد للمزوّد للتوسع والأعطال والأمن والتعافي والمراقبة؛ لا تنفيذ أو موارد|
|الذكاء الاصطناعي|[C26-Core-AI](architecture/C26-Core-AI.md)|تصميم|

## الشركة والمراجع

[المؤسس](strategy/Founder.md) · [المداخيل](strategy/Revenue.md) · [الإطلاق](strategy/Launch.md) · [الموظفون](strategy/Workforce.md) · [الأصول الرقمية](strategy/Digital-Assets.md) · [الدفع](strategy/payments/Review.md) · [القانون](legal/README.md) · [النماذج الأولية](prototypes/README.md) · [المراجع القديمة، للقراءة فقط](reference/README.md) · [أرشيف START](archive/START-history-v145.md)

مسار الدفع التجريبي: [اختبارات PostgreSQL](../tests/postgres/README.md) · [تشخيص الحجز](../tests/PAYMENT-HOLD-DIAGNOSIS.md) · [مراجعة البيانات القديمة، مقترح لا يُشغّل](../tests/postgres/RECONCILIATION.md)
