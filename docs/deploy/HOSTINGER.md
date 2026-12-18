# تثبيت SWG360 على Hostinger (Docker Manager + Traefik)
# Installing SWG360 on a Hostinger VPS (Docker Manager + Traefik)

> الملفات: [`docker-compose.hostinger.yml`](../../docker-compose.hostinger.yml) و [`.env.hostinger.example`](../../.env.hostinger.example)
> نفس طريقة MES360 على نفس الـ VPS: Traefik يملك المنفذين 80 و443، ومشروعنا بيعلن عن نفسه بالـ labels.

```
https://APP_DOMAIN/            ──►  web  (Next.js, port 4000)
https://APP_DOMAIN/api/...     ──►  api  (NestJS,  port 3001, /api/v1)
https://APP_DOMAIN/socket.io/  ──►  api  (live updates)
PostgreSQL 16                  ──►  internal only (not published on the VPS)
```

---

## المتطلبات / What you need

| | |
|---|---|
| VPS | Hostinger KVM 2 or bigger (2 vCPU, 8 GB RAM recommended; the web build needs ~2–3 GB) |
| Docker Manager | Enabled on the VPS, with the **Traefik** template deployed once |
| Domain | A sub-domain for SWG360, e.g. `swg360.industry360.sa` |
| Git access | The private repo `ahmedalghammouri/SWG360` (deploy key or a personal access token) |

> لو MES360 شغال بالفعل على نفس الـ VPS، يبقى Traefik موجود وما تحتاجش تعيده. بس استخدم **دومين فرعي مختلف** لـ SWG360.

---

## الخطوة 1 — DNS
في لوحة الدومين اعمل سجل **A**:

| Type | Name | Value |
|---|---|---|
| A | `swg360` | عنوان IP الخاص بالـ VPS |

استنى لحد ما `ping swg360.industry360.sa` يرجع IP الـ VPS.

## الخطوة 2 — Traefik (مرة واحدة لكل VPS)
**Docker Manager → Project catalog → Traefik → Deploy.**
لو موجود من MES360 تخطّى الخطوة دي.

## الخطوة 3 — نزّل الكود على الـ VPS
ادخل على الـ VPS بـ SSH (من hPanel → VPS → Browser terminal أو `ssh root@VPS_IP`):

```bash
cd /opt
git clone https://github.com/ahmedalghammouri/SWG360.git swg360
cd /opt/swg360
```

الـ repo خاص (Private)، فـ git هيطلب اسم المستخدم وكلمة السر: اكتب اسم المستخدم وفي كلمة السر حط **Personal Access Token**
(GitHub → Settings → Developer settings → Fine-grained tokens → صلاحية *Contents: Read* على repo واحد هو SWG360).

## الخطوة 4 — ملف الإعدادات
الأوامر دي بتعمل الملف وبتولّد كلمات سر قوية على السيرفر نفسه. غيّر `swg360.yourdomain.com` بس:
```bash
cd /opt/swg360
cp .env.hostinger.example .env.hostinger
sed -i "s|^APP_DOMAIN=.*|APP_DOMAIN=swg360.yourdomain.com|" .env.hostinger
sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env.hostinger
sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 48)|" .env.hostinger
sed -i "s|^JWT_REFRESH_SECRET=.*|JWT_REFRESH_SECRET=$(openssl rand -hex 48)|" .env.hostinger
cat .env.hostinger
```
- `APP_DOMAIN` = الدومين الفرعي من غير `https://`، ونفس الاسم اللي عليه الـ A record.
- استخدم `openssl rand -hex` مش `-base64`: كلمة سر الداتابيز بتدخل في رابط الاتصال، والحروف `/` و `+` بتبوّظه.
- `SEED_DEMO=true` في أول تشغيل لو عايز بيانات العرض (المستخدمين التجريبيين، أوامر MV، ورشة النحاس). للمصنع الحقيقي خليها `false` واتبع فقرة [تشغيل مصنع حقيقي](#تشغيل-مصنع-حقيقي--starting-a-real-plant) قبل أول تشغيل.
- `DEMO_FLOW=off` (اختياري): يمنع تشغيل الأوامر الحية للعرض تلقائيًا في أول تشغيل.
- `DEMO_PLANT_LOAD=off` (اختياري): يمنع إضافة «حِمل المصنع» لبيانات العرض (وحدات في كل العنابر والاختبار والشحن عشان التوأم الرقمي يظهر شغّال). بيتضاف مرة واحدة، وكمان على قاعدة عرض اتعملت بنسخة أقدم، ومن غير مسح أي حاجة.
- `TWIN_MODEL_MAX_MB=400` (اختياري): أكبر حجم بالميجابايت لملف نموذج 3D أو مسح للموقع يرفعه مدير المصنع للتوأم الرقمي. الملفات بتتحفظ على نفس volume الملفات المرفوعة (`uploads_data`)، والخادم بيسيب دايمًا 512 ميجابايت فاضية على القرص.
- `TWIN_FORECAST_RUNS=200` (اختياري): عدد مرات تشغيل المصنع في التنبؤ بالتوأم الرقمي لحساب التاريخ المبكر والتاريخ الآمن لكل أمر (من 20 إلى 1000). الجدولان الجديدان للتنبؤ والسيناريوهات بيتضافوا لوحدهم مع أول تشغيل للـ api، من غير أي أمر يدوي.

Create the file and strong secrets on the server (replace only the domain). Use `openssl rand -hex`, not `-base64`: the database password goes into the connection URL, where `/` and `+` break it.

> ملف `.env.hostinger` مش بيترفع على git (موجود في `.gitignore`). ما تحطش أسرار في أي ملف تاني.

## الخطوة 5 — البناء والتشغيل
ابنِ خدمة خدمة (بناء الواجهة هو اللي بياخد ذاكرة):

```bash
cd /opt/swg360
docker compose -f docker-compose.hostinger.yml --env-file .env.hostinger build api
docker compose -f docker-compose.hostinger.yml --env-file .env.hostinger build web
docker compose -f docker-compose.hostinger.yml --env-file .env.hostinger up -d
```

لو بناء الـ web وقف بـ "JavaScript heap out of memory":
```bash
NODE_OPTIONS=--max-old-space-size=3072 \
docker compose -f docker-compose.hostinger.yml --env-file .env.hostinger build web
```

أول تشغيل للـ api بيطبّق الـ schema (170 جدول) وبعدين يحمّل بيانات العرض لو `SEED_DEMO=true` والقاعدة فاضية. تابع:
```bash
docker logs -f swg-api-prod
```
لحد ما تشوف `SWG360 API running on port 3001`.

## الخطوة 6 — التأكد
```bash
docker compose -f docker-compose.hostinger.yml --env-file .env.hostinger ps     # الكل healthy
docker exec swg-api-prod wget -qO- http://localhost:3001/health; echo
curl -s -o /dev/null -w '%{http_code}\n' https://$(grep ^APP_DOMAIN .env.hostinger | cut -d= -f2)/api/v1/docs   # 200
```
افتح `https://APP_DOMAIN` في المتصفح: خريطة المصنع ← تسجيل الدخول.
حسابات العرض (لو `SEED_DEMO=true`): `<login>@swg360.demo` وكلمة السر `Swg360!demo` و PIN التوقيع `1234`. **بيانات العرض للتجربة بس: الاستخدام الحقيقي بيبدأ من الفقرة اللي بعدها.**

---

## تشغيل مصنع حقيقي / Starting a real plant

المصنع الحقيقي بيبدأ بقاعدة بيانات فاضية: من غير بيانات عرض ولا حسابات تجريبية. أول واحد يفتح الدومين بيتحوّل على **صفحة الإعداد الأولي**، وهي اللي بتعمل الشركة والمصنع وأول مدير للنظام.

**1. قبل أول تشغيل** (بعد الخطوة 4):
```bash
cd /opt/swg360
sed -i "s|^SEED_DEMO=.*|SEED_DEMO=false|" .env.hostinger
echo "SETUP_TOKEN=$(openssl rand -hex 8)" >> .env.hostinger
grep ^SETUP_TOKEN .env.hostinger      # كود الإعداد: هتكتبه في صفحة الإعداد
```
`SETUP_TOKEN` بيقفل صفحة الإعداد بكود. من غيره أي حد يوصل للعنوان قبلك يقدر يعمل حساب المدير الأول، فما تسيبوش فاضي على سيرفر مفتوح على الإنترنت.

**2. ابنِ وشغّل** زي الخطوة 5، وافتح `https://APP_DOMAIN`. الصفحة بتتحول لوحدها على `/setup` وفيها أربع خطوات:

| الخطوة | بتكتب إيه |
|---|---|
| الشركة والمصنع | اسم الشركة واسم المصنع بالإنجليزي وبالعربي، كود قصير للمصنع (مثلًا `DMM`، وما بيتغيرش بعدين)، المدينة والمنطقة الزمنية |
| ساعات العمل | أيام العمل، بداية ونهاية الوردية، ودقائق الاستراحة. الجدولة بتتحسب عليها |
| مدير النظام | الاسم، الإيميل (هو اسم الدخول)، كلمة السر (8 حروف على الأقل فيها حرف كبير ورقم وواحد من `!@#$%^&*`)، ورمز التوقيع PIN لو عايز (4 إلى 8 أرقام) |
| المكتبة الجاهزة | الأساسيات بتتضاف دايمًا. واختياري: مخطط المصنع (9 عنابر، 16 محطة، 9 مواقع تخزين) ومكتبة عمليات لوحات التوزيع (4 عائلات منتجات، 4 مسارات، 18 نقطة فحص، خطتين اختبار). كله بيتعدل أو يتمسح بعدين من «الإدارة». وفي نفس الخطوة بتكتب رمز الإعداد |

أول ما المصنع يتعمل صفحة الإعداد بتتقفل نهائيًا، وأي محاولة تانية بترجع إن النظام متجهز بالفعل. بعدها ممكن تشيل سطر `SETUP_TOKEN` من الملف.

**3. بعد الدخول** افتح **الإدارة** (Administration). صفحة «نظرة عامة» فيها قائمة باللي المصنع لسه محتاجه قبل أول أمر حقيقي (موظفين، حساب دخول لكل دور، عملاء ومشاريع، مسار تصنيع معتمد، وغيرها) وكل بند بيفتح مكانه. وباقي أقسام المركز:

- **المستخدمون**: حساب دخول من سجل الموظف، كلمة سر أولى تتسلّم لصاحبها، رمز التوقيع، إيقاف وتفعيل، وفك القفل.
- **الأدوار**: صلاحيات كل دور، وزر يرجّع الدور لوضعه القياسي. كل تغيير بيتسجل في سجل المراجعة.
- **وحدات النظام**: إخفاء الشاشات اللي المصنع مش بيستخدمها من القوائم، وتحميل المكتبة الجاهزة لو ما اتحمّلتش في الإعداد.
- **المصنع، الأشخاص، العملية، إعداد الجودة، العملاء والأصناف**: البيانات الأساسية بنماذج إضافة وتعديل وحذف.

**4. إيميل «نسيت كلمة السر» (اختياري):** اكتب `SMTP_HOST` وباقي سطور البريد و `EMAIL_FROM` في `.env.hostinger` وبعدين `up -d api`. من غيرهم الصفحة بتقول للمستخدم يطلب من مدير النظام، والمدير بيحط كلمة سر جديدة من «الإدارة» ثم «المستخدمون».

### لو السيرفر عليه بيانات العرض دلوقتي
تغيير `SEED_DEMO` لـ `false` ما بيمسحش حاجة، وصفحة الإعداد مش بتفتح طول ما في مستخدمين. المصنع الحقيقي بياخد قاعدة بيانات جديدة جنب بيانات العرض على نفس خدمة PostgreSQL، وبيانات العرض بتفضل زي ما هي:

```bash
cd /opt/swg360
DC="docker compose -f docker-compose.hostinger.yml --env-file .env.hostinger"
/opt/swg360/scripts/backup.sh                                          # نسخة احتياطية أولًا
$DC exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" swg360_plant'
sed -i "s|^POSTGRES_DB=.*|POSTGRES_DB=swg360_plant|" .env.hostinger
sed -i "s|^SEED_DEMO=.*|SEED_DEMO=false|" .env.hostinger
echo "SETUP_TOKEN=$(openssl rand -hex 8)" >> .env.hostinger
$DC up -d
grep ^SETUP_TOKEN .env.hostinger
```
افتح الدومين وكمّل من رقم 2. للرجوع لبيانات العرض رجّع `POSTGRES_DB=swg360` و `SEED_DEMO=true` وبعدين `$DC up -d`. النسخ الاحتياطي بياخد القاعدة المكتوبة في `POSTGRES_DB` وقت التشغيل.

A real plant starts on an empty database. Before the first start set `SEED_DEMO=false` and a `SETUP_TOKEN`, then open the domain: the setup page creates the company, the plant with its working hours, the first administrator and, if wanted, a starter library, and closes for good once the plant exists. Administration then lists what the plant still needs before its first order. On a server that already shows the demo plant, give the real plant its own database (`createdb`, then `POSTGRES_DB=swg360_plant`); the demo data stays untouched and you can switch back.

---

## التحديث لاحقًا / Updating

```bash
cd /opt/swg360
docker compose -f docker-compose.hostinger.yml --env-file .env.hostinger exec -T postgres \
  pg_dump -U swg_user -d swg360 | gzip > ~/swg360-$(date +%Y%m%d-%H%M).sql.gz   # نسخة احتياطية أولًا
git pull
docker compose -f docker-compose.hostinger.yml --env-file .env.hostinger build api web
docker compose -f docker-compose.hostinger.yml --env-file .env.hostinger up -d api web
```
الـ api بيطبّق أي تغيير في الـ schema وهو بيبدأ. Traefik بيلقط الحاويات الجديدة لوحده.

لو `SEED_DEMO=true` والقاعدة فيها بيانات، الـ api بيشغّل `prisma/upgrade.ts` وهو بيبدأ: بيضيف إعدادات مصنع العرض الجديدة
(فحص CTQ الكهربائي في EA-04، الفحص الذاتي في LVC-05 و DA-03، ومحطات فرق Bay D) من غير ما يمسح أو يغيّر أي بيانات موجودة.
تشوف النتيجة في `docker logs swg-api-prod` في سطر `Demo plant upgraded` أو `Demo plant already up to date`.
With `SEED_DEMO=true` and existing data, the api runs `prisma/upgrade.ts` at start: it only adds missing demo-plant configuration and never deletes data. It acts on the demo plant only; on a real plant it prints `No demo plant in this database` and changes nothing.

تأكد إن الحاوية شغالة على الصورة اللي اتبنت:
```bash
for s in api web; do
  echo "$s image:     $(docker image inspect swg360-$s:hostinger --format '{{.Id}}')"
  echo "$s container: $(docker inspect swg-$s-prod --format '{{.Image}}')"
done
```
السطرين لكل خدمة لازم يكونوا متطابقين.

## النسخ الاحتياطي والاسترجاع / Backup and restore
```bash
# نسخة احتياطية دلوقتي: قاعدة البيانات + الملفات المرفوعة / back up now: database + uploaded files
/opt/swg360/scripts/backup.sh
# كل يوم الساعة 2 الفجر، ويحتفظ بآخر 14 يوم / every day at 02:00, keeps 14 days (root crontab)
( crontab -l 2>/dev/null; echo '0 2 * * * /opt/swg360/scripts/backup.sh >> /var/log/swg360-backup.log 2>&1' ) | crontab -
ls -lh /opt/swg360-backups/ && tail -3 /var/log/swg360-backup.log 2>/dev/null
```
السكربت بيتأكد إن الـ dump كامل قبل ما يحفظه، ولو فشل مش بيسيب ملف ناقص.
خلي نسخة برّه السيرفر كمان (مرة في الأسبوع على الأقل)، من جهازك: `scp root@<VPS_IP>:/opt/swg360-backups/swg360-db-*.sql.gz .`
أو فعّل الـ snapshots من لوحة Hostinger.

```bash
# الاسترجاع / restore (<stamp> = تاريخ النسخة)
cd /opt/swg360
DC="docker compose -f docker-compose.hostinger.yml --env-file .env.hostinger"
$DC stop api
gunzip -c /opt/swg360-backups/swg360-db-<stamp>.sql.gz | $DC exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
$DC start api
$DC exec -T api tar -C /repo/apps/api/uploads -xzf - < /opt/swg360-backups/swg360-uploads-<stamp>.tar.gz
```
الـ dump بيمسح الجداول ويرجعها، فالاسترجاع بيشتغل على قاعدة فيها بيانات. الملفات المرفوعة (صور الفحص، المرفقات) في الـ volume `swg360_uploads_data`.

---

## حل المشاكل / Troubleshooting

| المشكلة | السبب والحل |
|---|---|
| **404 من Traefik** | الدومين في `APP_DOMAIN` مختلف عن الـ DNS، أو Traefik مش شايف الحاويات. شوف `docker logs <traefik> --tail 100`. لو قالب Traefik عندك بيستخدم شبكة مشتركة (راجع الفقرة اللي تحت). |
| **طلبات `/api` بترجع صفحة Next 404** | أولوية الـ router: لازم api تفضل `priority=100` و web `priority=1`. |
| **الشهادة مش بتطلع** | سجل A لسه مش واصل للـ VPS، أو اسم الـ certresolver مش `letsencrypt`. ما تعيدش `up -d` كتير (Let's Encrypt بيعمل rate limit). |
| **الـ api بيقفل وقت أول تشغيل** | تحميل بيانات العرض محتاج ذاكرة. زوّد `memory` في `deploy.resources` للـ api أو شغّل مرة بـ `SEED_DEMO=false`. |
| **تعارض مع MES360** | كل مشروع لازم يكون له دومين مختلف. أسماء الـ routers هنا `swg-*` وأسماء الحاويات `swg-*-prod` فما فيش تعارض مع `mes-*`. |

### Traefik network
ملفنا زي MES360: شبكة bridge واحدة، و Traefik على Hostinger بيوصل للحاويات عن طريق Docker provider.
لو قالب Traefik عندك بيستخدم شبكة خارجية مشتركة:
```bash
docker network ls | grep -i traefik      # مثلًا traefik-proxy
```
ضيف الشبكة دي للـ `api` و `web` في `docker-compose.hostinger.yml`:
```yaml
    networks: [swg-network, traefik-proxy]
    labels:
      - traefik.docker.network=traefik-proxy
...
networks:
  swg-network: { driver: bridge }
  traefik-proxy: { external: true }
```

---

## مرجع سريع / Quick reference

| | |
|---|---|
| Compose file | `docker-compose.hostinger.yml` |
| Env | `.env.hostinger.example` → `.env.hostinger` (git-ignored) |
| Containers | `swg-postgres-prod`, `swg-api-prod`, `swg-web-prod` |
| Images | `swg360-api:hostinger`, `swg360-web:hostinger` (built on the VPS) |
| Volumes | `postgres_data`, `uploads_data`, `api_logs` |
| Health | `docker exec swg-api-prod wget -qO- http://localhost:3001/health` |
| API docs (Swagger) | `https://APP_DOMAIN/api/v1/docs` |
