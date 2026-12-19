# تتبّع القرارات | Traçabilité des décisions
17 ديسمبر 2026 — اعتماد منهج، لا إذن بالبرمجة. عند إغلاق كل مرحلة وقبل تنفيذ أي حلقة نراجع مصدر القرار وآخر تعديل والرحلات المتأثرة والاستثناءات والتعارضات. نربط كل مطلب بمواصفة واختبار قبول ثم ملفات التنفيذ ونتيجة الاختبار الفعلية ودليل القبول الميداني والنشر كل على حدة. المجهول يبقى غير متحقق. لا تُرقّى المحاكاة إلى تشغيل.
[المخطط الرئيسي وسجل الخدمات | Schéma directeur](architecture/Master-Plan.md) — D10 / D24 / D25.

## مراجعة أولى محدودة | Revue ciblée — B01
المصدر: [رحلة المستودع](journeys/WJ-00.md). شروط قبول مستقبلية، لا دليل تنفيذ أو اختبار ميداني لهذه الصفوف.

|قرار / Décision|الحالة / Statut|الارتباط واختبار القبول المقترح / Dépendance et contrôle|
|---|---|---|
|WJ-D16.4|معتمد؛ يحسم السؤال السابق في D17.1|عند قراءة صحيحة ووضع خاطئ لا يغلق D10 الفارق بتساوي العدد.|
|WJ-D19|توجه مفضّل؛ التوقيت مفتوح|مع D18: لا سحب مزدوج إذا سبق التدخل الجولة، ولا تجاوز للسعة عند التأخير.|
|WJ-D19.1|معتمد|مع D12 وD16.4: 20 لأنيس و15 لوليد؛ تحقق من هوية كل وحدة وملكيتها، لا يكفي مجموع 35. مشاركة الحاوية لا تقرر مشاركة رفوف التخزين.|

قبل التوسع إلى التخزين: حسم قاعدة مغادرة الحاوية ووجهتها. باقي الرحلات خارج نطاق هذه العينة.

## WJ-D20 | Matrice de couverture — [المسالك](journeys/WJ-Flux.md)
اختبارات قبول مقترحة، لا إثبات تنفيذ أو نشر. راجع القرار المرجعي قبل كتابة المواصفات.

|Flux|المرجع / Référence|اختبار القبول / Vérification|
|---|---|---|
|F01|D19.1|35 قميصًا في B01، تبديل معرّف واحد يمنع غلق المطابقة رغم صحة العدد|
|F02|S153، D17.2|إلغاء بند من طلبين داخل كرتونة لا يطلق شحنه ولا يلغي الآخر|
|F03|D15.2|تكرار إثبات الإيداع لا يجهز بديلين|
|F04|M44–48|كسر مع قبول الاسترداد لا يحرر الوحدة للبيع ولا يكرر الرد|
|F05|S151–154|محاولة فاشلة ثم تسليم صحيح لا تنشئ رجوعًا نهائيًا|
|F06|POINT-D01|إيداع في شباك المركز بلا ناقل وهمي مع بقاء توقيت الإيداع|
|F07|LOG-D01، D17.1|طرد فرد لفرد لا يولد منتجًا أو طلب سوق|
|F08|D16.1، دراسة|قطعة لحريف لا تتحول لمخزون C26 المتاح|
|F09|D16.1، دراسة|شراء الشركة لا يولد دين بائع سوق|
|F10|S70، دراسة|حجز 8 من 20 للحملة لا يضاعف المخزون|
|F11|RH12، دراسة|طابعة بعهدة وقصاصات استهلاك لا تدخلان كتالوج البيع|
|F12|D10، D16.1|إرسال 10 واستلام 9 يبقي مرجعًا غير محسوم دون خلق وحدة إضافية|

**WJ-D21 | Test proposé** — جرد B01 بعد التسكين: 20 لأنيس منها واحدة معزولة و19 سليمة، 15 لوليد. تعليق أنيس لا يمس وليد ولا يمحو العشرين؛ الجرد بالموقع وبالمالك يتطابق دون ازدواج.

**WJ-D22 | Test proposé** — قميصا S وL متوافقان في خانة واحدة؛ عند جلب L يُرفض مسح S ولو صح الموقع. قميص L مرتجع ينتظر فحصًا لا يظهر بديلًا متاحًا. قارن زمن الالتقاط والخطأ مع فاصل داخلي وبدونه.

**WJ-D23 | Test proposé** — قميص تاجر وآخر توريد لحريف وثالث من مخزون الشركة وطرد عبور: لا تجمعها خانة لمجرد تشابه الصنف. عند انتقال مستورد للشركة من F08 إلى F09 تأكد من خروج الوحدة وقبولها مرة واحدة دون مضاعفة المخزون.

**WJ-D24 | Test proposé** — محطتا فرز تطلبان آخر خمس قدرات متكافئة في وقت واحد. مجموع المحوّل لا يتجاوز خمسًا. إذا نفدت حماية الهش قبل التسليم لا يسجل وصول وهمي ولا يوجّه مرتين.

**[OPS-WH-01](journeys/WJ-Pilotage.md) | Proposition** — متابعة التنفيذ والتحويل الميداني. اختبار تعطل وجهة أثناء النقل دون أمرين نافذين أو إثبات وصول وهمي. غير منفذ.

## [AR-02-D01](architecture/AR-02.md) · Fondateur | المؤسس
C معتمد مبدئياً → ID/ADM/FIN/MSG + الاستعادة → شروط قبول في المصدر، لا كود ولا اختبار منفذ ولا نشر.

**[AR-02-D02](architecture/AR-02.md) · Terminaux** — C → ADM/ID + RH + WH → حالات قبول في المصدر، دون تنفيذ أو اختبار ميداني.

**[AR-02-D03](architecture/AR-02.md) · Délégation** — C → ID/ADM/خدمات التنفيذ → حالات قبول بالمصدر، غير مبرمجة وغير مختبرة.

## [AR-02-D04](architecture/AR-02.md) · اختبارات قبول مخططة | Contrôles à tester
- ID/ADM : رفض اعتماد المنشئ عبر حسابه الثاني أو تفويضه. لا يمنح التحقق حق الصرف.
- FIN : تغيير مبلغ أو وجهة بعد الاعتماد وحتى بالتزامن مع التنفيذ يمنع تنفيذ النسخة المعدلة دون اعتماد جديد؛ حفظ الأصل. تصعيد تغيير وجهة مبلغ صغير، لا إعفاء لمبلغ كبير لمجرد اعتياده.
- WH/D10 : لا تأكيد ذاتي لحيازة الوجهة؛ غياب المراجع لا يعطل مهمة مستقلة مأذونة.
شروط وثائقية فقط / Non exécutés.

**[AR-02-D05](architecture/AR-02.md) · Confinement** — قبول مستقبلي في بيئة معزولة: رفض وصول SOC للرسائل والأموال، رفض FIN لقيمة غير مثبتة ولو بهوية ORD، رفض جهاز خارج الموقع وحذف نسخة بهوية تشغيل، والتحقق من استمرار مهمة WH مستقلة عند عزل SOC. لم تنفذ الاختبارات.

**[AR-02-D06](architecture/AR-02.md) · Tests à prévoir** — رفض دمج حساس بمراجعة ذاتية أو قديمة أو فحص فاشل؛ منع هوية الاختبار من الإنتاج؛ تمرين إصلاح عاجل واستعادة ببديل مع مطابقة البيانات. غير منفذة.

**[AR-02-D07](architecture/AR-02.md) · Reprise** — قبول مستقبلي: استعادة بلا بريد النطاق أو هاتف المسؤول، سحب وصول المغادر واستعادة نسخة مستقلة ومطابقتها. تحقق Git من بنية نسخة قديمة فقط لا اختبار تعافٍ.

**[SYS-01-D01](architecture/Systems.md) · Client** — CLI01 / CLI02-A / CLI02-I : اختبار شراء على الويب دون تثبيت ومتابعة نفس الطلب على Android وiOS دون حساب أو خصم مكرر. لم ينفذ.

**M08 / J03 → [CLI10](architecture/Systems.md) · Assistant shopping IA** — F150–153، مستقل وظيفياً عن CLI04 وCLI07. اختبار مستقبلي: رفض الكاميرا، بحث نصي بحد سعر صارم ومقاس، واستبعاد غير المتاح والمجهول السعر والأصل عند طلب بدائل.

**[SYS-01-D02](architecture/Systems.md) · Client** — اعتماد جرد متجدد من 38 وظيفة لا قبول برمجي. تبقى مطابقة المعايير الـ88 وتوزيع الوظائف على القنوات الثلاث مفتوحين.

**[SYS-02-D01](architecture/Systems.md) · Vendeur** — SEL01–14، F035–057 وF154–169. اختبار مستقبلي: بيع خارجي متزامن مع حجز مريم، منع التخصيص المزدوج وعدم احتساب عمولة آلية. لا تنفيذ.

## SYS-02 · مراجعة عكسية | Revue vendeur V2.4
توجيه أولي حسب الغرض إلى [الجرد](architecture/Systems.md)، لا تغطية كاملة لكل بند ولا تنفيذ. كل رابط يفتح الوثيقة الأصلية؛ ابحث بالمعرّف. حتى S158 موزعة على ملفات لا Acceptance وحده.

|Critères|Périmètre principal|قيد للمراجعة / Point à vérifier|
|---|---|---|
|[S01](journeys/seller/Acceptance.md)|SEL02/HQ01|أهلية المؤسسة والممثل وحساب الصرف|
|[S02](journeys/seller/Acceptance.md)|HQ04|تحقق وثائقي من التكلفة لا تعريفة عامة|
|[S03](journeys/seller/Acceptance.md)|HQ02/TR01|سبب الرجوع وأدلته والاعتراض|
|[S04](journeys/seller/Acceptance.md)|WH08/HQ03|عزل المتضرر وعدم تكرار التعويض|
|[S05](journeys/seller/Acceptance.md)|SEL05/CLI03|اكتمال خصائص العرض والتصعيد|
|[S06](journeys/seller/Acceptance.md)|SEL09/CLI05|مهمة واحدة لكل تأكيد ورفض المتغير الخاطئ|
|[S07](journeys/seller/Acceptance.md)|SEL05/SEL13|منع تعارض آخر قطعة قبل البيع|
|[S08](journeys/seller/Acceptance.md)|HQ03/TR01|الباقي فقط وفصل أرصدة التسوية|
|[S09](journeys/seller/Acceptance.md)|SEL08/HQ03|قيود الاقتطاع وتمويل المعدات|
|[S10](journeys/seller/Acceptance.md)|HQ02/SEL02|الاعتراض وفصل مؤشرات الثقة|
|[S11](journeys/seller/Acceptance.md)|SEL11/CLI07|إجابات من الكتالوج|
|[S12](journeys/seller/Acceptance.md)|CLI03/SEL04|ربط المحتوى بالعرض|
|[S13](journeys/seller/Acceptance.md)|SEL07/SEL12|مصدر الزيارة ومنع ازدواج الإسناد|
|[S14](journeys/seller/Acceptance.md) [S15](journeys/seller/Acceptance.md)|SEL12/SEL03|تقارير قابلة للتصدير وتنبيه نقص المخزون|
|[S16](journeys/seller/Acceptance.md)|HQ06/SEL10|صيانة وجرد وأقساط واسترجاع الجهاز|
|[S17](journeys/seller/Acceptance.md)|SEL08/HQ03|بداية الفوترة عند التفعيل لا التسجيل|
|[S18](journeys/seller/Acceptance.md)|HQ08|طلب توريد اختياري|
|[S19](journeys/seller/Acceptance.md)|HQ01|مسار قانوني بديل للدراسة فقط|
|[S20](journeys/seller/Acceptance.md)|HQ01|قياس نتائج التجربة|
|[S21](journeys/seller/SJ-01.md) [S22](journeys/seller/SJ-01.md) [S23](journeys/seller/SJ-01.md) [S24](journeys/seller/SJ-01.md)|SEL01/SEL02|اكتساب وتوضيح رسوم وحيازة وتقليل البيانات|
|[S25](journeys/seller/Seller-Club.md) [S26](journeys/seller/Seller-Club.md) [S27](journeys/seller/Seller-Club.md) [S28](journeys/seller/Seller-Club.md) [S29](journeys/seller/Seller-Club.md)|SEL01/HQ02|دعوات وعضوية مستقلة وإشراف وردود|
|[S30](journeys/seller/Seller-Club.md)|SEL12/HQ01|مقارنة قنوات الاكتساب|
|[S31](journeys/seller/Seller-Club.md) [S32](journeys/seller/Seller-Club.md)|HQ02/IT01|ملف خاص وتصعيد وعزل المرفقات|
|[S33](journeys/seller/Seller-Club.md) [S34](journeys/seller/Seller-Club.md) [S35](journeys/seller/Seller-Club.md) [S36](journeys/seller/Seller-Club.md)|HQ08/SEL01|طلب وعرض بإصدار وموافقة وتجميع سري|
|[S37](journeys/seller/Inbound.md) [S38](journeys/seller/Inbound.md)|HQ06/SEL08|محضر جهاز وأقساط غير مكررة|
|[S39](journeys/seller/Inbound.md) [S40](journeys/seller/Inbound.md)|SEL05/SEL06|هوية الوحدة والبيان والمزامنة|
|[S41](journeys/seller/Inbound.md)|WH03/SEL06|فصل المقبول والمعزول والناقص|
|[S42](journeys/seller/Inbound.md)|CLI05/HQ03|لا تسبيق على التحويل الداخلي|
|[S43](journeys/seller/SJ-01.md) [S44](journeys/seller/SJ-01.md) [S45](journeys/seller/SJ-01.md)|SEL02/HQ01|تأهيل وزيارة وعينات وتكوين وفصل أسباب التعثر|
|[S46](journeys/seller/SJ-01.md) [S47](journeys/seller/SJ-01.md) [S48](journeys/seller/SJ-01.md) [S49](journeys/seller/SJ-01.md)|SEL02/SEL08|تبديل المؤسسة والعلامة والفرع ورسوم المتجر|
|[S50](journeys/seller/SJ-02.md) [S51](journeys/seller/SJ-02.md) [S52](journeys/seller/SJ-02.md) [S53](journeys/seller/SJ-02.md) [S54](journeys/seller/SJ-02.md) [S55](journeys/seller/SJ-02.md)|IT01/SEL02|إثبات التمثيل وإبطال التفويض حتى عند المزامنة|
|[S56](journeys/seller/SJ-02.md) [S57](journeys/seller/SJ-02.md) [S58](journeys/seller/SJ-02.md)|SEL05/CLI04|حياد السعر والمنشأ وعدم دمج العلامات|
|[S59](journeys/Social-Commerce.md) [S60](journeys/Social-Commerce.md) [S61](journeys/Social-Commerce.md) [S62](journeys/Social-Commerce.md)|SEL07/CLI03|اكتشاف غير ممول وحدود مواضع الإعلان|
|[S63](journeys/Social-Commerce.md) [S64](journeys/Social-Commerce.md) [S65](journeys/Social-Commerce.md) [S66](journeys/Social-Commerce.md)|SEL05/SEL04|عروض مستقلة وترخيص المحتوى وثبات الرابط|
|[S67](journeys/seller/Pricing.md) [S68](journeys/seller/Pricing.md) [S69](journeys/seller/Pricing.md) [S70](journeys/seller/Pricing.md)|SEL07/SEL11|استقلال السعر ووعد الإعلان ومصدر التمويل والربحية|
|[S71](journeys/seller/Pricing.md) [S72](journeys/seller/Pricing.md)|SEL12|إسناد البيع وقياس المحتفظ به|
|[S73](journeys/seller/SJ-02.md) [S74](journeys/seller/SJ-02.md)|SEL07/CLI07|إعدادات الإعلان وقيود الدفعة المعنية|
|[S75](journeys/seller/SJ-02.md)|HQ02|تشخيص سبب التعثر|
|[S76](journeys/seller/SJ-02.md) [S77](journeys/seller/SJ-02.md) [S78](journeys/seller/SJ-02.md) [S79](journeys/seller/SJ-02.md)|SEL02/HQ06/SEL08|إيقاف النشاط وتسليم الأجهزة واستمرار الالتزامات|
|[S80](journeys/seller/SJ-02.md) [S81](journeys/seller/SJ-02.md) [S82](journeys/seller/SJ-02.md) [S83](journeys/seller/SJ-02.md)|HQ02/SEL02|صحة المتجر وإجراءات متناسبة واعتراض مستقل|
|[S84](journeys/seller/SJ-03.md) [S85](journeys/seller/SJ-03.md) [S86](journeys/seller/SJ-03.md)|SEL01/SEL02|تأهيل ونسخة عقد واعتماد المحتوى وفصل العضوية|
|[S87](journeys/seller/SJ-03.md) [S88](journeys/seller/SJ-03.md)|SEL02/CLI01|رموز الفرع والعرض وحقوق الملصق|
|[S89](journeys/seller/SJ-03.md) [S90](journeys/seller/SJ-03.md) [S91](journeys/seller/SJ-03.md) [S92](journeys/seller/SJ-03.md) [S93](journeys/seller/SJ-03.md)|SEL02/CLI07|واجهة المتجر والدردشة ومنع التحويل دون عقاب آلي|
|[S94](journeys/seller/SJ-03.md) [S95](journeys/seller/SJ-03.md)|SEL02/SEL11|قوالب ومسودة بناء متجر قابلة للمراجعة|
|[S96](journeys/seller/SJ-03.md) [S97](journeys/seller/SJ-03.md) [S98](journeys/seller/SJ-03.md) [S99](journeys/seller/SJ-03.md) [S100](journeys/seller/SJ-03.md) [S101](journeys/seller/SJ-03.md) [S102](journeys/seller/SJ-03.md) [S103](journeys/seller/SJ-03.md)|SEL02/HQ01|هوية ثابتة وحقوق العلامة والثقة وتغيير السيطرة والمنشأ|
|[S104](journeys/seller/SJ-03.md) [S105](journeys/seller/SJ-03.md) [S106](journeys/seller/SJ-03.md) [S107](journeys/seller/SJ-03.md) [S108](journeys/seller/SJ-03.md) [S109](journeys/seller/SJ-03.md)|SEL04/IT03|معاينة وفحص وإصدارات وحقوق وجدولة|
|[S110](journeys/seller/SJ-03.md)|WH04|محطة تصوير للدراسة|
|[S111](journeys/seller/SJ-04.md) [S112](journeys/seller/SJ-04.md) [S113](journeys/seller/SJ-04.md)|SEL05/SEL10|متغيرات وهوية فردية، الطباعة لا تثبت الإلصاق|
|[S114](journeys/seller/SJ-04.md) [S115](journeys/seller/SJ-04.md) [S116](journeys/seller/SJ-04.md)|SEL05/SEL09|حجز ومسح مطابق وتعارض آخر قطعة|
|[S117](journeys/seller/SJ-04.md) [S118](journeys/seller/SJ-04.md) [S119](journeys/seller/SJ-04.md) [S120](journeys/seller/SJ-04.md)|SEL06/WH03|بيان مختوم وفروقات واستعادة الربط|
|[S121](journeys/seller/SJ-04.md) [S122](journeys/seller/SJ-04.md) [S123](journeys/seller/SJ-04.md)|WH03/HQ07|وصل حيازة لا قبول محتوى وتوقف سلامة|
|[S124](journeys/seller/C26-Point.md) [S125](journeys/seller/C26-Point.md) [S126](journeys/seller/C26-Point.md) [S127](journeys/seller/C26-Point.md) [S128](journeys/seller/C26-Point.md)|TR03/HQ03|صلاحيات النقطة وإثبات الاستلام وقيود المال والطباعة|
|[S129](journeys/seller/C26-Point.md) [S130](journeys/seller/C26-Point.md) [S131](journeys/seller/C26-Point.md) [S132](journeys/seller/C26-Point.md) [S133](journeys/seller/C26-Point.md) [S134](journeys/seller/C26-Point.md)|TR03/CLI08|تحقق المستلم والرموز وتحديد الموقع واختبار الرص الميداني|
|[S135](journeys/seller/C26-Point.md) [S136](journeys/seller/C26-Point.md) [S137](journeys/seller/C26-Point.md)|CLI08/CLI09/WH08|إيداع وتحديثات وفحص وقرار منفصل|
|[S138](journeys/seller/Refund-Plan.md) [S139](journeys/seller/Refund-Plan.md) [S140](journeys/seller/Refund-Plan.md) [S141](journeys/seller/Refund-Plan.md) [S142](journeys/seller/Refund-Plan.md)|HQ03/CLI06|توزيع الرد ومنع الازدواج ومطابقة الحالات المجهولة|
|[S143](journeys/seller/SJ-04.md) [S144](journeys/seller/SJ-04.md) [S145](journeys/seller/SJ-04.md)|TR01/HQ02|توقيت وإعادة محاولة وحقوق الإرجاع|
|[S146](journeys/seller/SJ-04.md) [S147](journeys/seller/SJ-04.md)|CLI08/TR01/HQ03|جمع منزلي وفصل التكاليف|
|[S148](journeys/seller/SJ-04.md) [S149](journeys/seller/SJ-04.md) [S150](journeys/seller/SJ-04.md)|WH08/SEL05|تخزين بإذن وإعادة بيع مؤهلة وتنبيه انتهاء المدة|
|[S151](journeys/seller/SJ-04.md) [S152](journeys/seller/SJ-04.md) [S153](journeys/seller/SJ-04.md) [S154](journeys/seller/SJ-04.md)|TR01/WH08|محاولات وعودة فعلية وشحنة جديدة دون تبديل المشتري|
|[S155](journeys/seller/SJ-04.md) [S156](journeys/seller/SJ-04.md) [S157](journeys/seller/SJ-04.md) [S158](journeys/seller/SJ-04.md)|TR02/SEL06/HQ03|طلب جمع متعدد الحاويات وفاتورة مستقلة عن التسليم|

**[SYS-03-D01](architecture/Systems.md) · Tests futurs** — رفض إدارة قسم آخر من اللوحي والويب، منع أوامر الشاشة الجدارية، مسح CT40 ومحطة لنفس المهمة لا يولّدان تأكيدين. غير منفذة.

**[SYS-03-D02](architecture/Systems.md) · Rejeu à réaliser** — WH05/WH03/WH16 : قارن القارئ الثابت ببديل محمول بنفس الطرود؛ راقب زمن الطرد وأخطاء المسح والراحة، وجرّب تسليم الوردية وتعطل الطابعة دون تكرار. لم يختبر ميدانياً.

**[SYS-03-D03](architecture/Systems.md) · WH17 / F245–259** — تجربة مستقبلية: تنبيه وطلب يدوي لنفس النقص أثناء جولة قائمة، ثم تسليم جزئي. لا مضاعفة للمهمة أو إضافة قبل الاستلام؛ الباقي ظاهر. إعادة طباعة تستهلك ملصقاً لا شحنة جديدة. لم تنفذ.

**[SYS-03-D04](architecture/Systems.md) · F260–277 / Rejeu** — لا تسليم متزامن لنفس الجهاز لشخصين، ولا توريث الجلسة أو مسح المعلق؛ يعزل الجهاز غير المطابق ويستلم التالي بديلاً مؤهلاً. إصلاح لا يعيد صلاحية ملغاة. اختبارات مستقبلية فقط.

**[SYS-03-D05](architecture/Systems.md) · WH18 F278–290** — قبول مستقبلي: محطة متصلة بممر غير آمن لا تبدأ؛ تعطل ميزان يوقف المهام التي تتطلبه دون تعميم؛ تسليم وردية بحاوية معلقة لا يؤكد وصولها ولا يصفر عمرها. غير مختبر.

**[SYS-03-D06](architecture/Systems.md) · F291–311** — قبول مستقبلي: تأخر مسح وبلاغ عامل عن نفس الحاوية لا ينتجان فقداً مثبتاً أو لومًا؛ بقاء مسؤول متابعة عند غياب البديل؛ منع قراءة ملف مالي عبر رابط لوجستي؛ تكرار عطل يفتح تحسيناً لا يغلق الحالات تلقائياً. محاكاة cases مرجع جزئي فقط.

**[SYS-04-D01](architecture/Systems.md) · Choix du service** — F314–315 وF348–349: ناقل أرخص خارج التغطية يُستبعد؛ اختيار خدمة الجمع لا يخول أنيس إصدار بوليصة مريم؛ لا تسوية بمجرد إشعار تسليم. شروط قبول مستقبلية فقط.

**[SYS-04-D02](architecture/Systems.md) · Rejeu à prévoir** — مهلة مجهولة ثم قبول متأخر: لا حجز ثان. طرد ملصق: يرفض الخروج بالرمز القديم. طرد مستلم: لا نقل رقمي للعهدة وحده. فرق تكلفة الناقل لا يغير تحصيل مريم. اختبارات مستقبلية غير منفذة.

**[SYS-04-D03](architecture/Systems.md) · Rejeu futur** — F361–367 مع F200–204 وF354–356: عبوة فارغة لا تنشئ شحنة، غلاف تالف يُستبدل لنفس المحتوى ويرفض الإصدار القديم، تغيير الناقل لا يضاعف الطرد أو التحصيل، تقسيم غير معتمد يوقف التحرير. غير مختبر.

**[SYS-04-D04](architecture/Systems.md) · Collecte / F368–377** — اختبار مستقبلي: استبعاد الاستراحة والإغلاق المؤقت والتحقق من المفوض عند التسليم. خمسة متوقعة وثلاثة مقبولة: الوصل والوارد بالطريق ثلاثة، اثنان لدى التاجر بأسبابهما. تغيير القناة لا ينشئ عهدتين. لم ينفذ.

**[SYS-04-D05](architecture/Systems.md) · Rejeu F378–383** — رفض رمز معاد أو مهمة فرع آخر وتفويض ألغي بعد البدء. اختلاف الختم يمنع القبول المجمع. انقطاع بعد التأكيد: استرجاع الوصل الأصلي دون نقل ثانٍ. شروط غير مختبرة.

**SYS-04-D06 / TR04** — اختبار مستقبلي: جولة فردية ثم ثنائية؛ منسق بلا إذن تحصيل يُرفض. تبديل سائق ومركبة أثناء الانقطاع لا ينقل العهدة تلقائياً. مزامنة مزدوجة لا تكرر التحصيل ولا تخفي فرق الإغلاق.

**SYS-04-D07 / CT01–10** — اختبارات مستقبلية: منسق موقعين يرفض إسناد مركبة متزامنًا؛ تأخر جاهزية الحمولة مقابل تأخر المركبة دون إدانة تلقائية؛ فقد اتصال لا يثبت التوقف؛ تسليم وردية بحادث مفتوح وفرق تحصيل لا يتيح التسوية.

**SYS-04-D01.1 · F412–418** — قبول مستقبلي: نفس العنوان لمشترك وغير مشترك؛ منع التوصيل المنزلي الخاص للثاني افتراضياً وقبول نقله لنقطة. رفض مهمة داخلية تخرق الحجز؛ آخر سعة لطلبين متزامنين لا تحجز مرتين؛ بديل لا يفي بالموعد يصعّد؛ مجموع حصص الرحلة يطابق تكلفتها.

**PAY-IDEA-01 / F419–428** — مراجعة SYS-05 والمالية: طلب 80 وتسبيق 5، نقطة تقبض 75 لا 80؛ سباق مع دفع عن بعد؛ انقطاع بعد القبض؛ نقطة طرود فقط ترفض الصرف؛ رمز الطرد لا يصرف مالاً؛ تحويل معلق يمنع الصرف النقدي؛ دفع الغير ورجوع جزئي بلا مصادرة آلية. اختبارات مستقبلية.

**SYS-04-D08 / YMS01–12** — اختبارات مستقبلية: تعارض حجز رصيف ثم تعطله؛ ناقل خارجي يفرغ ولا يحق إعادة تكليفه تلقائياً؛ زيارة مزدوجة ببيانين وعهدتين؛ تحميل مكتمل مع إذن ملغى أو ختم مخالف يمنع الخروج التجاري لا الإخلاء.

**SYS-04-D09 / FLT01–12** — قبول مستقبلي: تعارض زيارة وجولة على نفس المركبة، منع كشف تفاصيل زيارة لغير المخول، حجب الإسناد عند انتهاء وثيقة إلزامية أو غياب الاعتماد الفني، تبديل مركبة دون ضياع العهدة، مطابقة التكلفة المشتركة مرة واحدة.

**SYS-04-D10 / GEO01–11** — اختبارات لاحقة: GPS مرفوض مع عنوان يدوي صالح، شراء للغير من ولاية أخرى، دبوس متعارض دون تغيير صامت، تغطية بلا قدرة قبل التسبيق، وآخر موقع قديم لا يظهر كحي. إفادة المؤسس: في تجربته طُلب العنوان الكامل وكان الاتصال عند الوصول وعدم الرد من أسباب الرجوع. D11 مقترح: تنبيه مسبق وفصل غياب الرد عن خطأ العنوان والرفض؛ لا تعميم على كل ناقل.

**SYS-04-D11 / DLV01–18** — اختبارات مستقبلية: دفع كشك بعد القطع؛ تنافس على آخر فترة؛ تعديل لم يؤكده الناقل؛ غياب الرد دون زيارة لا يثبت الرفض؛ تحويل لنقطة مع بقية تحصيل؛ نقطة مغلقة وقت الوصول؛ تزامن السحب مع انتهاء المهلة. لا مهلة رقمية معتمدة.

**SYS-04-D03.1** — اختبار مستقبلي: RETOUR قبل أول تسليم يستدعي تحققاً دون اتهام؛ رجوع غير مسلّم بإغلاق أصلي؛ فقدان شريط الإرجاع؛ إعادة إغلاق موثقة؛ QR حملة لا ينجز استلاماً؛ انتهاء الحملة أثناء الوردية.

**D12.15 / SYS-05** — اختبار مستقبلي: إيداع مرتجع مؤهل بنفس المرجع دون فتح أو تجربة بالنقطة؛ الوصل لا يثبت قبول الرد المالي.
