# API Contracts · Sprint 0 / contract version 1

حزمة عقود بيانات منطقية مشتركة بين الحدود، بصيغة JSON Schema 2020-12 مع واجهة runtime/type declarations. لا تربط هذه الصيغة العقود بـOpenAPI أو Protobuf أو Avro أو Kafka أو أي ناقل.

## المراجع والترابط

- `correlationId` ثابت عبر الرحلة؛ `messageId` يعرّف الرسالة، و`causationId` اختياري لمرجع السبب.
- `idempotencyKey` ثابت للعملية المنطقية عند الإعادة. المفتاح نفسه مع العملية والمراجع والحمولة نفسها يعيد النتيجة المسجلة؛ إعادة استعماله بمحتوى مختلف تُرفض دون أثر إضافي.
- `FlowReferences` تجمع مراجع `orderId`, `unitIds`, `containerIds`, `parcelPassportId`, `shipmentId`, و`financialFileId`. كل معرف opaque نصي غير فارغ وخالٍ من المسافات؛ لا يفرض العقد UUID أو طريقة توليد. تضاف المراجع عندما ينشئها أو يؤكدها مالك الحد، وغيابها لا يثبت اكتمال أي مرحلة.

## حالات النتيجة

`Success` نجاح نهائي؛ `Rejected` رفض نهائي مع `reasonCode`؛ `Pending` قبول غير نهائي وخطوته الآمنة `Poll` على الأمر نفسه؛ `Unknown` نتيجة لا يمكن إثباتها بعد انقطاع وخطوتها `Reconcile` باستخدام المرجع والمفتاح نفسيهما، لا إعادة أثر بمفتاح جديد. الحالة المجهولة لا تعني النجاح أو الفشل.

العقد هنا logical contract v1 لا قرار تخزين أو بروتوكول إنتاج، ولا يتضمن بيانات مالية حقيقية أو تكاملاً أو مزوداً. `CODEOWNERS` يطلب مراجعة `@issamweldlatifa-gif`؛ الإلزام يحتاج تفعيل Branch Protection ومراجعات CODEOWNER في GitHub.
