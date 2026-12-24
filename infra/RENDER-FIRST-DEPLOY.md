# أول نشر على Render — من الصفر

الهدف: خدمة `click26-dev-api` تخدم `GET /api/health` و`GET /api/catalog/products`
بمعطيات من Supabase. لا تنشئ قاعدة بيانات على Render، ولا تلمس R2.

## 0 · قبل Render (Supabase، دقيقتان)

`click26-core-dev` → **Settings → Database → Connection string → Transaction pooler** (المنفذ `6543`).
انسخ السلسلة كاملة في مكان مؤقت. **لا ترسلها في محادثة ولا في Git.**

## 1 · الخدمة

1. <https://dashboard.render.com> → سجّل الدخول بحساب GitHub.
2. **New +** → **Blueprint** (وليس *Postgres* ولا *Static Site*).
3. اختر المستودع `Click26`، والفرع **`arena/85b92e77-click26`**.
   `main` لا يحوي وحدة الكتالوج بعد، فالنشر منه يعطي 404 على `/api/catalog/products`.
4. Render يقرأ `render.yaml` ويعرض خدمة واحدة `click26-dev-api` (Starter، Frankfurt).
   إن سأل عن `CORE_DATABASE_URL` فالصق السلسلة الآن؛ وإن لم يسأل فاتركها وانتقل للخطوة 3.
5. **Apply** (أو *Create*).

## 2 · المتغيّر الوحيد

**Environment** → `CORE_DATABASE_URL` → الصق سلسلة الـpooler → **Save changes**.
هذا وحده يكفي: `commerce` و`catalog` و`identity` و`audit` كلها في نفس مشروع Supabase.

## 3 · النشر

**Manual Deploy → Deploy latest commit**. في السجل:
`preDeployCommand` يشغّل `migrate:catalog` ثم `migrate:commerce` ثم `migrate:identity`،
وبعدها يبدأ الخدمة وتصير healthy على `/api/health`.

## 4 · التحقّق (من المتصفح)

- `https://click26-dev-api.onrender.com/api/health` → `{"service":"Click26","status":"ok",...}`
- `https://click26-dev-api.onrender.com/api/catalog/products` → خمسة منتجات من PostgreSQL.

## 5 · بعد ذلك فقط

`CATALOG_API_URL` في خدمة المتجر يشير إلى عنوان الـAPI (يُضاف عند نشر المتجر)،
و`FIN_LEDGER_DATABASE_URL` عند نشر خدمة FIN، و`S3_*` عند مهمة رفع الوسائط.

## إن تعثّر شيء

| العَرَض | السبب المرجّح | الحل |
|---|---|---|
| `CORE_DATABASE_URL (or …) is required in production` | المتغيّر ناقص | أضِفه في Environment وأعد النشر |
| فشل `preDeployCommand` عند `pg_advisory_xact_lock` | pooler في وضع transaction | استعمل مؤقتاً اتصال `5432` المباشر ثم أرجع الـpooler |
| `/api/catalog/products` يرجّع 404 | الخدمة منشورة من `main` | غيّر الفرع في **Settings → Build & Deploy** |
| المنتجات فارغة | `seed:catalog` لم يُشغَّل | Render Shell: `pnpm seed:catalog` |
