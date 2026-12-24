# Scripts · فحوص المستودع

سكريبتات تحقق للقراءة فقط (read-only): تقرأ المستودع وتفشل بصوت عالٍ عند أي انحراف، ولا تصلّح ولا تكتب شيئاً.

|السكريبت|شنوّة يتحقق منو|وين يتشغّل|
|---|---|---|
|[check-platform-scaffold.mjs](check-platform-scaffold.mjs)|مجلدات وREADME الـScaffold، CODEOWNERS، workspace، وجود قطع العقود والخدمات المرجعية، وأن CI ما ينشرش بنية تحتية|CI (`pnpm check:platform`)|
|[check-boundaries.mjs](check-boundaries.mjs)|حدود الاستيراد بين المناطق (حزم أوراق، خدمات، تطبيقات، اختبارات، سكريبتات، نماذج) طبقاً لقواعد العزل في ADR-005 — يفشل عند أي استيراد عابر للحدود|CI (`pnpm check:boundaries`)|
|[check-execution.mjs](check-execution.mjs)|تغطية عناوين AR-02 بجدول Execution بنفس الـD-IDs، NEXT واحد برك، وأدلة ملفاتية لأي صف `PARTIAL`|CI، ويدوياً قبل استئناف العمل حسب [Execution](../docs/Execution.md)|
|[check-journey.mjs](check-journey.mjs)|سلامة مراجع رحلة مريم: معايير M01–M88 مربوطة بمواضيع J01–J42 وكل موضوع مستعمل — توثيق فقط، موش اختبار دفع|CI|
|[check-seller.mjs](check-seller.mjs)|معايير البائع S فريدة ومتسلسلة بلا ثغرات في `docs/journeys/` — توثيق فقط|CI|
|[check-traceability.mjs](check-traceability.mjs)|سلامة جسور التتبع الموثقة: كتالوج F001–F538 بلا ثغرات، وكل F/M/J/support مذكور في Traceability يرجع لتعريف حقيقي، وجدول البائع يغطي معايير S الرحلات بالضبط — سلامة روابط، موش إثبات تغطية دلالية M↔F|CI|
|[check-migrations.mjs](check-migrations.mjs)|تنظيم الترحيلات: `NNN_name.sql` متسلسلة، ومطابقة تامة بين المجلد و`migrations.mjs` (باش ما يبقاش ملف SQL غير مسجّل)، ومنع أي تعابر بين المخططات، وكل مجموعة ترحيلات مربوطة بسكربت `migrate:` — يقرأ فقط|CI (`pnpm check:migrations`)|
|[check-docs.mjs](check-docs.mjs)|الروابط المحلية في كل Markdown (خارج `docs/reference/`)، فرادة الـIDs، وأن PLAN ما يشير إلا لوظائف وقرارات ومخاطر موجودة، وكل خطر SEC مخطط في PLAN|CI (`pnpm check:docs`) ويدوي|

التدفق الكامل في CI موجود في [.github/workflows/ci.yml](../.github/workflows/ci.yml) و[.github/workflows/finance-postgres.yml](../.github/workflows/finance-postgres.yml). نجاح هذي الفحوص يثبت سلامة الوثائق والهيكل، لا جاهزية إنتاجية.
