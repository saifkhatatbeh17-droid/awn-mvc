using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Grading;

public sealed partial class GradingService
{
    public async Task<object> Sources(AccountSession a, Guid school, Guid book, CancellationToken ct)
    {
        Teacher(a);
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, BookPermission(a), ct);
        var b = await Book(c, null, a, school, book, scope.Today, ct);
        var rows = await Rows(c, null, "SELECT 'assignment' AS type,AssignmentId AS id,Title AS title,MaximumScore AS maximumScore FROM learning.Assignment WHERE SchoolId=@s AND TeachingAssignmentId=@ta AND Status IN('published','closed','archived') AND EXISTS(SELECT 1 FROM learning.Submission s JOIN learning.SubmissionRevision r ON r.SchoolId=s.SchoolId AND r.SubmissionId=s.SubmissionId AND r.RevisionNo=s.CurrentRevisionNo JOIN learning.SubmissionReview v ON v.SchoolId=r.SchoolId AND v.SubmissionRevisionId=r.SubmissionRevisionId WHERE s.AssignmentId=learning.Assignment.AssignmentId AND v.ReleasedAtUtc IS NOT NULL) UNION ALL SELECT 'exam',e.ExamId,e.Title,SUM(eq.MaximumScore) FROM assessment.Exam e JOIN assessment.ExamQuestion eq ON eq.SchoolId=e.SchoolId AND eq.ExamId=e.ExamId WHERE e.SchoolId=@s AND e.TeachingAssignmentId=@ta AND e.ResultsReleasedAtUtc IS NOT NULL GROUP BY e.ExamId,e.Title ORDER BY title,id;", ct, Ps(a, school, scope.Today).Append(("@ta", SqlDbType.UniqueIdentifier, b["teachingAssignmentId"])).ToArray());
        return new
        {
            records = rows
        };
    }
    private static async Task<List<Dictionary<string, object?>>> Preview(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, Guid id, Dictionary<string, object?> b, GradeImport x, CancellationToken ct)
    {
        if (x.Type is not ("assignment" or "exam"))
            throw new OperationProblem(400, "اختر واجبًا أو اختبارًا معلن النتائج.");
        var ps = new (string, SqlDbType, object?)[] { ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@source", SqlDbType.UniqueIdentifier, x.SourceId), ("@component", SqlDbType.UniqueIdentifier, x.ComponentId), ("@ta", SqlDbType.UniqueIdentifier, b["teachingAssignmentId"]) };
        var co = await Rows(c, t, "SELECT c.MaximumScore AS maximumScore FROM assessment.GradingComponent c JOIN assessment.Gradebook b ON b.SchoolId=c.SchoolId AND b.GradingPolicyId=c.GradingPolicyId WHERE b.SchoolId=@s AND b.GradebookId=@id AND c.GradingComponentId=@component AND c.MaximumScore IS NOT NULL;", ct, ps);
        if (co.Count != 1)
            throw new OperationProblem(400, "الاستيراد متاح لمكون رقمي ضمن السجل.");
        var source = await Rows(c, t, x.Type == "assignment" ? "SELECT a.MaximumScore AS maximumScore FROM learning.Assignment a WHERE a.SchoolId=@s AND a.AssignmentId=@source AND a.TeachingAssignmentId=@ta AND a.Status IN('published','closed','archived');" : "SELECT SUM(eq.MaximumScore) AS maximumScore FROM assessment.Exam e JOIN assessment.ExamQuestion eq ON eq.SchoolId=e.SchoolId AND eq.ExamId=e.ExamId WHERE e.SchoolId=@s AND e.ExamId=@source AND e.TeachingAssignmentId=@ta AND e.ResultsReleasedAtUtc IS NOT NULL GROUP BY e.ExamId;", ct, ps);
        if (source.Count != 1 || source[0]["maximumScore"] is not decimal sourceMax || sourceMax <= 0)
            throw new OperationProblem(404, "المصدر غير متاح لهذا الإسناد.");
        var sql = x.Type == "assignment" ? "SELECT roster.EnrollmentId AS enrollmentId,roster.StudentName AS name,latest.Score AS sourceScore,g.Score AS existingScore FROM assessment.GradebookEnrollment roster JOIN people.StudentEnrollment target ON target.EnrollmentId=roster.EnrollmentId OUTER APPLY(SELECT TOP(1) v.Score FROM learning.Submission s JOIN people.StudentEnrollment en ON en.EnrollmentId=s.EnrollmentId JOIN learning.SubmissionRevision r ON r.SubmissionId=s.SubmissionId AND r.RevisionNo=s.CurrentRevisionNo JOIN learning.SubmissionReview v ON v.SubmissionRevisionId=r.SubmissionRevisionId WHERE s.SchoolId=@s AND s.AssignmentId=@source AND en.StudentId=target.StudentId AND v.Decision='graded' AND v.ReleasedAtUtc IS NOT NULL ORDER BY v.ReleasedAtUtc DESC)latest LEFT JOIN assessment.GradeItem g ON g.SchoolId=roster.SchoolId AND g.GradebookId=roster.GradebookId AND g.EnrollmentId=roster.EnrollmentId AND g.GradingComponentId=@component WHERE roster.SchoolId=@s AND roster.GradebookId=@id ORDER BY roster.StudentName,roster.EnrollmentId;" : "SELECT roster.EnrollmentId AS enrollmentId,roster.StudentName AS name,latest.Score AS sourceScore,g.Score AS existingScore FROM assessment.GradebookEnrollment roster JOIN people.StudentEnrollment target ON target.EnrollmentId=roster.EnrollmentId OUTER APPLY(SELECT TOP(1) (SELECT SUM(r.Score) FROM assessment.ExamResponse r WHERE r.SchoolId=attempt.SchoolId AND r.ExamAttemptId=attempt.ExamAttemptId) AS Score FROM assessment.ExamAttempt attempt JOIN people.StudentEnrollment en ON en.EnrollmentId=attempt.EnrollmentId WHERE attempt.SchoolId=@s AND attempt.ExamId=@source AND en.StudentId=target.StudentId AND attempt.Status='graded' ORDER BY attempt.AttemptNo DESC)latest LEFT JOIN assessment.GradeItem g ON g.SchoolId=roster.SchoolId AND g.GradebookId=roster.GradebookId AND g.EnrollmentId=roster.EnrollmentId AND g.GradingComponentId=@component WHERE roster.SchoolId=@s AND roster.GradebookId=@id ORDER BY roster.StudentName,roster.EnrollmentId;";
        var rows = await Rows(c, t, sql, ct, ps);
        foreach (var row in rows)
        {
            row["score"] = row["sourceScore"] is decimal score ? decimal.Round(score / sourceMax * (decimal)co[0]["maximumScore"]!, 4, MidpointRounding.AwayFromZero) : null;
            row["willImport"] = row["sourceScore"] is decimal && (x.ReplaceExisting || row["existingScore"] is null);
        }
        return rows;
    }
    public async Task<object> Import(AccountSession a, Guid school, Guid id, GradeImport x, bool apply, CancellationToken ct)
    {
        Teacher(a);
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, BookPermission(a), ct);
        await Lock(c, t, school, id.ToString(), ct);
        var b = await Book(c, t, a, school, id, scope.Today, ct);
        Editable(b, x.Revision);
        var preview = await Preview(c, t, a, school, id, b, x, ct);
        var cells = preview.Where(r => (bool)r["willImport"]!).Select(r => new GradeCell((Guid)r["enrollmentId"]!, x.ComponentId, (decimal?)r["score"], null, null)).ToList();
        if (apply)
        {
            if (cells.Count == 0)
                throw new OperationProblem(409, "لا توجد علامات معلنة قابلة للاستيراد وفق الاختيارات.");
            foreach (var part in cells.Chunk(100))
                await SaveCells(c, t, a, school, id, part.ToList(), ct);
            await Exec(c, t, "EXEC assessment.TouchGradebook @SchoolId=@s,@GradebookId=@id,@ActorUserId=@u,@ExpectedRevision=@v;", ct, Ps(a, school, scope.Today, id).Append(("@v", SqlDbType.Int, (object?)x.Revision)).ToArray());
            await Audit(c, t, a, school, scope.Org, "grading.marks.imported", "assessment.Gradebook", id, new
            {
                source = x.SourceId,
                type = x.Type,
                component = x.ComponentId,
                rows = cells.Count,
                replace = x.ReplaceExisting,
                examAttempt = "latest-announced-graded"
            }, ct);
        }
        await t.CommitAsync(ct);
        return new
        {
            records = preview,
            imported = apply ? cells.Count : 0,
            available = cells.Count,
            sourceType = x.Type,
            attemptRule = x.Type == "exam" ? "latest graded attempt after result announcement" : null
        };
    }
    private static string ResultAccess(AccountSession a) => a.Role switch
    {
        "principal" => "1=1",
        "teacher" => Owner,
        "supervisor" => "security.CanSupervise(@u,@s,ta.EmployeeId,ta.SubjectId,@today)=1",
        "student" => "EXISTS(SELECT 1 FROM security.UserAccount u WHERE u.UserId=@u AND u.PersonId=st.PersonId)",
        "parent" => "EXISTS(SELECT 1 FROM people.StudentGuardian sg JOIN people.GuardianProfile gp ON gp.GuardianId=sg.GuardianId JOIN security.UserAccount u ON u.PersonId=gp.PersonId WHERE sg.SchoolId=st.SchoolId AND sg.StudentId=st.StudentId AND u.UserId=@u AND sg.Status='active' AND sg.CanViewGrades=1 AND sg.ValidFrom<=@today AND(sg.ValidTo IS NULL OR sg.ValidTo>=@today))",
        _ => "1=0"
    };
    private static string ResultPermission(AccountSession a) => a.Role switch { "principal" => "grades.publish", "teacher" => "grades.enter", "supervisor" => "grades.review", "student" or "parent" => "grades.read.published", _ => throw new OperationProblem(403, "النتائج المنشورة للمدير والطالب وولي الأمر المصرح له فقط.") };
    private const string ResultJoin = " FROM assessment.PublishedGrade g JOIN assessment.GradePublication pub ON pub.SchoolId=g.SchoolId AND pub.GradePublicationId=g.GradePublicationId JOIN assessment.Gradebook b ON b.GradebookId=pub.GradebookId JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=b.TeachingAssignmentId JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN core.SchoolYear y ON y.SchoolYearId=ta.SchoolYearId JOIN people.StudentEnrollment en ON en.EnrollmentId=g.EnrollmentId JOIN people.StudentProfile st ON st.StudentId=en.StudentId JOIN core.School sc ON sc.SchoolId=g.SchoolId ";
    private const string NewerResult = "EXISTS(SELECT 1 FROM assessment.GradePublication p2 JOIN assessment.Gradebook b2 ON b2.GradebookId=p2.GradebookId JOIN assessment.PublishedGrade g2 ON g2.SchoolId=p2.SchoolId AND g2.GradePublicationId=p2.GradePublicationId JOIN people.StudentEnrollment en2 ON en2.EnrollmentId=g2.EnrollmentId WHERE p2.SchoolId=pub.SchoolId AND b2.TeachingAssignmentId=ta.TeachingAssignmentId AND en2.StudentId=st.StudentId AND p2.SealedAtUtc IS NOT NULL AND p2.RevokedAtUtc IS NULL AND(p2.PublishedAtUtc>pub.PublishedAtUtc OR(p2.PublishedAtUtc=pub.PublishedAtUtc AND p2.GradePublicationId>pub.GradePublicationId)))";
    private const string ResultCols = "pub.GradePublicationId AS id,pub.VersionNo AS version,pub.PublishedAtUtc AS publishedAt,g.EnrollmentId AS enrollmentId,st.StudentId AS studentId,g.Score AS score,g.MaximumScore AS maximumScore,g.DescriptiveResult AS descriptiveResult,g.DetailsJson AS details,su.Name AS subjectName,cl.Name AS className,term.Name AS termName,y.Name AS yearName,sc.Name AS schoolName,CASE WHEN " + NewerResult + " THEN CAST(1 AS bit) ELSE CAST(0 AS bit) END AS superseded";
    public async Task<object> Results(AccountSession a, Guid school, Guid? student, int offset, int limit, CancellationToken ct)
    {
        School(a, school);
        Paging(offset, limit);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, ResultPermission(a), ct);
        var from = ResultJoin + " WHERE g.SchoolId=@s AND pub.SealedAtUtc IS NOT NULL AND pub.RevokedAtUtc IS NULL AND(@student IS NULL OR st.StudentId=@student) AND NOT " + NewerResult + " AND " + ResultAccess(a);
        var ps = Ps(a, school, scope.Today).Concat(new (string, SqlDbType, object?)[] { ("@student", SqlDbType.UniqueIdentifier, student), ("@off", SqlDbType.Int, offset), ("@lim", SqlDbType.Int, limit) }).ToArray();
        var count = await Rows(c, null, "SELECT COUNT(*) AS n" + from, ct, ps);
        return new
        {
            records = await Rows(c, null, "SELECT " + ResultCols + from + " ORDER BY pub.PublishedAtUtc DESC,pub.GradePublicationId,g.EnrollmentId OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;", ct, ps),
            total = count[0]["n"],
            offset,
            limit
        };
    }
    private static async Task<Dictionary<string, object?>> Result(SqlConnection c, SqlTransaction? t, AccountSession a, Guid school, Guid publication, Guid enrollment, DateOnly today, CancellationToken ct)
    {
        var rows = await Rows(c, t, "SELECT " + ResultCols + ResultJoin + " WHERE g.SchoolId=@s AND g.GradePublicationId=@id AND g.EnrollmentId=@en AND pub.SealedAtUtc IS NOT NULL AND pub.RevokedAtUtc IS NULL AND " + ResultAccess(a), ct, Ps(a, school, today, publication).Append(("@en", SqlDbType.UniqueIdentifier, (object?)enrollment)).ToArray());
        if (rows.Count != 1)
            throw new OperationProblem(404, "النتيجة المنشورة غير متاحة.");
        return rows[0];
    }
    public async Task<object> GetResult(AccountSession a, Guid school, Guid publication, Guid enrollment, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, ResultPermission(a), ct);
        var item = await Result(c, null, a, school, publication, enrollment, scope.Today, ct);
        var certificates = await Rows(c, null, "SELECT CertificateId AS id,Serial AS serial,IssuedAtUtc AS issuedAt,RevokedAtUtc AS revokedAt,RevocationReason AS revocationReason FROM assessment.Certificate WHERE SchoolId=@s AND GradePublicationId=@id AND EnrollmentId=@en ORDER BY IssuedAtUtc DESC,CertificateId;", ct, Ps(a, school, scope.Today, publication).Append(("@en", SqlDbType.UniqueIdentifier, (object?)enrollment)).ToArray());
        return new
        {
            item,
            certificates
        };
    }
    public async Task<object> Issue(AccountSession a, Guid school, Guid publication, Guid enrollment, CancellationToken ct)
    {
        if (a.Role != "principal")
            throw new OperationProblem(403, "إصدار الشهادة للمدير فقط.");
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, school, "certificates.issue", ct);
        await Lock(c, t, school, "certificate:" + publication + ":" + enrollment, ct);
        var result = await Result(c, t, a, school, publication, enrollment, scope.Today, ct);
        if ((bool)result["superseded"]!)
            throw new OperationProblem(409, "أصدر الشهادة من أحدث نسخة نتائج منشورة.");
        var ps = Ps(a, school, scope.Today, publication).Append(("@en", SqlDbType.UniqueIdentifier, (object?)enrollment)).ToArray();
        var old = await Rows(c, t, "SELECT CertificateId AS id FROM assessment.Certificate WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND GradePublicationId=@id AND EnrollmentId=@en AND RevokedAtUtc IS NULL;", ct, ps);
        if (old.Count > 0)
        {
            await t.CommitAsync(ct);
            return new
            {
                id = old[0]["id"]
            };
        }
        var id = Guid.NewGuid();
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        await Exec(c, t, "INSERT assessment.Certificate(CertificateId,SchoolId,GradePublicationId,EnrollmentId,Serial,VerificationTokenHash,EncryptedToken)VALUES(@cert,@s,@id,@en,@serial,@hash,@encrypted);", ct, ps.Concat(new (string, SqlDbType, object?)[] { ("@cert", SqlDbType.UniqueIdentifier, id), ("@serial", SqlDbType.NVarChar, "AWN-G-" + scope.Today.ToString("yyyyMMdd") + "-" + id.ToString("N").ToUpperInvariant()), ("@hash", SqlDbType.Binary, SHA256.HashData(Encoding.UTF8.GetBytes(token))), ("@encrypted", SqlDbType.NVarChar, tokens.Protect(token)) }).ToArray());
        await Audit(c, t, a, school, scope.Org, "grading.certificate.issued", "assessment.Certificate", id, new
        {
            publication,
            enrollment
        }, ct);
        await t.CommitAsync(ct);
        return new
        {
            id
        };
    }
    public async Task<object> Certificate(AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await Scope(c, null, a, school, ResultPermission(a), ct);
        var rows = await Rows(c, null, "SELECT CertificateId AS id,GradePublicationId AS publicationId,EnrollmentId AS enrollmentId,Serial AS serial,IssuedAtUtc AS issuedAt,RevokedAtUtc AS revokedAt,RevocationReason AS revocationReason,EncryptedToken AS token FROM assessment.Certificate WHERE SchoolId=@s AND CertificateId=@id;", ct, Ps(a, school, scope.Today, id));
        if (rows.Count != 1)
            throw new OperationProblem(404, "الشهادة غير متاحة.");
        var cert = rows[0];
        var item = await Result(c, null, a, school, (Guid)cert["publicationId"]!, (Guid)cert["enrollmentId"]!, scope.Today, ct);
        string? verificationPath = null;
        if (cert["token"] is string encrypted)
        {
            try
            {
                verificationPath = "/certificates/verify/" + id + "/" + tokens.Unprotect(encrypted);
            }
            catch (CryptographicException) { throw new OperationProblem(503, "مفتاح التحقق من الشهادة غير متاح؛ راجع إعدادات حماية البيانات."); }
        }
        cert.Remove("token");
        return new
        {
            certificate = cert,
            item,
            verificationPath
        };
    }
    public async Task<object> VerifyCertificate(Guid id, string token, CancellationToken ct)
    {
        if (token.Length != 64 || !token.All(Uri.IsHexDigit))
            return new
            {
                valid = false,
                status = "invalid"
            };
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var rows = await Rows(c, null, "SELECT c.Serial AS serial,c.RevokedAtUtc AS revokedAt,pub.RevokedAtUtc AS publicationRevoked,sc.Name AS schoolName,CASE WHEN " + NewerResult + " THEN CAST(1 AS bit) ELSE CAST(0 AS bit) END AS superseded FROM assessment.Certificate c JOIN assessment.GradePublication pub ON pub.SchoolId=c.SchoolId AND pub.GradePublicationId=c.GradePublicationId JOIN core.School sc ON sc.SchoolId=c.SchoolId JOIN assessment.Gradebook b ON b.GradebookId=pub.GradebookId JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=b.TeachingAssignmentId JOIN people.StudentEnrollment en ON en.EnrollmentId=c.EnrollmentId JOIN people.StudentProfile st ON st.StudentId=en.StudentId WHERE c.CertificateId=@id AND c.VerificationTokenHash=@hash AND pub.SealedAtUtc IS NOT NULL;", ct, ("@id", SqlDbType.UniqueIdentifier, id), ("@hash", SqlDbType.Binary, SHA256.HashData(Encoding.UTF8.GetBytes(token))));
        if (rows.Count != 1)
            return new
            {
                valid = false,
                status = "invalid"
            };
        var r = rows[0];
        var state = r["revokedAt"] is not null || r["publicationRevoked"] is not null ? "revoked" : (bool)r["superseded"]! ? "superseded" : "valid";
        return new
        {
            valid = state == "valid",
            status = state,
            serial = r["serial"],
            schoolName = r["schoolName"]
        };
    }
}
