using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Globalization;
using System.Text.Json;
using awn_mvc.AccountManagement;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;

namespace awn_mvc.AcademicSetup;

public sealed record PromotionGradeInput(Guid GradeId, bool AutoPromote, bool IsFinal, Guid? NextGradeId);
public sealed record PromotionPolicyInput(
    [Range(1, 100)] decimal PassPercent,
    [Range(0, 20)] int MakeupMaxSubjects,
    [Range(0, 100)] decimal AbsenceLimitPercent,
    [Range(0, 100)] decimal FailCapPercent,
    List<PromotionGradeInput> Grades,
    List<Guid> ExcludedSubjectIds);
public sealed record YearEndRunInput(Guid FromYearId, Guid ToYearId);
public sealed record YearEndDecisionInput(string? Decision, Guid? TargetClassId, [StringLength(500)] string? Reason, Dictionary<Guid, string>? Makeup);
public sealed record YearEndClassInput(Guid FromClassId, string Kind, Guid TargetClassId);
public sealed record YearEndReviewInput(string Action, [StringLength(1000)] string? Note);

/// <summary>
/// End of the school year: per-school promotion rules, a run of suggested and confirmed decisions for every student,
/// principal approval, and one transaction that moves the students into next year and closes the old one.
/// Defaults follow the Jordanian ministry's pass, make-up and fail rules (2026/2027). Awn suggests; people decide:
/// missing results or attendance never count as a fail, and any decision against the suggestion needs a reason.
/// </summary>
public sealed class YearEndService(SqlAccountStore accounts)
{
    private sealed record Policy(decimal PassPercent, int MakeupMaxSubjects, decimal AbsenceLimitPercent, decimal FailCapPercent);
    private sealed record GradeRule(Guid Id, string Name, Guid StageId, int StageOrder, int Order, bool AutoPromote, bool IsFinal, Guid? Next, string Status);

    private static async Task<List<Dictionary<string, object?>>> Rows(SqlConnection c, SqlTransaction? t, string sql, CancellationToken ct, params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await using var r = await cmd.ExecuteReaderAsync(ct);
        var list = new List<Dictionary<string, object?>>();
        while (await r.ReadAsync(ct))
            list.Add(Row(r));
        return list;
    }
    private static async Task Exec(SqlConnection c, SqlTransaction t, string sql, CancellationToken ct, params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await cmd.ExecuteNonQueryAsync(ct);
    }
    private static (string, SqlDbType, object?) P(string name, Guid value) => (name, SqlDbType.UniqueIdentifier, value);

    private static async Task<(Guid Org, DateOnly Today)> Access(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, bool prepare, bool approve, CancellationToken ct)
    {
        var scope = await Scope(c, t, a, school, null, ct);
        var canPrepare = await SqlPermissionGate.AllowsAsync(c, t, a, "yearend.prepare", ct);
        var canApprove = await SqlPermissionGate.AllowsAsync(c, t, a, "yearend.approve", ct);
        if (prepare && !canPrepare || approve && !canApprove || !prepare && !approve && !canPrepare && !canApprove)
            throw new OperationProblem(403, "لا تملك صلاحية هذا الإجراء في نهاية السنة.");
        return scope;
    }

    // ---------------------------------------------------------------- settings
    private static async Task<Policy> LoadPolicy(SqlConnection c, SqlTransaction? t, Guid school, CancellationToken ct)
    {
        var rows = await Rows(c, t, "SELECT PassPercent,MakeupMaxSubjects,AbsenceLimitPercent,FailCapPercent FROM academic.PromotionPolicy WHERE SchoolId=@s;", ct, P("@s", school));
        return rows.Count == 0 ? new Policy(50, 3, 10, 15)
            : new Policy((decimal)rows[0]["PassPercent"]!, Convert.ToInt32(rows[0]["MakeupMaxSubjects"]), (decimal)rows[0]["AbsenceLimitPercent"]!, (decimal)rows[0]["FailCapPercent"]!);
    }
    // Grades in study order; the next grade and the final grade default from that order unless the school set them.
    private static async Task<List<GradeRule>> LoadGrades(SqlConnection c, SqlTransaction? t, Guid school, CancellationToken ct)
    {
        var rows = await Rows(c, t,
            "SELECT g.GradeLevelId AS id,g.Name AS name,g.StageId AS stageId,st.SortOrder AS stageOrder,g.SortOrder AS sortOrder,g.Status AS status," +
            "r.AutoPromote AS autoPromote,r.IsFinal AS isFinal,r.NextGradeLevelId AS nextId,CAST(CASE WHEN r.GradeLevelId IS NULL THEN 0 ELSE 1 END AS bit) AS configured " +
            "FROM academic.GradeLevel g JOIN academic.Stage st ON st.StageId=g.StageId LEFT JOIN academic.PromotionGradeRule r ON r.SchoolId=g.SchoolId AND r.GradeLevelId=g.GradeLevelId " +
            "WHERE g.SchoolId=@s AND g.Status<>'archived' ORDER BY st.SortOrder,g.SortOrder,g.Name;", ct, P("@s", school));
        var ordered = rows.Where(r => (string)r["status"]! == "active").Select(r => (Guid)r["id"]!).ToList();
        return rows.Select(r =>
        {
            var id = (Guid)r["id"]!;
            var configured = (bool)r["configured"]!;
            var index = ordered.IndexOf(id);
            Guid? fallbackNext = index >= 0 && index + 1 < ordered.Count ? ordered[index + 1] : null;
            return new GradeRule(id, (string)r["name"]!, (Guid)r["stageId"]!, Convert.ToInt32(r["stageOrder"]), Convert.ToInt32(r["sortOrder"]),
                configured && (bool)r["autoPromote"]!,
                configured ? (bool)r["isFinal"]! : fallbackNext is null,
                configured ? r["nextId"] as Guid? : fallbackNext,
                (string)r["status"]!);
        }).ToList();
    }

    public async Task<object> GetSettings(AccountSession a, Guid school, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Access(c, null, a, school, false, false, ct);
        var policy = await LoadPolicy(c, null, school, ct);
        var grades = await LoadGrades(c, null, school, ct);
        var subjects = await Rows(c, null,
            "SELECT s.SubjectId AS id,s.Name AS name,CAST(CASE WHEN x.SubjectId IS NULL THEN 0 ELSE 1 END AS bit) AS excluded FROM academic.Subject s " +
            "LEFT JOIN academic.PromotionExcludedSubject x ON x.SchoolId=s.SchoolId AND x.SubjectId=s.SubjectId WHERE s.SchoolId=@s AND s.Status<>'archived' ORDER BY s.Name;", ct, P("@s", school));
        var years = await Rows(c, null, "SELECT SchoolYearId AS id,Name AS name,Status AS status,StartDate AS startDate,EndDate AS endDate FROM core.SchoolYear WHERE SchoolId=@s AND Status<>'archived' ORDER BY StartDate;", ct, P("@s", school));
        return new
        {
            policy = new { passPercent = policy.PassPercent, makeupMaxSubjects = policy.MakeupMaxSubjects, absenceLimitPercent = policy.AbsenceLimitPercent, failCapPercent = policy.FailCapPercent },
            grades = grades.Where(g => g.Status == "active").Select(g => new { id = g.Id, name = g.Name, autoPromote = g.AutoPromote, isFinal = g.IsFinal, nextGradeId = g.Next }),
            subjects,
            years,
            canPrepare = await SqlPermissionGate.AllowsAsync(c, null, a, "yearend.prepare", ct),
            canApprove = await SqlPermissionGate.AllowsAsync(c, null, a, "yearend.approve", ct)
        };
    }

    public async Task<object> SaveSettings(AccountSession a, Guid school, PromotionPolicyInput x, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Access(c, t, a, school, true, false, ct);
        if ((await Rows(c, t, "SELECT 1 AS x FROM academic.YearEndRun WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND Status IN ('draft','submitted','approved');", ct, P("@s", school))).Count > 0)
            throw new OperationProblem(409, "توجد عملية نهاية سنة قائمة حُسبت اقتراحاتها بالأسس الحالية. نفّذها أو ألغها قبل تغيير الأسس.");
        var grades = (await LoadGrades(c, t, school, ct)).ToDictionary(g => g.Id);
        foreach (var g in x.Grades ?? [])
        {
            if (!grades.ContainsKey(g.GradeId) || g.NextGradeId is Guid n && (!grades.ContainsKey(n) || n == g.GradeId))
                throw new OperationProblem(400, "صف غير معروف في إعدادات الترفيع.");
            if (g.IsFinal && g.NextGradeId is not null)
                throw new OperationProblem(400, "الصف الأخير لا ينتقل إلى صف بعده؛ طلابه يتخرجون.");
            if (!g.IsFinal && g.NextGradeId is null)
                throw new OperationProblem(400, $"حدد الصف الذي يُرفَّع إليه طلاب «{grades[g.GradeId].Name}»، أو اجعله الصف الأخير.");
        }
        await Exec(c, t,
            "MERGE academic.PromotionPolicy AS p USING (SELECT @s AS SchoolId) AS src ON p.SchoolId=src.SchoolId " +
            "WHEN MATCHED THEN UPDATE SET PassPercent=@pass,MakeupMaxSubjects=@makeup,AbsenceLimitPercent=@absence,FailCapPercent=@cap,UpdatedByUserId=@u,UpdatedAtUtc=SYSUTCDATETIME() " +
            "WHEN NOT MATCHED THEN INSERT(SchoolId,PassPercent,MakeupMaxSubjects,AbsenceLimitPercent,FailCapPercent,UpdatedByUserId) VALUES(@s,@pass,@makeup,@absence,@cap,@u);", ct,
            P("@s", school), ("@pass", SqlDbType.Decimal, x.PassPercent), ("@makeup", SqlDbType.TinyInt, (byte)x.MakeupMaxSubjects),
            ("@absence", SqlDbType.Decimal, x.AbsenceLimitPercent), ("@cap", SqlDbType.Decimal, x.FailCapPercent), P("@u", a.Id));
        foreach (var g in x.Grades ?? [])
            await Exec(c, t,
                "MERGE academic.PromotionGradeRule AS r USING (SELECT @s AS SchoolId,@g AS GradeLevelId) AS src ON r.SchoolId=src.SchoolId AND r.GradeLevelId=src.GradeLevelId " +
                "WHEN MATCHED THEN UPDATE SET AutoPromote=@auto,IsFinal=@final,NextGradeLevelId=@next " +
                "WHEN NOT MATCHED THEN INSERT(SchoolId,GradeLevelId,AutoPromote,IsFinal,NextGradeLevelId) VALUES(@s,@g,@auto,@final,@next);", ct,
                P("@s", school), P("@g", g.GradeId), ("@auto", SqlDbType.Bit, g.AutoPromote), ("@final", SqlDbType.Bit, g.IsFinal), ("@next", SqlDbType.UniqueIdentifier, g.NextGradeId));
        await Exec(c, t, "DELETE academic.PromotionExcludedSubject WHERE SchoolId=@s;", ct, P("@s", school));
        foreach (var subject in (x.ExcludedSubjectIds ?? []).Distinct())
        {
            if ((await Rows(c, t, "SELECT 1 AS ok FROM academic.Subject WHERE SchoolId=@s AND SubjectId=@id;", ct, P("@s", school), P("@id", subject))).Count == 0)
                throw new OperationProblem(400, "مادة غير معروفة في المدرسة.");
            await Exec(c, t, "INSERT academic.PromotionExcludedSubject(SchoolId,SubjectId) VALUES(@s,@id);", ct, P("@s", school), P("@id", subject));
        }
        await Audit(c, t, a, school, scope.Org, "yearend.policy.saved", "academic.PromotionPolicy", school, new { x.PassPercent, x.MakeupMaxSubjects, x.AbsenceLimitPercent, x.FailCapPercent, excluded = x.ExcludedSubjectIds?.Count ?? 0 }, ct);
        await t.CommitAsync(ct);
        return new { saved = true };
    }

    // ---------------------------------------------------------------- preparing a run
    private sealed record Candidate(Guid Student, Guid Enrollment, Guid Class, string ClassCode, Guid Grade, string Name, string Number);

    public async Task<object> CreateRun(AccountSession a, Guid school, YearEndRunInput x, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Access(c, t, a, school, true, false, ct);
        var years = await Rows(c, t, "SELECT SchoolYearId AS id,Status AS status,StartDate AS startDate,EndDate AS endDate FROM core.SchoolYear WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND SchoolYearId IN (@from,@to);", ct,
            P("@s", school), P("@from", x.FromYearId), P("@to", x.ToYearId));
        var from = years.FirstOrDefault(y => (Guid)y["id"]! == x.FromYearId);
        var to = years.FirstOrDefault(y => (Guid)y["id"]! == x.ToYearId);
        if (from is null || to is null || x.FromYearId == x.ToYearId)
            throw new OperationProblem(400, "اختر السنة المنتهية والسنة التالية من سنوات المدرسة.");
        if ((string)from["status"]! != "active")
            throw new OperationProblem(409, "السنة المنتهية يجب أن تكون السنة الدراسية النشطة.");
        if ((string)to["status"]! is not ("planned" or "active") || (DateOnly)to["startDate"]! <= (DateOnly)from["endDate"]!)
            throw new OperationProblem(409, "السنة التالية يجب أن تكون مخططة وتبدأ بعد نهاية السنة المنتهية.");
        if ((await Rows(c, t, "SELECT 1 AS x FROM academic.YearEndRun WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND FromSchoolYearId=@from AND Status<>'cancelled';", ct, P("@s", school), P("@from", x.FromYearId))).Count > 0)
            throw new OperationProblem(409, "توجد عملية نهاية سنة قائمة لهذه السنة؛ ألغها قبل إعداد غيرها.");

        var policy = await LoadPolicy(c, t, school, ct);
        var grades = (await LoadGrades(c, t, school, ct)).ToDictionary(g => g.Id);
        var candidates = (await Rows(c, t,
            "SELECT e.StudentId AS student,e.EnrollmentId AS enrollment,e.ClassSectionId AS class,cl.Code AS classCode,cl.GradeLevelId AS grade," +
            "CONCAT(p.GivenName,N' ',p.FamilyName) AS name,sp.StudentNumber AS number FROM people.StudentEnrollment e " +
            "JOIN academic.ClassSection cl ON cl.ClassSectionId=e.ClassSectionId JOIN people.StudentProfile sp ON sp.StudentId=e.StudentId JOIN people.Person p ON p.PersonId=sp.PersonId " +
            "WHERE e.SchoolId=@s AND e.SchoolYearId=@from AND e.Status='active' ORDER BY cl.Code,p.FamilyName,p.GivenName;", ct, P("@s", school), P("@from", x.FromYearId)))
            .Select(r => new Candidate((Guid)r["student"]!, (Guid)r["enrollment"]!, (Guid)r["class"]!, (string)r["classCode"]!, (Guid)r["grade"]!, (string)r["name"]!, (string)r["number"]!)).ToList();
        if (candidates.Count == 0)
            throw new OperationProblem(409, "لا يوجد طلاب مسجلون في السنة المنتهية.");

        var excluded = (await Rows(c, t, "SELECT SubjectId AS id FROM academic.PromotionExcludedSubject WHERE SchoolId=@s;", ct, P("@s", school))).Select(r => (Guid)r["id"]!).ToHashSet();
        // What each class was taught that year, per subject and term: a missing published result is "missing", never 0.
        var taught = await Rows(c, t,
            "SELECT DISTINCT ta.ClassSectionId AS class,ta.SubjectId AS subject,su.Name AS subjectName,ta.TermId AS term,tm.Name AS termName,tm.StartDate AS termStart " +
            "FROM academic.TeachingAssignment ta JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN core.AcademicTerm tm ON tm.TermId=ta.TermId " +
            "WHERE ta.SchoolId=@s AND ta.SchoolYearId=@from AND ta.Status IN ('active','ended') AND tm.Status<>'archived';", ct, P("@s", school), P("@from", x.FromYearId));
        // Latest sealed, unrevoked publication per student, subject and term (a student who changed class keeps both).
        var published = await Rows(c, t,
            "SELECT en.StudentId AS student,ta.SubjectId AS subject,ta.TermId AS term,g.Score AS score,g.MaximumScore AS maximum,pub.PublishedAtUtc AS publishedAt,pub.GradePublicationId AS pubId " +
            "FROM assessment.PublishedGrade g JOIN assessment.GradePublication pub ON pub.SchoolId=g.SchoolId AND pub.GradePublicationId=g.GradePublicationId " +
            "JOIN assessment.Gradebook b ON b.GradebookId=pub.GradebookId JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=b.TeachingAssignmentId " +
            "JOIN people.StudentEnrollment en ON en.EnrollmentId=g.EnrollmentId " +
            "WHERE g.SchoolId=@s AND ta.SchoolYearId=@from AND pub.SealedAtUtc IS NOT NULL AND pub.RevokedAtUtc IS NULL;", ct, P("@s", school), P("@from", x.FromYearId));
        var latest = published
            .GroupBy(r => ((Guid)r["student"]!, (Guid)r["subject"]!, (Guid)r["term"]!))
            .ToDictionary(gr => gr.Key, gr => gr.OrderByDescending(r => (DateTime)r["publishedAt"]!).ThenByDescending(r => (Guid)r["pubId"]!).First());
        // Attendance: a day counts as absent when every mark that day is absent or excused (Art. 22 counts both).
        var attendance = (await Rows(c, t,
            "SELECT en.StudentId AS student,COUNT(*) AS days,SUM(CASE WHEN d.absent=d.marks THEN 1 ELSE 0 END) AS absentDays FROM (" +
            "SELECT sa.EnrollmentId,se.SessionDate,COUNT(*) AS marks,SUM(CASE WHEN sa.StatusCode IN ('absent','excused') THEN 1 ELSE 0 END) AS absent " +
            "FROM attendance.StudentAttendance sa JOIN attendance.AttendanceSession se ON se.AttendanceSessionId=sa.AttendanceSessionId " +
            "WHERE sa.SchoolId=@s AND se.Status IN ('submitted','locked') AND se.SessionType IN ('student_day','student_class') GROUP BY sa.EnrollmentId,se.SessionDate) d " +
            "JOIN people.StudentEnrollment en ON en.EnrollmentId=d.EnrollmentId WHERE en.SchoolYearId=@from GROUP BY en.StudentId;", ct, P("@s", school), P("@from", x.FromYearId)))
            .ToDictionary(r => (Guid)r["student"]!, r => (Days: Convert.ToInt32(r["days"]), Absent: Convert.ToInt32(r["absentDays"])));
        // Years the student already spent in a grade, for the "repeat a grade once" rule (Art. 12-c).
        var history = (await Rows(c, t,
            "SELECT e.StudentId AS student,cl.GradeLevelId AS grade,COUNT(DISTINCT e.SchoolYearId) AS years FROM people.StudentEnrollment e JOIN academic.ClassSection cl ON cl.ClassSectionId=e.ClassSectionId " +
            "WHERE e.SchoolId=@s AND e.SchoolYearId<>@from AND e.Status IN ('completed','active','transferred') GROUP BY e.StudentId,cl.GradeLevelId;", ct, P("@s", school), P("@from", x.FromYearId)))
            .ToDictionary(r => ((Guid)r["student"]!, (Guid)r["grade"]!), r => Convert.ToInt32(r["years"]));
        var studentClasses = (await Rows(c, t, "SELECT StudentId AS student,ClassSectionId AS class FROM people.StudentEnrollment WHERE SchoolId=@s AND SchoolYearId=@from AND Status<>'cancelled';", ct, P("@s", school), P("@from", x.FromYearId)))
            .GroupBy(r => (Guid)r["student"]!).ToDictionary(g => g.Key, g => g.Select(r => (Guid)r["class"]!).ToHashSet());

        var targets = await ClassMap(c, t, school, x.FromYearId, x.ToYearId, grades, ct);
        var run = Guid.NewGuid();
        var policyJson = JsonSerializer.Serialize(new { policy.PassPercent, policy.MakeupMaxSubjects, policy.AbsenceLimitPercent, policy.FailCapPercent });
        await Exec(c, t, "INSERT academic.YearEndRun(YearEndRunId,SchoolId,FromSchoolYearId,ToSchoolYearId,Status,PolicyJson,PreparedByUserId) VALUES(@id,@s,@from,@to,'draft',@policy,@u);", ct,
            P("@id", run), P("@s", school), P("@from", x.FromYearId), P("@to", x.ToYearId), ("@policy", SqlDbType.NVarChar, policyJson), P("@u", a.Id));

        foreach (var s in candidates)
        {
            var rule = grades.TryGetValue(s.Grade, out var found) ? found : null;
            var notes = new List<string>();
            var subjects = new List<object>();
            var annuals = new List<decimal>();
            var failed = 0;
            var missing = new List<string>();
            var classes = studentClasses.GetValueOrDefault(s.Student) ?? [s.Class];
            foreach (var subject in taught.Where(r => classes.Contains((Guid)r["class"]!) && !excluded.Contains((Guid)r["subject"]!)).GroupBy(r => (Guid)r["subject"]!))
            {
                var name = (string)subject.First()["subjectName"]!;
                var terms = subject.GroupBy(r => (Guid)r["term"]!).OrderBy(g => (DateOnly)g.First()["termStart"]!).ToList();
                var percents = new List<object>();
                var values = new List<decimal>();
                foreach (var term in terms)
                {
                    var termName = (string)term.First()["termName"]!;
                    if (latest.TryGetValue((s.Student, subject.Key, term.Key), out var grade) && grade["score"] is decimal score && grade["maximum"] is decimal max && max > 0)
                    {
                        var percent = Math.Round(score * 100 / max, 2);
                        values.Add(percent);
                        percents.Add(new { term = termName, percent });
                    }
                    else
                    {
                        percents.Add(new { term = termName, percent = (decimal?)null });
                        missing.Add($"{name} ({termName})");
                    }
                }
                decimal? annual = values.Count == terms.Count && values.Count > 0 ? Math.Round(values.Average(), 2) : null;
                var subjectFailed = annual is decimal value && value < policy.PassPercent;
                if (annual is decimal av) annuals.Add(av);
                if (subjectFailed) failed++;
                subjects.Add(new { id = subject.Key, name, annual, failed = subjectFailed, terms = percents });
            }
            decimal? average = annuals.Count > 0 ? Math.Round(annuals.Average(), 2) : null;
            decimal? absence = attendance.TryGetValue(s.Student, out var att) && att.Days > 0 ? Math.Round(att.Absent * 100m / att.Days, 2) : null;
            if (absence is null) notes.Add("لا توجد سجلات حضور تكفي لحساب نسبة الغياب.");
            var overAbsence = absence is decimal ab && ab > policy.AbsenceLimitPercent;
            if (overAbsence) notes.Add($"تجاوز نسبة الغياب المسموح بها ({absence}% من {policy.AbsenceLimitPercent}%).");
            var final = rule?.IsFinal ?? false;
            var pass = final ? "graduate" : "promote";
            string suggestion;
            if (rule is null || rule.Status != "active") { suggestion = "undecided"; notes.Add("صف الطالب غير نشط في إعدادات الترفيع."); }
            else if (overAbsence) suggestion = "repeat";
            else if (rule.AutoPromote) { suggestion = pass; notes.Add("صف يُرفَّع طلابه دون اشتراط النتائج (وفق إعدادات المدرسة)."); }
            else if (missing.Count > 0) { suggestion = "undecided"; notes.Add("نتائج غير منشورة: " + string.Join("، ", missing)); }
            else if (subjects.Count == 0) { suggestion = "undecided"; notes.Add("لا توجد مواد محسوبة في الترفيع لهذا الطالب."); }
            else if (failed == 0) suggestion = pass;
            else if (failed <= policy.MakeupMaxSubjects) { suggestion = "makeup"; notes.Add($"مكمل في {failed} مادة: يُحسم بعد اختبارات الإكمال."); }
            else { suggestion = "repeat"; notes.Add($"راسب في {failed} مواد."); }
            var repeatedBefore = history.GetValueOrDefault((s.Student, s.Grade));
            if (suggestion == "repeat" && !overAbsence && repeatedBefore > 0)
            {
                suggestion = pass;
                notes.Add("سبق أن أعاد هذا الصف بسبب التحصيل، فلا يعيده مرة ثانية (المادة 12-ج).");
            }
            string? decision = suggestion is "promote" or "repeat" or "graduate" ? suggestion : null;
            Guid? target = decision switch
            {
                "promote" => targets.GetValueOrDefault((s.Class, "promote")),
                "repeat" => targets.GetValueOrDefault((s.Class, "repeat")),
                _ => null
            };
            var details = JsonSerializer.Serialize(new { subjects, notes, absence = att.Days > 0 ? new { days = att.Days, absentDays = att.Absent } : null, repeatedBefore });
            await Exec(c, t,
                "INSERT academic.YearEndDecision(YearEndRunId,StudentId,SchoolId,EnrollmentId,FromClassSectionId,FromGradeLevelId,Suggestion,Decision,TargetClassSectionId,AveragePercent,FailedSubjects,AbsencePercent,DetailsJson) " +
                "VALUES(@run,@st,@s,@en,@class,@grade,@sug,@dec,@target,@avg,@failed,@abs,@details);", ct,
                P("@run", run), P("@st", s.Student), P("@s", school), P("@en", s.Enrollment), P("@class", s.Class), P("@grade", s.Grade),
                ("@sug", SqlDbType.VarChar, suggestion), ("@dec", SqlDbType.VarChar, decision), ("@target", SqlDbType.UniqueIdentifier, target),
                ("@avg", SqlDbType.Decimal, average), ("@failed", SqlDbType.Int, subjects.Count == 0 ? null : failed), ("@abs", SqlDbType.Decimal, absence), ("@details", SqlDbType.NVarChar, details));
        }
        await Audit(c, t, a, school, scope.Org, "yearend.run.prepared", "academic.YearEndRun", run, new { from = x.FromYearId, to = x.ToYearId, students = candidates.Count }, ct);
        await t.CommitAsync(ct);
        return new { id = run, students = candidates.Count };
    }

    // Default target sections: the n-th section of a grade moves to the n-th section of the next grade
    // ("الرابع أ" to "الخامس أ"); a repeat stays in the n-th section of the same grade. Staff can change any of them.
    private static async Task<Dictionary<(Guid, string), Guid>> ClassMap(SqlConnection c, SqlTransaction t, Guid school, Guid from, Guid to, Dictionary<Guid, GradeRule> grades, CancellationToken ct)
    {
        var classes = await Rows(c, t, "SELECT ClassSectionId AS id,SchoolYearId AS year,GradeLevelId AS grade,Code AS code FROM academic.ClassSection WHERE SchoolId=@s AND SchoolYearId IN (@from,@to) AND Status='active' ORDER BY Code;", ct,
            P("@s", school), P("@from", from), P("@to", to));
        List<Guid> In(Guid year, Guid grade) => classes.Where(r => (Guid)r["year"]! == year && (Guid)r["grade"]! == grade).Select(r => (Guid)r["id"]!).ToList();
        var map = new Dictionary<(Guid, string), Guid>();
        foreach (var grade in classes.Where(r => (Guid)r["year"]! == from).Select(r => (Guid)r["grade"]!).Distinct())
        {
            var sources = In(from, grade);
            var same = In(to, grade);
            var next = grades.TryGetValue(grade, out var rule) && rule.Next is Guid n ? In(to, n) : [];
            for (var i = 0; i < sources.Count; i++)
            {
                if (next.Count > 0) map[(sources[i], "promote")] = next[Math.Min(i, next.Count - 1)];
                if (same.Count > 0) map[(sources[i], "repeat")] = same[Math.Min(i, same.Count - 1)];
            }
        }
        return map;
    }

    // ---------------------------------------------------------------- reading a run
    public async Task<object> GetRun(AccountSession a, Guid school, Guid? fromYear, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await Access(c, null, a, school, false, false, ct);
        var runs = await Rows(c, null,
            "SELECT r.YearEndRunId AS id,r.Status AS status,r.FromSchoolYearId AS fromYearId,fy.Name AS fromYearName,r.ToSchoolYearId AS toYearId,ty.Name AS toYearName,r.PolicyJson AS policy," +
            "r.PreparedByUserId AS preparedBy,r.PreparedAtUtc AS preparedAt,r.SubmittedAtUtc AS submittedAt,r.DecidedAtUtc AS decidedAt,r.DecisionNote AS decisionNote,r.ExecutedAtUtc AS executedAt," +
            "CAST(CASE WHEN EXISTS (SELECT 1 FROM security.UserAccount me JOIN security.UserAccount maker ON maker.PersonId=me.PersonId WHERE me.UserId=@u AND maker.UserId IN (r.PreparedByUserId,r.SubmittedByUserId)) OR r.PreparedByUserId=@u OR r.SubmittedByUserId=@u THEN 1 ELSE 0 END AS bit) AS isPreparer " +
            "FROM academic.YearEndRun r JOIN core.SchoolYear fy ON fy.SchoolYearId=r.FromSchoolYearId JOIN core.SchoolYear ty ON ty.SchoolYearId=r.ToSchoolYearId " +
            "WHERE r.SchoolId=@s AND (r.Status IN ('draft','submitted','approved') OR (@from IS NOT NULL AND r.Status='executed')) AND (@from IS NULL OR r.FromSchoolYearId=@from) ORDER BY fy.StartDate DESC;", ct,
            P("@s", school), P("@u", a.Id), ("@from", SqlDbType.UniqueIdentifier, fromYear));
        if (runs.Count == 0)
        {
            var history = await Rows(c, null,
                "SELECT r.YearEndRunId AS id,fy.Name AS fromYearName,ty.Name AS toYearName,r.ExecutedAtUtc AS executedAt FROM academic.YearEndRun r " +
                "JOIN core.SchoolYear fy ON fy.SchoolYearId=r.FromSchoolYearId JOIN core.SchoolYear ty ON ty.SchoolYearId=r.ToSchoolYearId WHERE r.SchoolId=@s AND r.Status='executed' ORDER BY r.ExecutedAtUtc DESC;", ct, P("@s", school));
            return new { run = (object?)null, history };
        }
        var run = runs[0];
        var id = (Guid)run["id"]!;
        var decisions = await Rows(c, null,
            "SELECT d.StudentId AS studentId,CONCAT(p.GivenName,N' ',p.FamilyName) AS name,sp.StudentNumber AS number,d.FromClassSectionId AS fromClassId,fc.Name AS fromClassName," +
            "d.FromGradeLevelId AS fromGradeId,g.Name AS fromGradeName,d.Suggestion AS suggestion,d.Decision AS decision,d.TargetClassSectionId AS targetClassId,tc.Name AS targetClassName," +
            "d.Reason AS reason,d.AveragePercent AS average,d.FailedSubjects AS failedSubjects,d.AbsencePercent AS absence,d.DetailsJson AS details,d.MakeupJson AS makeup " +
            "FROM academic.YearEndDecision d JOIN people.StudentProfile sp ON sp.StudentId=d.StudentId JOIN people.Person p ON p.PersonId=sp.PersonId " +
            "JOIN academic.ClassSection fc ON fc.ClassSectionId=d.FromClassSectionId JOIN academic.GradeLevel g ON g.GradeLevelId=d.FromGradeLevelId " +
            "LEFT JOIN academic.ClassSection tc ON tc.ClassSectionId=d.TargetClassSectionId WHERE d.YearEndRunId=@run ORDER BY fc.Code,p.FamilyName,p.GivenName;", ct, P("@run", id));
        var targets = await Rows(c, null,
            "SELECT cl.ClassSectionId AS id,cl.Name AS name,cl.GradeLevelId AS gradeId,g.Name AS gradeName,cl.Capacity AS capacity," +
            "(SELECT COUNT(*) FROM people.StudentEnrollment e WHERE e.SchoolId=cl.SchoolId AND e.ClassSectionId=cl.ClassSectionId AND e.Status='active') AS enrolled " +
            "FROM academic.ClassSection cl JOIN academic.GradeLevel g ON g.GradeLevelId=cl.GradeLevelId WHERE cl.SchoolId=@s AND cl.SchoolYearId=@to AND cl.Status='active' ORDER BY g.SortOrder,cl.Code;", ct,
            P("@s", school), P("@to", (Guid)run["toYearId"]!));
        var policy = JsonSerializer.Deserialize<JsonElement>((string)run["policy"]!);
        run.Remove("policy");
        var cap = policy.GetProperty("FailCapPercent").GetDecimal();
        // Art. 12-b: the share of a grade that fails is a warning for the approver, not a rule Awn enforces.
        var warnings = decisions.GroupBy(d => (string)d["fromGradeName"]!).Select(g =>
        {
            var total = g.Count();
            var repeats = g.Count(d => d["decision"] as string == "repeat");
            var share = total == 0 ? 0 : Math.Round(repeats * 100m / total, 1);
            return share > cap ? $"نسبة الراسبين في «{g.Key}» {share.ToString(CultureInfo.InvariantCulture)}% تتجاوز {cap.ToString("0.##", CultureInfo.InvariantCulture)}% المحددة." : null;
        }).Where(w => w is not null).ToList();
        return new
        {
            run,
            policy,
            decisions,
            targets,
            warnings,
            summary = new
            {
                total = decisions.Count,
                promote = decisions.Count(d => d["decision"] as string is "promote" or "exceptional"),
                repeat = decisions.Count(d => d["decision"] as string == "repeat"),
                graduate = decisions.Count(d => d["decision"] as string == "graduate"),
                pending = decisions.Count(d => d["decision"] is null)
            }
        };
    }

    // ---------------------------------------------------------------- editing a draft
    private static async Task<Dictionary<string, object?>> DraftRun(SqlConnection c, SqlTransaction t, Guid school, Guid run, string status, CancellationToken ct)
    {
        var rows = await Rows(c, t, "SELECT YearEndRunId AS id,Status AS status,FromSchoolYearId AS fromYear,ToSchoolYearId AS toYear,PreparedByUserId AS preparedBy,SubmittedByUserId AS submittedBy FROM academic.YearEndRun WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND YearEndRunId=@id;", ct, P("@s", school), P("@id", run));
        if (rows.Count == 0)
            throw new OperationProblem(404, "عملية نهاية السنة غير موجودة.");
        if ((string)rows[0]["status"]! != status)
            throw new OperationProblem(409, status == "draft" ? "العملية مقدمة أو معتمدة؛ لا تُعدّل إلا بعد إعادتها." : "حالة العملية لا تسمح بهذا الإجراء.");
        return rows[0];
    }
    private static async Task<(Guid Grade, Guid? Next, bool Final)> TargetGrade(SqlConnection c, SqlTransaction t, Guid school, Guid grade, CancellationToken ct)
    {
        var rule = (await LoadGrades(c, t, school, ct)).First(g => g.Id == grade);
        return (grade, rule.Next, rule.IsFinal);
    }

    public async Task<object> SaveDecision(AccountSession a, Guid school, Guid run, Guid student, YearEndDecisionInput x, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Access(c, t, a, school, true, false, ct);
        var r = await DraftRun(c, t, school, run, "draft", ct);
        var rows = await Rows(c, t, "SELECT Suggestion AS suggestion,FromGradeLevelId AS grade,FromClassSectionId AS class,DetailsJson AS details FROM academic.YearEndDecision WITH(UPDLOCK,HOLDLOCK) WHERE YearEndRunId=@run AND StudentId=@st;", ct, P("@run", run), P("@st", student));
        if (rows.Count == 0)
            throw new OperationProblem(404, "الطالب غير مدرج في هذه العملية.");
        var suggestion = (string)rows[0]["suggestion"]!;
        var grade = await TargetGrade(c, t, school, (Guid)rows[0]["grade"]!, ct);
        string? makeupJson = null;
        string? natural = suggestion is "promote" or "repeat" or "graduate" ? suggestion : null;
        if (x.Makeup is { Count: > 0 })
        {
            if (suggestion != "makeup")
                throw new OperationProblem(400, "نتائج الإكمال تُسجَّل للطالب المكمل فقط.");
            var failedSubjects = JsonSerializer.Deserialize<JsonElement>((string)rows[0]["details"]!).GetProperty("subjects").EnumerateArray()
                .Where(s => s.GetProperty("failed").GetBoolean()).Select(s => s.GetProperty("id").GetGuid()).ToHashSet();
            if (!x.Makeup.Keys.ToHashSet().SetEquals(failedSubjects) || x.Makeup.Values.Any(v => v is not ("pass" or "fail")))
                throw new OperationProblem(400, "سجّل نتيجة الإكمال (ناجح أو راسب) لكل مادة رسب فيها الطالب.");
            makeupJson = JsonSerializer.Serialize(x.Makeup);
            // Art. 11-d and 12-a-2: passing every make-up promotes; failing any make-up means repeating the grade.
            natural = x.Makeup.Values.All(v => v == "pass") ? (grade.Final ? "graduate" : "promote") : "repeat";
        }
        var decision = x.Decision ?? natural;
        if (decision is not (null or "promote" or "repeat" or "graduate" or "exceptional"))
            throw new OperationProblem(400, "القرار غير معروف.");
        if (decision == "graduate" && !grade.Final)
            throw new OperationProblem(400, "التخرج لطلاب الصف الأخير فقط.");
        if (decision == "promote" && grade.Final)
            throw new OperationProblem(400, "طلاب الصف الأخير يتخرجون؛ اختر التخرج أو إعادة الصف.");
        var reason = x.Reason?.Trim();
        if (decision is not null && decision != natural && string.IsNullOrWhiteSpace(reason))
            throw new OperationProblem(400, decision == "exceptional" ? "اكتب سبب الترفيع الاستثنائي؛ يراه المدير عند الاعتماد." : "القرار يخالف ما تقتضيه الأسس؛ اكتب السبب.");
        Guid? target = decision is "graduate" or null ? null : x.TargetClassId;
        if (target is Guid tc)
        {
            var cls = await Rows(c, t, "SELECT GradeLevelId AS grade FROM academic.ClassSection WHERE SchoolId=@s AND SchoolYearId=@to AND ClassSectionId=@id AND Status='active';", ct, P("@s", school), P("@to", (Guid)r["toYear"]!), P("@id", tc));
            if (cls.Count == 0)
                throw new OperationProblem(400, "الشعبة المختارة ليست من شعب السنة التالية النشطة.");
            var targetGrade = (Guid)cls[0]["grade"]!;
            if (decision == "promote" && targetGrade != grade.Next)
                throw new OperationProblem(400, "الترفيع العادي إلى شعبة من الصف التالي؛ لغير ذلك اختر الترفيع الاستثنائي.");
            if (decision == "repeat" && targetGrade != grade.Grade)
                throw new OperationProblem(400, "إعادة الصف تكون في شعبة من الصف نفسه.");
        }
        await Exec(c, t, "UPDATE academic.YearEndDecision SET Decision=@dec,TargetClassSectionId=@target,Reason=@reason,MakeupJson=COALESCE(@makeup,MakeupJson),UpdatedByUserId=@u,UpdatedAtUtc=SYSUTCDATETIME() WHERE YearEndRunId=@run AND StudentId=@st;", ct,
            ("@dec", SqlDbType.VarChar, decision), ("@target", SqlDbType.UniqueIdentifier, target), ("@reason", SqlDbType.NVarChar, string.IsNullOrWhiteSpace(reason) ? null : reason),
            ("@makeup", SqlDbType.NVarChar, makeupJson), P("@u", a.Id), P("@run", run), P("@st", student));
        await Audit(c, t, a, school, scope.Org, "yearend.decision.saved", "academic.YearEndRun", run, new { student, decision, target, reason, makeup = makeupJson is not null }, ct);
        await t.CommitAsync(ct);
        return new { studentId = student, decision, targetClassId = target };
    }

    // Moves every student of one section with the given decision to one target section in a single step.
    public async Task<object> SaveClassTarget(AccountSession a, Guid school, Guid run, YearEndClassInput x, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Access(c, t, a, school, true, false, ct);
        var r = await DraftRun(c, t, school, run, "draft", ct);
        if (x.Kind is not ("promote" or "repeat"))
            throw new OperationProblem(400, "حدد طلاب الترفيع أو طلاب الإعادة.");
        var source = await Rows(c, t, "SELECT TOP 1 FromGradeLevelId AS grade FROM academic.YearEndDecision WHERE YearEndRunId=@run AND FromClassSectionId=@class;", ct, P("@run", run), P("@class", x.FromClassId));
        if (source.Count == 0)
            throw new OperationProblem(404, "الشعبة غير مدرجة في هذه العملية.");
        var grade = await TargetGrade(c, t, school, (Guid)source[0]["grade"]!, ct);
        var expected = x.Kind == "promote" ? grade.Next : grade.Grade;
        if ((await Rows(c, t, "SELECT 1 AS ok FROM academic.ClassSection WHERE SchoolId=@s AND SchoolYearId=@to AND ClassSectionId=@id AND Status='active' AND GradeLevelId=@grade;", ct,
                P("@s", school), P("@to", (Guid)r["toYear"]!), P("@id", x.TargetClassId), ("@grade", SqlDbType.UniqueIdentifier, expected))).Count == 0)
            throw new OperationProblem(400, x.Kind == "promote" ? "اختر شعبة من الصف التالي في السنة التالية." : "اختر شعبة من الصف نفسه في السنة التالية.");
        await using var cmd = Command(c, t, "UPDATE academic.YearEndDecision SET TargetClassSectionId=@target,UpdatedByUserId=@u,UpdatedAtUtc=SYSUTCDATETIME() WHERE YearEndRunId=@run AND FromClassSectionId=@class AND Decision=@kind;",
            P("@target", x.TargetClassId), P("@u", a.Id), P("@run", run), P("@class", x.FromClassId), ("@kind", SqlDbType.VarChar, x.Kind));
        var changed = await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c, t, a, school, scope.Org, "yearend.class.target", "academic.YearEndRun", run, new { x.FromClassId, x.Kind, x.TargetClassId, changed }, ct);
        await t.CommitAsync(ct);
        return new { changed };
    }

    // ---------------------------------------------------------------- submit, review, execute
    private static async Task<List<string>> Problems(SqlConnection c, SqlTransaction t, Guid school, Guid run, Guid toYear, CancellationToken ct)
    {
        var problems = new List<string>();
        var rows = await Rows(c, t,
            "SELECT CONCAT(p.GivenName,N' ',p.FamilyName) AS name,d.Decision AS decision,d.TargetClassSectionId AS target,e.Status AS enrollmentStatus," +
            "(SELECT COUNT(*) FROM transport.TransportEnrollment te WHERE te.SchoolId=d.SchoolId AND te.StudentEnrollmentId=d.EnrollmentId AND te.Status IN ('active','paused')) AS transport " +
            "FROM academic.YearEndDecision d JOIN people.StudentProfile sp ON sp.StudentId=d.StudentId JOIN people.Person p ON p.PersonId=sp.PersonId JOIN people.StudentEnrollment e ON e.EnrollmentId=d.EnrollmentId " +
            "WHERE d.YearEndRunId=@run ORDER BY p.FamilyName,p.GivenName;", ct, P("@run", run));
        string Names(IEnumerable<Dictionary<string, object?>> list) { var n = list.Select(x => (string)x["name"]!).ToList(); return string.Join("، ", n.Take(5)) + (n.Count > 5 ? $" و{n.Count - 5} آخرين" : ""); }
        var undecided = rows.Where(r => r["decision"] is null).ToList();
        if (undecided.Count > 0) problems.Add($"بلا قرار نهائي ({undecided.Count}): {Names(undecided)}.");
        var fromYear = (Guid)(await Rows(c, t, "SELECT FromSchoolYearId AS y FROM academic.YearEndRun WHERE YearEndRunId=@run;", ct, P("@run", run)))[0]["y"]!;
        var missing = await Rows(c, t,
            "SELECT CONCAT(p.GivenName,N' ',p.FamilyName) AS name FROM people.StudentEnrollment e JOIN people.StudentProfile sp ON sp.StudentId=e.StudentId JOIN people.Person p ON p.PersonId=sp.PersonId " +
            "WHERE e.SchoolId=@s AND e.SchoolYearId=@from AND e.Status='active' AND NOT EXISTS (SELECT 1 FROM academic.YearEndDecision d WHERE d.YearEndRunId=@run AND d.EnrollmentId=e.EnrollmentId);", ct,
            P("@s", school), P("@from", fromYear), P("@run", run));
        if (missing.Count > 0) problems.Add($"سُجّلوا في السنة بعد إعداد القرارات ({missing.Count}): {Names(missing)}. ألغِ العملية وأعد إعدادها لتشملهم.");
        var noTarget = rows.Where(r => r["decision"] as string is "promote" or "repeat" or "exceptional" && r["target"] is null).ToList();
        if (noTarget.Count > 0) problems.Add($"بلا شعبة في السنة التالية ({noTarget.Count}): {Names(noTarget)}. أنشئ شعب السنة التالية أو اخترها.");
        var changed = rows.Where(r => (string)r["enrollmentStatus"]! != "active").ToList();
        if (changed.Count > 0) problems.Add($"تغيّر تسجيلهم بعد الإعداد ({changed.Count}): {Names(changed)}. ألغِ العملية وأعد إعدادها.");
        var bus = rows.Where(r => Convert.ToInt32(r["transport"]) > 0).ToList();
        if (bus.Count > 0) problems.Add($"لهم اشتراك نقل فعّال ({bus.Count}): {Names(bus)}. أنهِ الاشتراك قبل نهاية السنة.");
        var full = await Rows(c, t,
            "SELECT cl.Name AS name,cl.Capacity AS capacity,COUNT(*) AS incoming,(SELECT COUNT(*) FROM people.StudentEnrollment e WHERE e.SchoolId=cl.SchoolId AND e.ClassSectionId=cl.ClassSectionId AND e.Status='active') AS enrolled " +
            "FROM academic.YearEndDecision d JOIN academic.ClassSection cl ON cl.ClassSectionId=d.TargetClassSectionId WHERE d.YearEndRunId=@run AND d.Decision IN ('promote','repeat','exceptional') " +
            "GROUP BY cl.ClassSectionId,cl.SchoolId,cl.Name,cl.Capacity;", ct, P("@run", run));
        foreach (var f in full.Where(f => f["capacity"] is not null && Convert.ToInt32(f["incoming"]) + Convert.ToInt32(f["enrolled"]) > Convert.ToInt32(f["capacity"])))
            problems.Add($"سعة «{f["name"]}» {f["capacity"]} ولا تكفي {Convert.ToInt32(f["incoming"]) + Convert.ToInt32(f["enrolled"])} طالباً.");
        return problems;
    }

    public async Task<object> Submit(AccountSession a, Guid school, Guid run, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Access(c, t, a, school, true, false, ct);
        var r = await DraftRun(c, t, school, run, "draft", ct);
        var problems = await Problems(c, t, school, run, (Guid)r["toYear"]!, ct);
        if (problems.Count > 0)
            throw new OperationProblem(409, "لا يمكن التقديم للاعتماد: " + string.Join(" ", problems));
        await Exec(c, t, "UPDATE academic.YearEndRun SET Status='submitted',SubmittedByUserId=@u,SubmittedAtUtc=SYSUTCDATETIME(),DecisionNote=NULL WHERE YearEndRunId=@id;", ct, P("@u", a.Id), P("@id", run));
        await Audit(c, t, a, school, scope.Org, "yearend.run.submitted", "academic.YearEndRun", run, new { }, ct);
        await t.CommitAsync(ct);
        return new { id = run, status = "submitted" };
    }

    public async Task<object> Review(AccountSession a, Guid school, Guid run, YearEndReviewInput x, CancellationToken ct)
    {
        School(a, school);
        if (x.Action is not ("approve" or "return"))
            throw new OperationProblem(400, "اختر الاعتماد أو الإعادة للتعديل.");
        if (x.Action == "return" && string.IsNullOrWhiteSpace(x.Note))
            throw new OperationProblem(400, "اكتب سبب الإعادة للتعديل.");
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Access(c, t, a, school, false, true, ct);
        var r = await DraftRun(c, t, school, run, "submitted", ct);
        // Maker-checker: whoever prepared or submitted the decisions does not approve them.
        if ((Guid)r["preparedBy"]! == a.Id || r["submittedBy"] as Guid? == a.Id || (await Rows(c, t,
                "SELECT 1 AS x FROM security.UserAccount me JOIN security.UserAccount maker ON maker.PersonId=me.PersonId WHERE me.UserId=@u AND maker.UserId IN (@prep,@sub);", ct,
                P("@u", a.Id), P("@prep", (Guid)r["preparedBy"]!), ("@sub", SqlDbType.UniqueIdentifier, r["submittedBy"]))).Count > 0)
            throw new OperationProblem(403, "لا يعتمد قرارات نهاية السنة من أعدّها، ولو بحساب آخر للشخص نفسه.");
        await Exec(c, t, "UPDATE academic.YearEndRun SET Status=@status,DecidedByUserId=@u,DecidedAtUtc=SYSUTCDATETIME(),DecisionNote=@note WHERE YearEndRunId=@id;", ct,
            ("@status", SqlDbType.VarChar, x.Action == "approve" ? "approved" : "draft"), P("@u", a.Id), ("@note", SqlDbType.NVarChar, x.Note?.Trim()), P("@id", run));
        await Audit(c, t, a, school, scope.Org, x.Action == "approve" ? "yearend.run.approved" : "yearend.run.returned", "academic.YearEndRun", run, new { note = x.Note }, ct);
        await t.CommitAsync(ct);
        return new { id = run, status = x.Action == "approve" ? "approved" : "draft" };
    }

    public async Task<object> Cancel(AccountSession a, Guid school, Guid run, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Access(c, t, a, school, true, false, ct);
        var rows = await Rows(c, t, "SELECT Status AS status FROM academic.YearEndRun WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND YearEndRunId=@id;", ct, P("@s", school), P("@id", run));
        if (rows.Count == 0)
            throw new OperationProblem(404, "عملية نهاية السنة غير موجودة.");
        if ((string)rows[0]["status"]! is "executed" or "cancelled")
            throw new OperationProblem(409, "العملية منفذة أو ملغاة.");
        await Exec(c, t, "UPDATE academic.YearEndRun SET Status='cancelled' WHERE YearEndRunId=@id;", ct, P("@id", run));
        await Audit(c, t, a, school, scope.Org, "yearend.run.cancelled", "academic.YearEndRun", run, new { }, ct);
        await t.CommitAsync(ct);
        return new { id = run, status = "cancelled" };
    }

    /// <summary>
    /// One transaction: old enrolments completed, graduates marked, everyone else enrolled in the next year with the
    /// regular enrolment rules, the old year's assignments ended, its sections, terms and the year closed, and the next
    /// year made the active one. Anything that fails rolls the whole step back.
    /// </summary>
    public async Task<object> Execute(AccountSession a, Guid school, Guid run, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Access(c, t, a, school, true, false, ct);
        var r = await DraftRun(c, t, school, run, "approved", ct);
        var from = (Guid)r["fromYear"]!;
        var to = (Guid)r["toYear"]!;
        var problems = await Problems(c, t, school, run, to, ct);
        if (problems.Count > 0)
            throw new OperationProblem(409, "لا يمكن التنفيذ: " + string.Join(" ", problems));
        var years = await Rows(c, t, "SELECT SchoolYearId AS id,StartDate AS startDate,EndDate AS endDate,Status AS status FROM core.SchoolYear WITH(UPDLOCK,HOLDLOCK) WHERE SchoolYearId IN (@from,@to);", ct, P("@from", from), P("@to", to));
        var fromYear = years.First(y => (Guid)y["id"]! == from);
        var toYear = years.First(y => (Guid)y["id"]! == to);
        var decisions = await Rows(c, t,
            "SELECT d.StudentId AS student,d.EnrollmentId AS enrollment,d.Decision AS decision,d.TargetClassSectionId AS target,e.StartDate AS start,CONCAT(p.GivenName,N' ',p.FamilyName) AS name " +
            "FROM academic.YearEndDecision d JOIN people.StudentEnrollment e ON e.EnrollmentId=d.EnrollmentId JOIN people.StudentProfile sp ON sp.StudentId=d.StudentId JOIN people.Person p ON p.PersonId=sp.PersonId WHERE d.YearEndRunId=@run;", ct, P("@run", run));
        var yearEnd = (DateOnly)fromYear["endDate"]!;
        var nextStart = (DateOnly)toYear["startDate"]!;
        var counts = new Dictionary<string, int>();
        // Every old enrolment of the run is completed in one statement, then each student goes on.
        await Exec(c, t, "UPDATE e SET Status='completed',EndDate=CASE WHEN e.StartDate>@end THEN e.StartDate ELSE @end END FROM people.StudentEnrollment e JOIN academic.YearEndDecision d ON d.EnrollmentId=e.EnrollmentId WHERE d.YearEndRunId=@run AND e.SchoolId=@s AND e.Status='active';", ct,
            ("@end", SqlDbType.Date, yearEnd.ToDateTime(TimeOnly.MinValue)), P("@run", run), P("@s", school));
        foreach (var d in decisions)
        {
            var decision = (string)d["decision"]!;
            counts[decision] = counts.GetValueOrDefault(decision) + 1;
            if (decision == "graduate")
            {
                await Exec(c, t, "UPDATE people.StudentProfile SET Status='graduated' WHERE SchoolId=@s AND StudentId=@st;", ct, P("@s", school), P("@st", (Guid)d["student"]!));
                continue;
            }
            try
            {
                await awn_mvc.Enrollments.EnrollmentService.EnrollInTransaction(c, t, a, school, (Guid)d["student"]!, to, (Guid)d["target"]!, nextStart, "year-end " + decision, ct);
            }
            catch (awn_mvc.Enrollments.EnrollmentProblem e)
            {
                throw new OperationProblem(e.Status, $"تعذر تسجيل {d["name"]} في السنة التالية: {e.Message}");
            }
        }
        // The old year is finished: its assignments end, and its sections, terms and the year itself close.
        await Exec(c, t, "UPDATE academic.HomeroomAssignment SET Status='ended',EndedAtUtc=SYSUTCDATETIME() WHERE SchoolId=@s AND SchoolYearId=@from AND Status='active';", ct, P("@s", school), P("@from", from));
        await Exec(c, t, "UPDATE academic.TeachingAssignment SET Status='ended' WHERE SchoolId=@s AND SchoolYearId=@from AND Status='active';", ct, P("@s", school), P("@from", from));
        await Exec(c, t, "UPDATE academic.ClassSection SET Status='closed' WHERE SchoolId=@s AND SchoolYearId=@from AND Status IN ('active','inactive');", ct, P("@s", school), P("@from", from));
        await Exec(c, t, "UPDATE core.AcademicTerm SET Status='closed' WHERE SchoolId=@s AND SchoolYearId=@from AND Status IN ('planned','active');", ct, P("@s", school), P("@from", from));
        await Exec(c, t, "UPDATE core.SchoolYear SET Status='closed' WHERE SchoolId=@s AND SchoolYearId=@from;", ct, P("@s", school), P("@from", from));
        await Exec(c, t, "UPDATE core.SchoolYear SET Status='active' WHERE SchoolId=@s AND SchoolYearId=@to AND Status='planned';", ct, P("@s", school), P("@to", to));
        await Exec(c, t, "UPDATE academic.YearEndRun SET Status='executed',ExecutedByUserId=@u,ExecutedAtUtc=SYSUTCDATETIME() WHERE YearEndRunId=@id;", ct, P("@u", a.Id), P("@id", run));
        await Audit(c, t, a, school, scope.Org, "yearend.run.executed", "academic.YearEndRun", run, counts, ct);
        await t.CommitAsync(ct);
        return new { id = run, status = "executed", counts };
    }
}
