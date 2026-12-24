# API · Walking Skeleton التجريبي

نقطة الدخول [src/main.ts](src/main.ts) (NestJS/TypeScript) فيها مساران فقط:

- `GET /api/health` — صحة الخدمة، دائماً في وضع `demo`.
- مسارات `/api/skeleton/orders` — **معطّلة افتراضياً**، وتُفتح فقط في التطوير المحلي بشرطين معاً: `NODE_ENV=development` و`C26_ENABLE_DEMO_SKELETON=1` ([src/core/demo-gate.js](src/core/demo-gate.js))، وتربط على `127.0.0.1` في هذي الحالة.

## النواة التجريبية

`src/core/runtime.js` ورفقاءه وحدات في الذاكرة: مخزون قطعة تجريبية واحدة، دورة طلب (`AWAITING_CONFIRMATION` → `CONFIRMED` → `READY_FOR_HANDOVER` → `IN_TRANSIT_SIMULATED`)، مهمة مستودع، وحالة نقل — الكل بمحاكاة C26 Pay ترجع `MATCHED` أو `UNKNOWN`، و`UNKNOWN` لا تعني نجاحاً ولا فشلاً.

- رأس `x-demo-role` (`warehouse_operator` / `transport_operator`) **موش مصادقة**، هو مجرد مفتاح باب للديمو.
- الحالة تضيع عند إعادة التشغيل. الاختبارات: `pnpm test` من الجذر يشغّل `src/core/*.test.js`.
- الشرح المرجعي الكامل في [Walking Skeleton](../../docs/architecture/Walking-Skeleton.md) وفهرس الأرشيف في [docs/archive/walking-skeleton](../../docs/archive/walking-skeleton/README.md).

هذي مرجع مقارنة `DEMO_ONLY`، لا API إنتاجي ولا أساس نشر.
