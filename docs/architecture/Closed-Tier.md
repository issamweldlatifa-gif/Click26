# الطابق المغلوق · كيفاش يخدم بلا عنوان عام

> سؤال متكرّر: «كيفاش نستعملو شبكة مغلقة كان ما فمّاش رابط؟» — الجواب في هذه الوثيقة.
> المرجع: [Render · Private Services](https://render.com/docs/private-services)،
> [Render · Private Network](https://render.com/docs/private-network)،
> [Supabase · Network Restrictions](https://supabase.com/docs/guides/platform/network-restrictions).
> آخر تحديث: 〔2026-12-24〕.

## 1 · كلمة «مغلق» عندها زوز معاني مختلفين

| المعنى | شنو يعني تقنياً | مثال عندنا |
|---|---|---|
| **ما تتلقاش** | ما عندوش عنوان عام؛ غير آلات نفس الشبكة تنجّم تعيّطلو | Render Private Service (`type: pserv`) |
| **تتلقى أما مقفولة** | عندها عنوان عام، أما لازم تشفير + كلمة سر + صلاحيات | قاعدة Supabase Postgres |

الخلطة بيناتهم هي أصل اللبس: «الشبكة المغلقة» في Render ما تغطّيش القاعدة، خاطر القاعدة مو في Render.

## 2 · الحكاية: دار، غرفة، وشارع

- **Render = دار** فيها غرف. `storefront` و`api-public` عندهم **باب على الشارع**. `pserv` غرفة **بلا باب على الشارع**: توصلها غير من الممرّات الداخلية (نفس الـworkspace ونفس المنطقة — Frankfurt).
- **Supabase = دار أخرى في مدينة أخرى**. القاعدة ثمّة. كي `api` يقرا منها، الطلب يخرج من دار Render ويمشي في **الشارع العام** ويوصل لباب Supabase.
- الممرّات الداخلية متاع Render ما تمشيش في الشارع، فما تحميش هالمقطع.

**اللي يحمي المقطع هذا:** `sslmode=verify-full` (تشفير)، كلمة سر قوية، دور قاعدة مقيّد (مو owner)، وتدوير المفاتيح. يعني: **توصلها، أما ما تفتحهاش**.

## 3 · جدول: شكون ينجّم يوصل لشنو

| الوجهة | من المتصفّح؟ | من خدمة أخرى في Render؟ | من تليفونك عبر Tailscale؟ |
|---|---|---|---|
| `storefront` (web) | ✅ | ✅ | ✅ |
| `api-public` (web) | ✅ | ✅ | ✅ |
| `pserv` مغلوق | ❌ | ✅ (اسم داخلي) | ❌ (Tailscale ما تدخلش لشبكة Render) |
| Supabase Postgres | ❌ (ماشي متصفّح) | ✅ عبر الشارع العام | ✅ كان الـallowlist تسمح |
| خدمة في VPS عندك داخل tailnet | ❌ | ❌ | ✅ |

## 4 · ثلاث طرق لاستعمال حاجة مغلوقة

**① آلة ← آلة (العنوان داخلي).**
`click26-dev-api-seller-a1b2:10000` يحلّ غير داخل الـworkspace. `api-public` هي اللي تعيّط، وهي اللي ترجّع الجواب للمتصفّح.

**② إنت ← بوّابة واحدة (login).**
تفتح `https://<api-public>/seller`، تسجّل الدخول، والبوّابة تعيّط داخلياً لـ`seller-portal` وترجّعلك الصفحة. من الإنترنت، `seller-portal` ما موجودش.

**③ إنت ← Tailscale (نفق).**
العنوان `100.x.y.z` يخدم غير لتليفونات/أجهزة في الـtailnet. هذا الخيار يلزمه ماشين تملكها أنت (VPS ولا لابتوب)، مو خدمة `pserv` في Render.

## 5 · البلورة المقترحة

```
الإنترنت
   ├── storefront      (web, عام)       ← الحريف
   └── api-public      (web, عام)       ← البوّابة الوحيدة + جلسة تسجيل
             │ ممرّات Render الداخلية
             ├── api-seller    (pserv)
             ├── seller-portal (pserv)
             ├── api-ops       (pserv)
             └── hq-admin      (pserv)
```

**قاعدة ثابتة:** `storefront` و`api-public` برك عندهم عنوان عام. الباقي `pserv`.

**ملاحظة أمنية:** الشبكة الداخلية في Render **ثقة على مستوى الـworkspace** — أي خدمة تنجّم توصل لأي خدمة. لهذا لازم **تسجيل دخول في التطبيق** فوق الحماية بالشبكة.

**الكلفة:** `pserv` ما عندهاش خطة مجانية — من **$7/شهر** لكل خدمة. البوّابة = `api-public` الموجودة (ما تزيد خدمة). أول وحدة مغلوقة (بائع): `$14/شهر`.

## 6 · شنو يتبدّل في المستودع

خدمة مغلوقة في `render.yaml`:

```yaml
  - type: pserv
    name: click26-dev-api-seller
    runtime: node
    region: frankfurt
    plan: starter
    branch: main
    autoDeployTrigger: off
    buildCommand: pnpm install --frozen-lockfile --filter @c26/api-seller... && pnpm --filter @c26/api-seller build
    startCommand: pnpm --filter @c26/api-seller start
```

والبوّابة تاخذ العنوان الداخلي من Render نفسو (بلا ما نكتبو IP):

```yaml
      - key: SELLER_API_URL
        fromService:
          type: pserv
          name: click26-dev-api-seller
          property: hostport
```

⚠️ أي تعديل في `render.yaml` يلزمه تعديل `scripts/check-platform.mjs` في نفس الـcommit، وإلا الحارس يطيح.

## 7 · قاعدة البيانات: ثلاثة خيارات

| الخيار | كيفاش | الكلفة | متى |
|---|---|---|---|
| **أ · قبول الوضع** | TLS + كلمة سر قوية + دور مقيّد + تدوير | $0 | توّا |
| **ب · Network Restrictions** | allowlist CIDR في Supabase | يلزم IP ثابت (Render dedicated ~$100/شهر، ولا proxy ثابت) | غالي على حجمنا |
| **ج · Render Postgres** | عنوان داخلي تلقائي، ما يخرجش للشارع | من $7/شهر + نسخ علينا | كي يتحلّ المال |

**المعتمد:** **أ** توّا (وهو أصلاً في متطلّبات الدوسي T5 وT10)، و**ج** بعد رفع HOLD. الخيار **ب** ما يستحقّش بلا IP ثابت.

## 8 · الحدود

- Tailscale ما توصلش لأي خدمة داخل Render: هي نفق لأجهزتك، مو للشبكة الداخلية متاع مزوّد.
- `pserv` ما تخدمش مع موقع static site (المواقع الثابتة مو على الشبكة الداخلية).
- خدمة مجانية في Render تنجّم **تعيّط**، ما تنجّمش **تستقبل**.
- المال يبقى HOLD: هذه الوثيقة معمارية نشر، ما ترفعش أي بوابة.
