<div align="center" dir="rtl">

# عَون · Awn

**نظام تشغيل متكامل للمدرسة الخاصة — من القبول والتسجيل حتى الشهادة وترفيع السنة**

An integrated operating system for private schools — from admission to certificates and year-end promotion.

![.NET 10](https://img.shields.io/badge/.NET-10-512BD4?logo=dotnet&logoColor=white)
![ASP.NET Core MVC](https://img.shields.io/badge/ASP.NET%20Core-MVC-512BD4)
![SQL Server](https://img.shields.io/badge/SQL%20Server-schema%20075-CC2927?logo=microsoftsqlserver&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-vanilla-F7DF1E?logo=javascript&logoColor=black)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-3.4-06B6D4?logo=tailwindcss&logoColor=white)
![RTL](https://img.shields.io/badge/UI-Arabic%20RTL-7A1F3D)

</div>

<div dir="rtl">

## نظرة عامة

عون منصة ويب عربية تدير يوم المدرسة كاملًا في مكان واحد: الإدارة الأكاديمية، والتعليم والتقييم، والمالية والرواتب، والخدمات المدرسية، والتواصل مع الأسرة. يعمل كل مستخدم من لوحة خاصة بدوره، وكل قسم إداري من مساحة مستقلة بصلاحيات منفصلة.

بُني النظام على **ASP.NET Core MVC (.NET 10)** و**SQL Server** مباشرةً عبر `Microsoft.Data.SqlClient` واستعلامات بمعاملات (بدون Entity Framework). قواعد العمل الحرجة محمية مرتين: في طبقة الخدمات، وفي قاعدة البيانات نفسها بقيود ومشغّلات (triggers).

## الأدوار

| الدور | ما يفعله في عون |
|---|---|
| **مدير المدرسة** | الجدول والتغطية، اعتماد الخطط والعلامات والإجازات، التقارير، لقاءات أولياء الأمور |
| **المشرف التربوي** | مراجعة خطط المعلمين والاختبارات، الزيارات الصفية، اعتماد العلامات المسندة إليه |
| **المعلم** | الخطط اليومية والفصلية، الحضور، الواجبات والاختبارات، كشف العلامات، تربية الصف، الإجازات |
| **الطالب** | الجدول، الواجبات والتسليم، الاختبارات الإلكترونية، النتائج، المساعد التعليمي |
| **ولي الأمر** | متابعة الأبناء: الحضور والعلامات والسلوك والرسوم والنقل، المراسلة وطلب اللقاءات |
| **أقسام الإدارة** | ستة أقسام مستقلة: القبول والتسجيل، المالية والرواتب، الموارد البشرية، الخدمات المدرسية، المنصة والتراخيص، تقنية المعلومات |

## الوحدات

<table>
<tr><td valign="top" width="50%">

**الإدارة الأكاديمية**
- السنوات والفصول والصفوف والشعب والمواد
- الجدول الدراسي مع توزيع تلقائي ومنع التعارضات
- أنصبة المعلمين والتغطية عند الغياب
- ترفيع نهاية السنة بمراجعة واعتماد

**التعليم والتقييم**
- خطط الدروس اليومية والفصلية بنماذج رسمية
- بنك الأسئلة والاختبارات الإلكترونية
- الواجبات والتسليم والتصحيح
- دفاتر العلامات وسلسلة الاعتماد: معلم المادة ← مربي الصف ← المشرف ← المدير
- شهادات مطبوعة برمز QR للتحقق العام

**شؤون الطلاب**
- القبول والتسجيل وربط أولياء الأمور
- الحضور اليومي وحضور الحصص
- السلوك والعيادة المدرسية

</td><td valign="top" width="50%">

**المالية والموارد البشرية**
- الرسوم والأقساط والدفعات والإيصالات برمز QR
- خصم الإخوة حسب سياسة كل مدرسة
- اعتماد مستقل للخصومات والاستردادات (مبدأ الشخصين)
- الرواتب والإجازات وحضور الموظفين

**الخدمات والتواصل**
- النقل المدرسي: المركبات والمسارات والرحلات وإشعار «لن يركب اليوم»
- التعاميم مع تأكيد الاطلاع، والمراسلة، والإشعارات
- لقاءات Zoom بين المدير وولي الأمر
- «عونك»: مساعد تعليمي ذكي، يتوقف تلقائيًا أثناء الاختبارات

**المنصة**
- تعدد المؤسسات والمدارس والتراخيص
- استيراد وتصدير البيانات (OpenEMIS)
- سجل تدقيق لكل عملية حساسة

</td></tr>
</table>

## الأمان

- مصادقة بالكوكي (`HttpOnly`، `SameSite=Strict`) مع انتهاء الجلسة عند الخمول وحد أقصى لمدتها.
- حماية CSRF على كل الواجهات التي تكتب بيانات، وسياسة CSP صارمة.
- كلمات مرور مؤقتة يجب تغييرها عند أول دخول، وتشفير PBKDF2 بـ 210 ألف تكرار، وقفل الحساب، وتحديد معدل الطلبات.
- صلاحيات تُفحص في الخادم وفي SQL معًا، مع عزل كل مدرسة وكل قسم إداري عن غيره.
- مفاتيح Data Protection إلزامية و HTTPS إلزامي خارج بيئة التطوير.

تفاصيل آخر تدقيق أمني في [SECURITY-AUDIT-2026-12-03-AR.md](docs/SECURITY-AUDIT-2026-12-03-AR.md).

## المعمارية

```mermaid
flowchart LR
  B["المتصفح<br/>Razor + JavaScript + Tailwind"] -->|"HTTPS · كوكي الجلسة · CSRF"| C["Controllers<br/>ASP.NET Core MVC"]
  C --> S["Services<br/>قواعد العمل والصلاحيات"]
  S -->|"SqlClient · استعلامات بمعاملات"| D[("SQL Server<br/>قيود · مشغّلات · تدقيق")]
  S --> F["ملفات خاصة<br/>المرفقات"]
  S -.-> AI["مزود الذكاء الاصطناعي<br/>المساعد التعليمي"]
```

| | |
|---|---|
| قاعدة البيانات | 75 ترحيلًا · 145 جدولًا في 15 مخططًا (schema) · 333 مفتاحًا أجنبيًا · 116 مشغّلًا |
| الخادم | 34 متحكمًا (controller) وخدمة لكل وحدة |
| الاختبارات | أكثر من 110 فحص آلي: واجهة، وواجهات API، وتثبيت نظيف، وحدود الأدوار، والأداء بحجم مدرسة كاملة |

## هيكل المستودع

```text
awn-mvc/                 التطبيق
├── Controllers/         مسارات الصفحات وواجهات API
├── <Module>/            خدمة لكل وحدة (Finance، Transport، Grading، …)
├── Views/               صفحات Razor ولوحات الأدوار
└── wwwroot/             JavaScript والأنماط والخطوط
database/
├── migrations/          الترحيلات 001–075
├── scripts/             المثبّت الكامل INSTALL-AWN.sql وأدوات التحقق
├── tests/               اختبارات قواعد العمل في SQL
└── docs/                قاموس البيانات ونطاق القاعدة
scripts/                 أدوات القاعدة والحسابات والمدرسة التجريبية والفحص
tests/                   الفحوص الآلية
docs/                    أدلة سير العمل لكل وحدة
```

## التشغيل محليًا

**المتطلبات:** .NET 10 SDK · SQL Server · Node.js 24 (للاختبارات وبناء Tailwind فقط).

1. **قاعدة البيانات:** أنشئ قاعدة فارغة ونفّذ المثبّت الكامل. لتحديث قاعدة قائمة استخدم أداة الترحيل، ولا تشغّل المثبّت على قاعدة فيها بيانات. التفاصيل في [database/README-AR.md](database/README-AR.md).

   ```powershell
   sqlcmd -S localhost -E -C -b -Q "CREATE DATABASE [Awn];"
   sqlcmd -S localhost -E -C -b -f 65001 -d Awn -i database/scripts/INSTALL-AWN.sql
   ```

2. **نص الاتصال:** اضبط `ConnectionStrings:Awn` عبر User Secrets أو متغير البيئة `ConnectionStrings__Awn`.

3. **التشغيل:**

   ```powershell
   dotnet build awn-mvc.slnx
   dotnet run --project awn-mvc/awn-mvc.csproj --launch-profile "Awn SQL"
   ```

   يعمل التطبيق على `http://localhost:5065`. الملف `Awn MVC` على المنفذ 5063 يعرض الواجهات ببيانات تجريبية ثابتة دون قاعدة بيانات، ولا يعمل إلا في بيئة التطوير.

4. **أول حساب مسؤول:** `dotnet awn-mvc.dll --create-initial-admin <username>`، ثم يغيّر المسؤول كلمة المرور المؤقتة عند أول دخول.

5. **مدرسة تجريبية (اختياري):** «مدرسة الأفق النموذجية»، فيها 12 صفًا و762 طالبًا ومعلمون بأنصبة كاملة. التفاصيل في [docs/DEMO-SCHOOL-AR.md](docs/DEMO-SCHOOL-AR.md).

## الفحص

```powershell
npm ci
npm test                                            # الصفحات والأصول (يتطلب تشغيل ملف Awn MVC)
npm run test:security-phase1                        # تثبيت نظيف على قاعدة مؤقتة + فحوص الأمان
npm run test:high-findings                          # إصلاحات التدقيق على تثبيت نظيف
dotnet run --project tests/automatic-timetable/AutomaticTimetable.Tests.csproj
```

فحوص `tests/clean-install` تنشئ قاعدة بيانات مؤقتة خاصة بها ولا تلمس قاعدة `Awn`.

## التركيب لدى مدرسة

قبل التشغيل في بيئة الإنتاج: HTTPS، ومجلد ثابت لمفاتيح `DataProtection:KeysPath` مشمول بالنسخ الاحتياطي، وضبط `AllowedHosts` على نطاق المدرسة، وإنشاء أول مسؤول من سطر الأوامر. القائمة الكاملة في [docs/COMMERCIAL-READINESS-AR.md](docs/COMMERCIAL-READINESS-AR.md).

## التوثيق

| المجال | الدليل |
|---|---|
| سير العمل الكامل | [AWN-FULL-WORKFLOW-AR.md](docs/AWN-FULL-WORKFLOW-AR.md) |
| حدود الأدوار والأقسام | [ROLE-BOUNDARIES-AR.md](docs/ROLE-BOUNDARIES-AR.md) |
| المالية | [FINANCE-WORKFLOW-AR.md](docs/FINANCE-WORKFLOW-AR.md) |
| التقييم والاختبارات | [ASSESSMENT-WORKFLOW-AR.md](docs/ASSESSMENT-WORKFLOW-AR.md) |
| الواجبات والتعلم | [LEARNING-WORKFLOW-AR.md](docs/LEARNING-WORKFLOW-AR.md) |
| القبول والتسجيل | [ADMISSIONS-RECEPTION-WORKFLOW-AR.md](docs/ADMISSIONS-RECEPTION-WORKFLOW-AR.md) |
| الرواتب والموارد البشرية | [HR-PAYROLL-WORKFLOW-AR.md](docs/HR-PAYROLL-WORKFLOW-AR.md) |
| النقل المدرسي | [TRANSPORT-FLEET-WORKFLOW-AR.md](docs/TRANSPORT-FLEET-WORKFLOW-AR.md) |
| قاموس البيانات | [AS-BUILT-DICTIONARY-AR.md](database/docs/AS-BUILT-DICTIONARY-AR.md) |
| مخططات ERD | [مستودع diagram](https://github.com/saifkhatatbeh17-droid/diagram) |
| سجل مراحل التطوير | [DEVELOPMENT-LOG-AR.md](docs/DEVELOPMENT-LOG-AR.md) |

## حالة الإصدار

**إصدار مرشّح قيد مراجعة القبول.** أُغلقت نتائج التدقيق الأمني الأخير، ونجحت فحوص التثبيت النظيف. لم يُعتمد بعد للتشغيل في بيئة الإنتاج. لا يحتوي المستودع على بيانات طلاب أو موظفين حقيقية، ولا على نسخ احتياطية أو بيانات اعتماد.

## الترخيص

برمجية تجارية مملوكة. جميع الحقوق محفوظة، ولا يُسمح بالنسخ أو التوزيع دون إذن مكتوب.

</div>

---

<details>
<summary><b>English summary</b></summary>

**Awn** is an Arabic-first (RTL) school operating system for private schools, built with **ASP.NET Core MVC on .NET 10**, **SQL Server** (raw parameterized SQL via `Microsoft.Data.SqlClient`, no ORM) and vanilla JavaScript with a locally built Tailwind CSS.

- **Roles:** principal, supervisor, teacher, student, parent, and six isolated admin departments (admissions, finance, HR, school services, platform, IT).
- **Modules:** academic setup, automatic timetabling with conflict checks and teacher covers, lesson and term plans, question bank and online exams, homework, gradebooks with a multi-step approval chain, QR-verifiable certificates and receipts, fees and installments with sibling discounts and two-person approval, payroll and leave, transport, clinic, behaviour, circulars and messaging, Zoom parent meetings, an AI study assistant, OpenEMIS import/export, multi-tenant licensing, and year-end promotion.
- **Data layer:** 75 migrations, 145 tables in 15 schemas, 333 foreign keys and 116 triggers that enforce business rules in the database as well as in the services.
- **Security:** cookie sessions (HttpOnly, SameSite=Strict, idle timeout), antiforgery on every write, strict CSP, PBKDF2 hashing, forced change of temporary passwords, rate limiting, lockout, per-school and per-department isolation, and an audit log.
- **Quality:** more than 110 automated checks, including clean-install suites that build a throwaway database and drive the real HTTP API, role-boundary checks, and school-scale performance tests.

**Run locally:** install the schema with `database/scripts/INSTALL-AWN.sql`, set `ConnectionStrings__Awn`, then run `dotnet run --project awn-mvc/awn-mvc.csproj --launch-profile "Awn SQL"`, which serves `http://localhost:5065`.

**Status:** release candidate under acceptance review; not yet approved for production. Proprietary software, all rights reserved.

</details>
