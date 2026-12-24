# البنية التحتية

## الوضع الحالي

- [الخطة](PLAN.md) مرجع عام محايد للمزوّد للتوسع والفشل والأمن والتعافي والمراقبة.
- بناءً على اختيار المستخدم، **Render Frankfurt محدد لبيئة dev فقط** في [`render.yaml`](../render.yaml). الـAPI على الخطة المجانية؛ وقاعدتا PostgreSQL المنفصلتان لـCore وFIN على أصغر فئة مدفوعة.
- [`docker-compose.yml`](../docker-compose.yml) يشغّل محلياً API تجريبياً وقاعدتي PostgreSQL منفصلتين ومخزن وسائط S3-compatible. يضبط عناوين اتصال Core وFIN محلياً؛ Identity/Audit يستخدمان Core عند تفعيل تجربة الهوية. انسخ [`.env.example`](../.env.example) إلى `.env` واستبدل كلمات المرور ومفتاح/سر مخزن التطوير.

هذه الملفات إعدادات قابلة للمراجعة، **وليست دليلاً على نشر موارد**. لم يُربط حساب Render ولم يُطبّق Blueprint أو تُنشأ قواعد أو مخازن سحابية. لا تختَر أو تنفّذ بيئة إنتاج بموجب هذا الإعداد.

## مخزن الوسائط المحلي وR2

- خدمة Compose المسماة `rustfs` تستخدم صورة RustFS الرسمية المثبّتة على الإصدار المستقر `docker.io/rustfs/rustfs:1.0.7`، وتعمل بوضع single-node/single-disk (`RUSTFS_VOLUMES=/data`) للتطوير فقط. هذا الوضع بلا تكرار أو توسع في المكان؛ لا تستخدمه كنسخة احتياطية أو إنتاج. راجع [الإصدار المثبّت](https://github.com/rustfs/rustfs/releases/tag/1.0.7) و[وثائق تشغيل الحاوية](https://docs.rustfs.com/en/installation/container/docker).
- واجهة S3 المحلية على `http://localhost:9000` ووحدة التحكم على `http://localhost:9001`، وكلتاهما مربوطتان بـloopback؛ الجاهزية تُفحص عبر `/health/ready`، والبيانات في volume مستقل اسمه الجديد `click26_rustfs_data`. لا يُعاد استخدام volume Silo السابق مباشرةً لأن صيغ التخزين الداخلية تختلف؛ إذا كان يحتوي بيانات، انقلها عبر S3 client قبل إزالة أي volume قديم. أنشئ bucket `click26-media-dev` يدوياً من وحدة التحكم أو S3 client قبل استخدامه؛ لا تُهيّأ سياسة anonymous/public تلقائياً. بيانات الدخول المحلية هي مفاتيح التطوير من `.env`، ولا يجوز إعادة استخدامها في R2 أو خارج الجهاز.
- أسماء المتغيرات `S3_*` مشتركة بين مخزن التطوير وCloudflare R2. قيم `.env.example` محلية لـRustFS فقط، ولا تحتوي معرّف حساب أو مفاتيح R2 فعلية. للاتصال بـR2 استخدم endpoint بصيغة `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`، وقيمة منطقة `auto`، واسم bucket ومفاتيح R2، و`S3_PUBLIC_URL` لنطاق عام أُعد فعلاً. قيمة URL وحدها لا تجعل bucket عاماً؛ لا تُفعّل وصولاً عاماً دون سياسة مقصودة.
- في Render، `S3_ENDPOINT` و`S3_BUCKET` و`S3_ACCESS_KEY_ID` و`S3_SECRET_ACCESS_KEY` و`S3_PUBLIC_URL` مُعرّفة بـ`sync: false` حتى لا تُحفظ قيم الحساب أو الأسرار في Blueprint. يطلب Render قيمها عند إنشاء Blueprint أول مرة فقط؛ إذا كان المورد موجوداً بالفعل فأدخل المتغيرات يدوياً من لوحة الخدمة. `S3_REGION` مضبوط على `auto` لـR2. لا توجد بيانات R2 فعلية في المستودع.
- **حد التكامل:** المتغيرات ومخزن التطوير مهيآن، لكن API الحالي لا يقرأ `S3_*` ولا يرفع/يعرض الوسائط عبرهما بعد؛ وحدة تخزين الوسائط وربطها بالتطبيق عمل منفصل.

## المزوّدون المعتمدون (قرار المؤسس · 24 ديسمبر 2026)

|الطبقة|المزوّد|الإعداد|
|---|---|---|
|Compute (API، وبعدها worker)|**Render · Frankfurt**|`Starter` (بلا سكون)، النشر اليدوي، و`render.yaml` ما ينشئش قواعد بيانات|
|PostgreSQL|**Supabase · eu-central-1**|مشروع مستقل لكل قاعدة معزولة: `core` أولاً، و`fin` عند خروج المال من HOLD|
|الوسائط|**Supabase Storage**|bucket للصور عبر واجهة S3 المتوافقة؛ Cloudflare R2 بديل تتغيّر له المتغيّرات فقط|

- **عنوان اتصال واحد:** مشروع `click26-core-dev` الواحد يحمل مخططات commerce/catalog/identity/audit، فالنشر يضبط **`CORE_DATABASE_URL`** فقط (pooler Supabase، المنفذ `6543`). أي `*_DATABASE_URL` مخصّص يتقدّم عليه، ففصل مخطط لاحقاً يحتاج إعداداً لا كوداً (`core-database-url.js`). الترحيلات تستعمل نفس العنوان؛ إن رفضه الـpooler استعمل مؤقتاً اتصال `5432` المباشر.
- **الترحيلات يدوية** على Render: من Render Shell بعد ضبط المتغيّرات `pnpm migrate:catalog` ثم `seed:catalog` … وليست `preDeployCommand` كي لا يفشل أوّل نشر بلا قاعدة.
- **دور `postgres` في Supabase مدير وليس superuser**: يكفي لإنشاء المخططات والأدوار والمنح التي تستعملها ترحيلاتنا، لكنه لا يسمح بعمليات superuser (لا نستخدمها).
- **الاختبارات تبقى محلية:** مشروع Supabase = قاعدة واحدة، وطوبولوجيا `c26_ci_*` تحتاج أربع قواعد وأدوار اختبار؛ لذلك `pnpm test:postgres-stores` لا تُشغَّل على Supabase.
- **المشروعان المنشآن (24 ديسمبر 2026، `eu-central-1`، خطة Free):** `click26-core-dev` (`veqicwhlhhxsxvjbsrme`, host `db.veqicwhlhhxsxvjbsrme.supabase.co`) و`click26-fin-dev` (`sjiqscbrnhvpmkjwbaxo`). كلاهما PostgreSQL 17.12 و`ACTIVE_HEALTHY`. مخطط `catalog` طُبّق على Core مع خمسة منتجات تجريبية وبصمة checksum مطابقة لمشغّل الترحيلات.
- **الحالة المنشورة (24 ديسمبر 2026، مُتحقَّق منها بالمتصفّح):** `https://click26-dev-storefront.onrender.com` (Next.js) → `https://click26-dev-api.onrender.com/api/catalog/products` (NestJS) → PostgreSQL على Supabase، السلسلة كاملة تخدم بستّة صفوف في `catalog.products` أحدها صف أُضيف خارج الكود. الخدمتان على خطة Free في Frankfurt: ترقدان بعد 15 دقيقة خمول، ولهذا ينتظر المتجر حتى 55 ثانية قبل أن يعلن تعذّر الوصول.
- **التخزين:** Supabase Storage بواجهته S3 (`https://<ref>.supabase.co/storage/v1/s3`) و`S3_REGION=eu-central-1`؛ bucket ومفاتيح S3 تُنشأ من لوحة Supabase وتُدخل في Render. Cloudflare R2 بديل مكافئ.
- **كلمات سر المشروعين وُلّدت آلياً عند الإنشاء**: بدّلها من Supabase → Settings → Database → Reset password، وضع الجديدة في Render فقط. لا تُحفظ كلمات السر في المستودع.
- وحدة الهوية تبقى `0` على Render، وAPI الحالي يخدم الصحة والكتالوج بلا قاعدة عند غياب العناوين.

## اتصال قواعد البيانات ووحدة Identity محلياً

- في Compose: `COMMERCE_DATABASE_URL` و`IDENTITY_DATABASE_URL` و`AUDIT_DATABASE_URL` تشير إلى قاعدة Core المحلية؛ `FIN_LEDGER_DATABASE_URL` يشير إلى قاعدة FIN المنفصلة. Identity/Audit يملكان محولات PostgreSQL بالفعل، لكن يُستخدمان في API فقط عند تفعيل تجربة الهوية. Commerce وFIN لهما مخططات وترحيلات مستقلة؛ وجود URL وحده لا يدمج خدماتهما في API.
- ترحيلات التطوير **يدوية** وليست عند كل بدء تشغيل. بعد `docker compose up -d` يمكن تشغيلها من جذر المستودع:

  ```sh
  docker compose exec api corepack pnpm migrate:catalog
  docker compose exec api corepack pnpm migrate:commerce
  docker compose exec api corepack pnpm migrate:identity
  docker compose exec api corepack pnpm migrate:audit
  docker compose exec api corepack pnpm migrate:fin-ledger
  docker compose exec api corepack pnpm seed:catalog   # خمسة منتجات تجريبية (idempotent)
  ```

- **دور `c26_audit_app` قبل ترحيل Audit:** الترحيل `audit/002` ينفّذ `GRANT USAGE ON SEQUENCE audit.audit_events_seq_seq TO c26_audit_app`، وPostgreSQL يرفض منحاً لدور غير موجود، فيفشل `pnpm migrate:audit` على قاعدة جديدة بـ`role "c26_audit_app" does not exist`. لهذا يوفّر [`packages/pg-store/provision-dev-roles.mjs`](../packages/pg-store/provision-dev-roles.mjs) خطوة تطوير صغيرة تنشئ الدور `NOLOGIN` بلا كلمة سر ولا صلاحيات؛ ترحيل الـAudit وحده يمنحه، ويبقى مستخدم التطوير (المالك) هو من يتصل. خدمة `api` في Compose تشغّلها تلقائياً قبل `pnpm dev`؛ خارج Compose شغّلها يدوياً قبل ترحيل Audit:

  ```sh
  C26_ALLOW_DEV_ROLE_SETUP=1 AUDIT_DATABASE_URL="$AUDIT_DATABASE_URL" pnpm provision:dev-roles
  ```

- الخطوة idempotent: إن وُجد الدور ما تبدّلش، والبرنامج يرفض العمل بلا `C26_ALLOW_DEV_ROLE_SETUP=1` أو مع `NODE_ENV=production`. ما تنشئش كلمة سر ولا تمنح صلاحيات، ولا تصلح كنموذج أدوار للإنتاج. قواعد الاختبار القابلة للإتلاف تُجهَّز بأدوارها من [`tests/postgres/provision.mjs`](../tests/postgres/provision.mjs) لا من هذا السكربت.

- `C26_ENABLE_IDENTITY_EXPERIMENT` يبقى `0` افتراضياً. لاختبار وحدة الهوية محلياً فقط، شغّل ترحيلات identity وaudit أولاً، ثم عيّنه إلى `1` في `.env` وأعد إنشاء خدمة API (`docker compose up -d api`). الربط الافتراضي يرسل OTP إلى محول تجريبي لا يرسل رسالة؛ لا تعرض الخدمة للإنترنت ولا تستخدم بيانات أشخاص حقيقية. Compose يستعمل مستخدم تطوير واحداً داخل Core لتسهيل التشغيل، وليس نموذج أدوار أو أقل صلاحية صالحاً للإنتاج.
- في Render، عناوين `fromDatabase` موجودة في Blueprint، لكن `C26_ENABLE_IDENTITY_EXPERIMENT=0`، ولا تُشغّل الترحيلات تلقائياً. لم يُطبّق Blueprint ولم يُختبر اتصال حي؛ لا تُفعّل الهوية أو تدفقات المال على الخدمة العامة المجانية.

## حدود مهمة قبل أي مزامنة مع Render

- يحتفظ Blueprint بـFrankfurt وبيئة dev فقط، مع `autoDeployTrigger: off`. إنشاء الموارد لا يحدث إلا إذا راجع المالك Blueprint وطبّقه/زامنه من Render.
- اخترنا أصغر خطة PostgreSQL مدفوعة (`0.1c-256mb`) لكل قاعدة، مع 1 GB تخزين، لتبقى قاعدتا Core وFIN مستقلتين. تقدير الأسعار الأساسي وقت المراجعة نحو 6 دولارات شهرياً لكل قاعدة (نحو 12 دولاراً للقواعد)، قبل أي تغيّر في الأسعار أو رسوم إضافية؛ API web مجاني وقد يدخل في السكون عند الخمول. لا توجد موافقة شراء أو سقف إنفاق. راجع السعر في [Render Pricing](https://render.com/pricing) قبل التطبيق.
- مساحة Render الواحدة لا تتيح قاعدتي PostgreSQL مجانيتين معاً؛ الخطة المجانية تسمح بقاعدة واحدة وتنتهي بعد 30 يوماً ولا تشمل نسخاً احتياطية. التفاصيل في [Render Free](https://render.com/docs/free).
- Blueprint لا ينشئ قواعد بيانات ولا يشير إلى مورد مُدار: `CORE_DATABASE_URL` وحده `sync: false`. `FIN_LEDGER_DATABASE_URL` و`S3_*` يزيدان عند نشر خدمة FIN ومهمة رفع الوسائط. أول نشر من الصفر: [RENDER-FIRST-DEPLOY.md](RENDER-FIRST-DEPLOY.md). وما هو منشور فعلاً وما هو تصميم فقط: [Deployed-Topology.md](../docs/architecture/Deployed-Topology.md)، وخطة الوحدات والـworker: [Deploy-Units.md](../docs/architecture/Deploy-Units.md). هوية Render تبقى معطلة، وتدفقات Commerce/FIN ليست موصولة بطبقة API الحالية.
- إعداد Compose محلي فقط: منافذ API وPostgreSQL وRustFS مربوطة على `127.0.0.1`. حذف volumes بـ`docker compose down -v` يمحو بيانات التطوير.

## المعمارية وحدود التنفيذ

خط التصميم في [ADR-009](../docs/architecture/ADR-009.md) هو Core معياري + FIN مستقلة، PostgreSQL، Kafka مع Outbox/Inbox، وKubernetes كهدف تشغيل. إعداد Render لا ينشئ Kafka أو Kubernetes أو موضوعات/عقود أحداث، ولا يفترض تشغيل PostgreSQL أو Kafka داخل Kubernetes. اختيار Render وRustFS لتهيئة dev لا يختار مزود إنتاج ولا يغيّر بوابات القانون أو الكلفة أو الأمن.

قبل أي بيئة فيها بيانات حقيقية يلزم قرار استضافة مستقل، ومراجعة قانون ومكان البيانات، وهوية بأقل صلاحية وخطة أسرار، ونموذج كلفة، وخطة ترحيل ورجوع، ونسخ واستعادة مختبرتان، ومراقبة وتنبيه وموافقة إطلاق. **HOLD للأموال الحقيقية وJ42 قائمان.**

قاعدة `CODEOWNERS` في هذا المسار توجه المراجعة فقط؛ لا تُفرض مراجعات المالك ما لم يفعّل مالك المستودع قواعد الحماية المناسبة في GitHub.
