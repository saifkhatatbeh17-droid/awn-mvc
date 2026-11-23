const { reportRoot: awnReportRoot } = require("../output-paths.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const root = path.resolve(__dirname, "../..");
function files(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
const relative = (p) => path.relative(root, p).replaceAll("\\", "/");
const hash = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const views = files(path.join(root, "awn-mvc/Views"))
  .filter((p) => p.endsWith(".cshtml"))
  .map((p) => {
    const s = fs.readFileSync(p, "utf8");
    return {
      path: relative(p),
      sha256: hash(p),
      forms: [...s.matchAll(/<form\b[^>]*>/g)].map((m) => m[0]),
      targets: [...new Set([...s.matchAll(/(?:id|data-panel)="([^"]+)"/g)].map((m) => m[1]))],
    };
  });
const controllers = files(path.join(root, "awn-mvc/Controllers"))
  .filter((p) => p.endsWith(".cs"))
  .map((p) => ({
    path: relative(p),
    routes: [
      ...fs.readFileSync(p, "utf8").matchAll(/\[Http(Get|Post|Put|Patch|Delete)(?:\("([^"]*)"\))?/g),
    ].map((m) => ({ method: m[1].toUpperCase(), path: m[2] || "" })),
  }));
const migrations = files(path.join(root, "database/migrations"))
  .filter((p) => p.endsWith(".sql"))
  .sort()
  .map((p) => ({ path: relative(p), sha256: hash(p) }));
const tables = [
  ...new Set(
    migrations.flatMap((m) =>
      [...fs.readFileSync(path.join(root, m.path), "utf8").matchAll(/CREATE TABLE\s+([\w.\[\]]+)/gi)].map(
        (m) => m[1],
      ),
    ),
  ),
].sort();
const features = [
  [
    1,
    "scope.inventory",
    "جرد الصفحات والمسارات والجداول ومطابقتها بالمتطلبات",
    "../تقارير عون/requirements/implementation-inventory.json",
  ],
  [
    2,
    "foundation.recovery",
    "تشغيل مستقل، إعدادات منفصلة، نسخ واستعادة، بناء واختبارات",
    "scripts/qa/operations-qa.ps1",
  ],
  [3, "database.integrity", "الترحيلات والعلاقات والتزامن والمعاملات والسجل التاريخي", "database/migrations"],
  [
    4,
    "identity.accounts",
    "إنشاء وتعديل وتفعيل وإيقاف الحسابات وتسجيل الدخول والخروج",
    "tests/verify-auth.cjs",
  ],
  [
    4,
    "identity.scope",
    "نطاق المؤسسة والمدرسة والصلاحيات والمنع الصريح وسحب العضوية",
    "tests/links/verify-api.cjs",
  ],
  [4, "identity.multicontext", "تبديل سياقات المستخدم عند وجود أكثر من دور أو مدرسة", "tests/operations"],
  [5, "academic.structure", "السنوات والفصول والمراحل والصفوف والشعب والمواد", "tests/academic"],
  [5, "people.profiles", "ملفات الطلاب والموظفين والأولياء وربط الحسابات", "tests/people"],
  [5, "enrollment.history", "التسجيل والنقل والإغلاق والسعة وحفظ التاريخ", "tests/enrollments"],
  [5, "family.authorization", "روابط الأسرة وفتراتها وصلاحيات كل ابن", "tests/links"],
  [5, "teaching.assignments", "إسناد المعلمين للمواد والشعب والفصول", "tests/links"],
  [
    6,
    "timetable.conflicts",
    "الحصص والقاعات والأوقات والتعارضات والسعة والجداول بحسب الدور",
    "tests/timetable",
  ],
  [
    7,
    "files.private",
    "رفع المرفقات الخاصة والتحقق من النوع والحجم وتنزيلها حسب العلاقة",
    "tests/operations/verify-api.cjs",
  ],
  [
    7,
    "files.lifecycle",
    "حذف منطقي للمرفق غير المرتبط ومنع حذف المرفقات التاريخية",
    "awn-mvc/Controllers/FilesController.cs",
  ],
  [
    8,
    "attendance.register",
    "كشف الحصة بحسب التسجيل الزمني والحفظ والإرسال والقفل والتصحيح",
    "tests/operations",
  ],
  [8, "attendance.family", "متابعة ولي الأمر للكشوف المرسلة مع إنفاذ صلاحيات الأسرة", "tests/operations"],
  [8, "attendance.morning", "دوام يومي للطلاب والموظفين وعرض بطاقات الحضور", "tests/operations"],
  [9, "leave.lifecycle", "طلبات الإجازة والمغادرة والاعتماد والرفض والسحب والإلغاء", "tests/operations"],
  [
    9,
    "leave.balances",
    "أرصدة بفترات قابلة للإعداد وأيام يحددها المعتمد دون افتراض سياسة رسمية",
    "tests/operations",
  ],
  [9, "cover.assignment", "البديل والتعارضات والتزامن والإلغاء وصلاحية تسجيل الحضور", "tests/operations"],
  [10, "planning.versions", "الخطط اليومية والفصلية والمرفقات والنسخ والمراجعة والأرشفة", "tests/operations"],
  [10, "planning.pacing", "تقدم تنفيذ الخطة المعتمدة والوحدات المنجزة", "tests/operations"],
  [
    10,
    "supervision.visits",
    "معايير متعددة النسخ والزيارات والتقييم والقفل والتصحيح المستقل",
    "tests/operations",
  ],
  [10, "supervision.scope", "تفويض المشرف حسب المعلمين والمواد بدلاً من المدرسة كاملة", "tests/operations"],
  [11, "assessment.bank", "بنك الأسئلة والاختبارات ومراجعة المشرف والمحاولات والتصحيح والإعلان ضمن إصدار 026", "tests/roles/verify-assessment.cjs"],
  [12, "learning.assignments", "واجبات المعلم وتسليمات الطالب وتاريخ التصحيح والإعلان ومصادر الإسنادات ضمن إصدار 027", "tests/roles/verify-learning.cjs"],
  [13, "grading.publication", "سياسات المراحل والدرجات والتدقيق والنشر والشهادات", "tests/roles/verify-grading.cjs"],
  [14, "behavior.incidents", "السلوك والحوادث والإجراءات والمتابعة", "tests/operations/verify-behavior.cjs"],
  [15, "communication.appointments", "الرسائل والتعاميم والحجوزات", "tests/operations/verify-communication.cjs"],
  [16, "finance.ledger", "الرسوم والأقساط والاستلام اليدوي والاعتماد المستقل والإيصالات ضمن نطاق الإصدار 025", "tests/roles/verify-finance.cjs"],
  [17, "hr.payroll", "العقود والرواتب والأرصدة والحركات المعتمدة", "tests/operations/verify-payroll.cjs"],
  [18, "operations.admissions", "القبول والاستقبال والزوار", "tests/operations/verify-admissions.cjs"],
  [19, "transport.fleet", "الأسطول والمسارات والرحلات والصعود والنزول (أُعيدت تحت دور الآدمن)", "tests/operations/verify-transport.cjs"],
  [20, "health.clinic", "الملفات الصحية وزيارات العيادة والخصوصية (أُعيدت تحت دور الآدمن)", "tests/operations/verify-clinic.cjs"],
  [21, "platform.tenancy", "المؤسسات والفروع والتراخيص (أُعيدت تحت دور الآدمن)", "tests/operations/verify-tenancy.cjs"],
  [22, "integrations.delivery", "الإشعارات الداخلية والاستيراد والتصدير وإعادة المحاولة؛ مزودو SMS والبريد غير مفعلين", "tests/operations/verify-integrations.cjs"],
  [4, "identity.passwords", "كلمة مرور مؤقتة لكل حساب، تغيير إلزامي عند أول دخول، تغيير ذاتي، إعادة تعيين من الآدمن (057)", "pending"],
  [16, "finance.sibling", "سياسة خصم الإخوة لكل مدرسة واقتراحات تمر بالاعتماد المستقل (059)", "pending"],
  [16, "finance.receipt-qr", "رمز QR للتحقق العام من الإيصال (058)", "pending"],
  [23, "quality.endtoend", "اللغة والوصول والتجاوب والطباعة والأمن والأداء والاختبار الشامل", "pending"],
  [24, "release.operations", "الاستضافة والنسخ الآلي والمراقبة والتجربة والتسليم", "pending"],
].map(([phase, id, requirement, evidence]) => ({
  phase,
  id,
  requirement,
  evidence,
  status: evidence === "pending" ? "pending" : "verified-in-documented-phase-scope",
  verification: evidence === "pending" ? null : id === "learning.assignments" ? "../تقارير عون/qa/learning-027/role-boundaries-final-qa.json" : id === "assessment.bank" ? "../تقارير عون/qa/assessment-026/role-boundaries-final-qa.json" : id === "finance.ledger" ? "../تقارير عون/qa/finance-025/role-boundaries-final-qa.json" : "../تقارير عون/qa/backend-phases-01-10/operations-final-qa.json",
}));
const sources = [
  "C:/Users/user/Desktop/Awn School Operating System.docx",
  "C:/Users/user/Desktop/AWN-OS_Technical_Specification.md",
]
  .filter(fs.existsSync)
  .map((p) => ({ path: p, sha256: hash(p) }));
const result = {
  generatedAt: new Date().toISOString(),
  stack: "ASP.NET Core MVC / C# / SQL Server",
  sources,
  notes: [
    "Source documents describe requirements; session instructions determine the current technology and scope.",
    "Inventory is evidence and scope tracking, not a completion certificate.",
    "Legacy demo markup is counted separately from live feature implementation.",
  ],
  views,
  controllers,
  migrations,
  tables,
  features,
};
const dir = path.join(awnReportRoot, "requirements");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "implementation-inventory.json"), JSON.stringify(result, null, 2) + "\n");
console.log(
  `Inventory: ${views.length} Razor files, ${controllers.length} controllers, ${migrations.length} migrations, ${tables.length} tables and ${features.length} requirement groups.`,
);
