# Platform Scaffold · SAD V1.1

> **لقطة تاريخية.** الحالة الحالية في [STATUS](../STATUS.md) والخطة في [PLAN](../PLAN.md).

**الحالة:** Scaffold تحضيري Phase 0؛ المجلدات وملفات README والفحص البنيوي لا تعني أن خدمة أو مجموعة نشر أو بنية تحتية قد بُنيت أو نُشرت.

## مجموعات النشر الخمس المستهدفة

| مجموعة النشر | المسارات المستهدفة | ملاحظة |
|---|---|---|
| Client Domain (SYS-01) | `apps/client-web/` و`apps/client-mobile/` | مجموعة منطقية واحدة؛ مخرج الويب Edge/CDN وحزم Android/iOS مستقلة. |
| Seller | `apps/seller-portal/` | مجموعة مستهدفة، لا نشر حالي. |
| WMS | `apps/wms-app/` | مجموعة مستهدفة، لا نشر حالي. |
| Point & Transport | `apps/point-transport/` | مجموعة مستهدفة، لا نشر حالي. |
| HQ | `apps/hq-admin/` | مجموعة مستهدفة، لا نشر حالي. |

## حدود الخدمات الخلفية السبعة

`services/iam-auth/` (IAM/MDM)، `services/commerce-orders/`، `services/fin-ledger/`، `services/wms-core/` (WMS/WES)، `services/tms-point/` (TMS/Point)، `services/media-ai/`، و`services/notify-audit/`. هذه حدود ملكية مستقبلية موثقة، وليست خدمات قابلة للتشغيل؛ لا قواعد بيانات أو Topics أو SDKs أو موصلات أضيفت.

`services/fin-ledger/policies/` يحجز مكاناً منفصلاً لقواعد الآجال والضرائب المؤجلة عن محرك القيود. لا يحسم هذا المسار J42 ولا يضع معدلات أو سياسات تشغيلية.

## الحزم والبنية والاختبارات

- `packages/api-contracts/`: بدأ Sprint 0 عقداً منطقياً version 1 للمراجع والأوامر والنتائج والأحداث، مع JSON Schema 2020-12 واختبارات runtime؛ لا يختار ذلك transport أو broker. `packages/ui-kit/` و`packages/shared-utils/` ما زالتا حدوداً وصفية فقط.
- `infra/terraform/`, `infra/kubernetes/`, `infra/helm/`, `infra/istio/`: أماكن توثيقية فقط؛ لم يُختر مزود سحابي أو تخزين (R2/S3 وغيرهما مفتوح)، ولم تُنشأ بنية.
- `tests/e2e-rejeu/`: اختبار عقدي Sprint 0 بمُحاكيات لمسار CLI03→CLI08؛ لا يثبت سلوكاً تجارياً أو قبولاً تنفيذياً، ويبقى المسار الكامل غير مختبر.

يظل Microkernel/Plugins/Cells وOutbox/Kafka/Temporal توجهاً معمارياً في SAD V1.1، لا دليلاً على تنفيذ أو تشغيل هذه المكونات. تبقى GOV-INV-01 واختبارات القبول مفتوحة بالتوازي.

## المرجع التجريبي الحالي

لا يُنقل Walking Skeleton ولا يُكسر البناء: `apps/api/src/core/` يبقى `DEMO_ONLY` ومقيداً افتراضياً، ومرجعه [`docs/architecture/Walking-Skeleton.md`](Walking-Skeleton.md). هذا الفهرس لا يغيّر سلوكه ولا يحوله إلى خدمة إنتاجية.

## الحماية والتمويل

`CODEOWNERS` مسودة مراجعين للمسارات الحساسة فقط؛ لا تفرض حماية حتى تفعيل Branch Protection والمراجعات الإلزامية في GitHub. وتبقى J42 مفتوحة: لا تداول مالي حقيقي ولا صرف أو ربط دفع إنتاجي قبل الموافقات المهنية وإغلاق بوابات القبول المحددة.
