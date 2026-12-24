# Click26

## شنوّة هو Click26؟

تعريف المؤسس المعتمد. يصف الرؤية، لا ما هو منفّذ اليوم.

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

مستودع Click26 يجمع الوثائق المرجعية ونماذج إثبات المفهوم. **ليس نظاماً إنتاجياً**: واجهة المتجر محاكاة تفاعلية؛ وAPI يضم مسار طلب تجريبياً يعمل في الذاكرة ومحاكاة C26 Pay والنقل، إضافة إلى وحدات هوية/تدقيق تجريبية لا تُحمّل افتراضياً. لا يوجد دفع حقيقي أو تخزين دائم للطلبات أو تكامل ناقل فعّال.

## أين وصلنا؟

- **خط المعمارية المعتمد تصميمياً:** Core معياري + FIN مستقلة، PostgreSQL، Kafka مع Outbox/Inbox، وKubernetes كهدف تشغيل؛ Temporal وIstio غير معتمدين. راجع [ADR-009](docs/architecture/ADR-009.md). هذه اختيارات تصميم، لا تنفيذ أو نشر.
- **SAD V1.1 وScaffold:** خمسة مجموعات واجهات وسبعة مجالات خدمات هي خرائط مرجعية، لا عدد عمليات نشر يجب إنشاؤها الآن. Render Frankfurt مختار لتهيئة dev فقط؛ لا حساب أو موارد سحابية مطبقة ولا مزوّد إنتاج مختار.
- **جرد الأدوات المعتمد:** [docs/functional-inventory.md](docs/functional-inventory.md) يوثق الاحتياجات وتجميع الأدوات؛ Render Frankfurt لتهيئة dev قرار محدود منفصل، ولا يجيز الجرد شراءً أو اختيار مزوّد للإنتاج أو تنفيذًا.
- **الاستضافة:** [مراجعة الخيارات](docs/architecture/Hosting-Options.md) تشرح الخيارات القانونية والتقنية؛ Render Frankfurt مختار لتهيئة dev فقط، بينما اختيار الإنتاج والميزانية مفتوح.
- **جاهزية الهندسة:** [Engineering Readiness](docs/architecture/Engineering-Readiness.md) و[المخطط المنطقي](docs/architecture/Logical-Architecture-Blueprint.md) يفصلان التصميم المعتمد عن التنفيذ.
- **أول مسار تجريبي:** [Walking Skeleton](docs/architecture/Walking-Skeleton.md) — API محاكى، بيانات داخل الذاكرة، لا أموال حقيقية.
- **ابدأ من هنا:** [START](docs/START.md) · [وين وصلنا](docs/STATUS.md) · [القرارات](docs/DECISIONS.md) · [الخطة المقترحة](docs/PLAN.md) · [الأمن](docs/SECURITY.md) · [فهرس الوثائق](docs/README.md).
- [الحوكمة والأولويات](docs/Governance.md) · [المخطط الهندسي](docs/architecture/Master-Plan.md) · [سجل التنفيذ](docs/Execution.md).

## خريطة المستودع

|المسار|محتواه|كيف نقرأه|
|---|---|---|
|`apps/storefront/`|واجهة عربية/فرنسية تجريبية من الهيرو إلى البطاقة والسلة|محاكاة محلية، لا متجر أو طلب محفوظ فعلياً|
|`apps/api/`|نقطة صحة؛ Walking Skeleton اختياري؛ ووحدات هوية/تدقيق تجريبية|مسارات الديمو معطلة افتراضياً؛ الهوية لا تُحمّل إلا بعلم تطوير محلي، وتخزينها/تسليم OTP غير إنتاجي|
|`packages/checkout/`|حساب تجريبي للتسبقة لكل طرد واختباراته|منطق محلي مستقل، لا معالجة دفع|
|`services/commerce-orders/` و`services/fin-ledger/`|نماذج مجال واختبارات؛ PostgreSQL منفصل للتجربة|ليست تكاملات أو خدمات إنتاجية؛ تبقى قيود J42 وHOLD قائمة|
|البنية|[الخطة المحايدة](infra/PLAN.md)، Compose محلي بقواعد Core/FIN منفصلة وRustFS، و[Render dev Blueprint](render.yaml) مع مراجع قواعد البيانات ومتغيرات R2|إعدادات فقط؛ لا موارد سحابية مطبقة أو مراقبة أو نسخ/استعادة مختبرة. عناوين قواعد البيانات مهيأة، لكن الهوية محلية opt-in ومعطلة على Render، وCommerce/FIN لا تعملان كخدمات ضمن API؛ لا تكامل رفع وسائط|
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
pnpm check:docs
pnpm test
pnpm test:commerce-orders
pnpm test:e2e-rejeu
pnpm build
pnpm dev
```

- Storefront: `http://localhost:3000`
- API: `http://localhost:3001/api/health` (`API_PORT` محلياً؛ تستخدم بيئة نشر مستقبلية `PORT` بعد اختيارها)
- `pnpm test` يشغّل checkout وshared-utils وpg-store ونواة API والهوية والتدقيق وFIN؛ و`pnpm test:commerce-orders` و`pnpm test:e2e-rejeu` مجموعتان منفصلتان. `pnpm test:fin-ledger` تشغيل مركّز ولا تعيده CI لأن مجموعة FIN موجودة في `pnpm test`. اختبارات PostgreSQL (`pnpm test:postgres-stores`) تحتاج قواعد اختبار محلية منفصلة كما في `tests/postgres/README.md`. CI يشغّل أيضاً فحوص الهيكل والحدود والوثائق والتنفيذ والرحلات والبائع واختبارات النماذج والبناء.
- API يربط `127.0.0.1` افتراضياً؛ يمكن لـCompose استخدام `API_BIND_HOST=0.0.0.0` داخل الحاوية مع قصر منفذ المضيف على loopback. Walking Skeleton يتطلب `NODE_ENV=development C26_ENABLE_DEMO_SKELETON=1`؛ ووحدة الهوية تتطلب أيضاً `C26_ENABLE_IDENTITY_EXPERIMENT=1` وتظل تجربة محلية. في Compose تستخدم PostgreSQL بعد تشغيل الترحيلات يدوياً؛ خارج ذلك قد تختار مخزن الذاكرة، وتسليم OTP يبقى وهمياً. لا تفعّلها على الإنترنت أو ببيانات حقيقية.
- لتشغيل الحاويات محلياً: انسخ `.env.example` إلى `.env` واستبدل كلمات مرور القاعدتين ومفتاح/سر مخزن الوسائط بقيم محلية مختلفة، ثم نفّذ `docker compose up`. API على `http://localhost:3001/api/health`؛ قواعد PostgreSQL على 5433 (Core) و5434 (FIN)؛ واجهة S3 المحلية على `http://localhost:9000` ووحدة التحكم على `http://localhost:9001`. تُمرّر Compose عناوين DB إلى API؛ مخطط الهوية والتدقيق يستخدم Core عند تفعيل الهوية محلياً وبعد الترحيلات اليدوية. مسارات Commerce/FIN ورفع الوسائط ليست مدمجة في API، و`S3_PUBLIC_URL` لا يفعّل وصولاً عاماً وحده. `docker compose down -v` يمحو بيانات التطوير المحفوظة في volumes.
- [`render.yaml`](render.yaml) يعرّف Render Frankfurt لبيئة dev فقط، مع API مجاني وقاعدتي PostgreSQL منفصلتين بأصغر فئة مدفوعة؛ النشر التلقائي متوقف. `fromDatabase` يجهّز عناوين اتصال Core وFIN، ومتغيرات R2 بـ`sync: false` تُدخل يدوياً دون حفظ الأسرار. لم يُطبّق Blueprint أو تُنشأ موارد ولم تُشغّل ترحيلات؛ API السحابي يبقى health/mock فقط والهوية معطلة، ولا يوجد تكامل R2 في الكود. هذا ليس اختياراً لمزوّد إنتاج.

## مواد مرجعية

- [فهرس الحزمة المرجعية](docs/reference/README.md) · [بوابة المواد الثابتة](docs/reference/START.html)
- [الخطة التقنية المرجعية](docs/reference/03-Spec/01-Technology.md) · [الاكتشاف والتجارة الاجتماعية](docs/reference/03-Spec/02-Discovery-Commerce.md) · [الأسعار والحملات](docs/reference/03-Spec/03-Promotions.md)
- [خطة Click26 V10.1](docs/reference/01-Plans/Click26-v10-1.pdf)

**قاعدة القراءة:** وجود ملف أو اسم خدمة أو إعداد داخل المستودع لا يثبت امتلاكه أو تشغيله أو اختباره في الإنتاج. Core+FIN وPostgreSQL وKafka وKubernetes اختيارات تصميمية؛ Render Frankfurt إعداد dev مختار فقط. لا مزوّد أو منطقة إنتاج أو موارد مطبقة؛ Temporal وIstio غير معتمدين. تمر قرارات الإنتاج ومفاتيح التشغيل عبر ADR وبوابات الحوكمة.
