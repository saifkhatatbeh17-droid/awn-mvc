using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.SchoolOperations;

public sealed record HomeroomReviewBook(Guid Id,int Revision);
public sealed record HomeroomGradeReturn(Guid BookId,int Revision,[Required,StringLength(1000,MinimumLength=1)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record HomeroomGradeDecision(Guid TermId,[Required,MaxLength(100)] List<HomeroomReviewBook> Books,[StringLength(1000)] string? Note);

public sealed partial class HomeroomService
{
    private async Task<Dictionary<string,object?>> GradeContext(SqlConnection c,SqlTransaction t,AccountSession a,Guid school,Guid id,CancellationToken ct)
    {
        var employee=a.Role=="teacher"?await Employee(c,t,a,school,ct):(Guid?)null;
        var rows=await Read(c,t,"SELECT h.ClassSectionId AS classId,h.SchoolYearId AS yearId,cl.Name AS className,h.EmployeeId AS employeeId FROM academic.HomeroomAssignment h JOIN academic.ClassSection cl ON cl.ClassSectionId=h.ClassSectionId WHERE h.SchoolId=@s AND h.HomeroomAssignmentId=@id AND h.Status='active' AND(@e IS NULL OR h.EmployeeId=@e);",ct,("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,id),("@e",SqlDbType.UniqueIdentifier,employee));
        return rows.Count==1?rows[0]:throw new OperationProblem(404,"الشعبة غير مسندة لك لتربية الصف.");
    }
    private const string GradeRowsSql="""
        WITH subjects AS(
         SELECT ta.*,ROW_NUMBER() OVER(PARTITION BY ta.SubjectId ORDER BY CASE ta.Status WHEN 'active' THEN 0 ELSE 1 END,ta.CreatedAtUtc DESC,ta.TeachingAssignmentId) AS sequence
         FROM academic.TeachingAssignment ta WHERE ta.SchoolId=@s AND ta.ClassSectionId=@cl AND ta.SchoolYearId=@year AND ta.TermId=@term AND ta.Status IN('active','ended')
        ), students AS(
         SELECT DISTINCT st.StudentId,st.StudentNumber,CONCAT(p.GivenName,N' ',p.FamilyName) AS StudentName
         FROM people.StudentEnrollment en JOIN people.StudentProfile st ON st.SchoolId=en.SchoolId AND st.StudentId=en.StudentId JOIN people.Person p ON p.PersonId=st.PersonId
         JOIN core.AcademicTerm term ON term.SchoolId=en.SchoolId AND term.TermId=@term
         WHERE en.SchoolId=@s AND en.ClassSectionId=@cl AND en.SchoolYearId=@year AND en.Status<>'cancelled' AND en.StartDate<=term.EndDate AND(en.EndDate IS NULL OR en.EndDate>=term.StartDate)
        )
        SELECT st.StudentId AS studentId,st.StudentName AS studentName,st.StudentNumber AS studentNumber,su.SubjectId AS subjectId,su.Name AS subjectName,ta.TeachingAssignmentId AS assignmentId,ta.EmployeeId AS employeeId,
         b.GradebookId AS bookId,b.Revision AS revision,b.Status AS status,ro.EnrollmentId AS enrollmentId,p.TotalMaximum AS maximumScore,
         CASE WHEN b.Status IN('submitted','reviewed','approved','locked') THEN co.month1 END AS month1,co.month1Maximum,
         CASE WHEN b.Status IN('submitted','reviewed','approved','locked') THEN co.month2 END AS month2,co.month2Maximum,
         CASE WHEN b.Status IN('submitted','reviewed','approved','locked') THEN co.participation END AS participation,co.participationMaximum,
         CASE WHEN b.Status IN('submitted','reviewed','approved','locked') THEN co.finalExam END AS finalExam,co.finalExamMaximum,
         CAST(CASE WHEN b.Status IN('submitted','reviewed','approved','locked') AND co.missing=0 AND co.numericCount>0 THEN
          CASE p.RoundingRule WHEN 'nearest' THEN ROUND(co.total,0) WHEN 'floor' THEN FLOOR(co.total) WHEN 'ceiling' THEN CEILING(co.total) ELSE co.total END END AS decimal(9,4)) AS finalScore,
         p.AssessmentMode AS assessmentMode,
         CASE WHEN b.Status IN('submitted','reviewed','approved','locked') AND (p.AssessmentMode='descriptive' OR co.slots<>3) THEN (
          SELECT component.Name AS name,item.DescriptiveLevel AS level,item.Score AS score,component.MaximumScore AS maximumScore
          FROM assessment.GradingComponent component LEFT JOIN assessment.GradeItem item
            ON item.SchoolId=component.SchoolId AND item.GradingComponentId=component.GradingComponentId
            AND item.GradebookId=b.GradebookId AND item.EnrollmentId=ro.EnrollmentId
          WHERE component.SchoolId=@s AND component.GradingPolicyId=b.GradingPolicyId
          ORDER BY component.SortOrder,component.Code FOR JSON PATH, INCLUDE_NULL_VALUES
         ) END AS descriptiveMarks,
         CAST(CASE WHEN b.Status IN('submitted','reviewed','approved','locked') AND ro.EnrollmentId IS NOT NULL AND co.missing=0
          AND (p.AssessmentMode='descriptive' OR co.numericCount>0) THEN 1 ELSE 0 END AS bit) AS complete,
         CAST(CASE WHEN co.slots=3 THEN 1 ELSE 0 END AS bit) AS mapped,
         review.ReviewedAtUtc AS homeroomReviewedAt,review.ReviewedByUserId AS homeroomReviewerId,review.SubmissionRevision AS approvedRevision,
         CASE WHEN review.HomeroomGradeReviewId IS NOT NULL THEN CONCAT(reviewer.GivenName,N' ',reviewer.FamilyName) END AS homeroomReviewerName
        FROM students st CROSS JOIN subjects ta JOIN academic.Subject su ON su.SubjectId=ta.SubjectId
        OUTER APPLY(SELECT TOP(1) gb.* FROM assessment.Gradebook gb WHERE gb.SchoolId=@s AND gb.TeachingAssignmentId=ta.TeachingAssignmentId ORDER BY gb.CreatedAtUtc DESC,gb.GradebookId DESC)b
        LEFT JOIN assessment.GradingPolicy p ON p.SchoolId=b.SchoolId AND p.GradingPolicyId=b.GradingPolicyId
        OUTER APPLY(SELECT TOP(1) e.EnrollmentId FROM assessment.GradebookEnrollment e JOIN people.StudentEnrollment en ON en.SchoolId=e.SchoolId AND en.EnrollmentId=e.EnrollmentId WHERE e.SchoolId=@s AND e.GradebookId=b.GradebookId AND en.StudentId=st.StudentId ORDER BY en.StartDate DESC,e.EnrollmentId)ro
        OUTER APPLY(SELECT
         MAX(CASE WHEN c.RegistrySlot='month1' THEN g.Score END) AS month1,MAX(CASE WHEN c.RegistrySlot='month1' THEN c.MaximumScore END) AS month1Maximum,
         MAX(CASE WHEN c.RegistrySlot='month2' THEN g.Score END) AS month2,MAX(CASE WHEN c.RegistrySlot='month2' THEN c.MaximumScore END) AS month2Maximum,
         MAX(CASE WHEN c.RegistrySlot='participation' THEN g.Score END) AS participation,MAX(CASE WHEN c.RegistrySlot='participation' THEN c.MaximumScore END) AS participationMaximum,
         MAX(CASE WHEN c.RegistrySlot='final_exam' THEN g.Score END) AS finalExam,MAX(CASE WHEN c.RegistrySlot='final_exam' THEN c.MaximumScore END) AS finalExamMaximum,
         SUM(CASE WHEN c.MaximumScore IS NOT NULL THEN g.Score/NULLIF(c.MaximumScore,0)*c.WeightPercent/100*calculationPolicy.TotalMaximum END) AS total,
         COUNT(CASE WHEN c.MaximumScore IS NOT NULL THEN 1 END) AS numericCount,
         COUNT(CASE WHEN c.RegistrySlot IN('month1','month2','participation') THEN 1 END) AS slots,
         COUNT(CASE WHEN(c.IsRequired=1 OR c.MaximumScore IS NOT NULL) AND(g.GradeItemId IS NULL OR(c.MaximumScore IS NOT NULL AND g.Score IS NULL) OR(c.MaximumScore IS NULL AND g.DescriptiveLevel IS NULL)) THEN 1 END) AS missing
         FROM assessment.GradingComponent c JOIN assessment.GradingPolicy calculationPolicy ON calculationPolicy.SchoolId=c.SchoolId AND calculationPolicy.GradingPolicyId=c.GradingPolicyId LEFT JOIN assessment.GradeItem g ON g.SchoolId=c.SchoolId AND g.GradingComponentId=c.GradingComponentId AND g.GradebookId=b.GradebookId AND g.EnrollmentId=ro.EnrollmentId
         WHERE c.SchoolId=@s AND c.GradingPolicyId=b.GradingPolicyId)co
        LEFT JOIN assessment.HomeroomGradeReview review ON review.SchoolId=b.SchoolId AND review.GradebookId=b.GradebookId AND review.HomeroomAssignmentId=@id
         AND review.SubmissionRevision=b.Revision-CASE b.Status WHEN 'reviewed' THEN 1 WHEN 'approved' THEN 2 WHEN 'locked' THEN 3 ELSE 0 END
        LEFT JOIN security.UserAccount reviewerAccount ON reviewerAccount.UserId=review.ReviewedByUserId LEFT JOIN people.Person reviewer ON reviewer.PersonId=reviewerAccount.PersonId
        WHERE ta.sequence=1 AND(@student IS NULL OR st.StudentId=@student)
        ORDER BY st.StudentName,st.StudentId,su.Name;
        """;
    private static Task<List<Dictionary<string,object?>>> GradeRows(SqlConnection c,SqlTransaction t,Guid school,Guid id,Dictionary<string,object?> context,Guid term,Guid? student,CancellationToken ct)=>Read(c,t,GradeRowsSql,ct,("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,id),("@cl",SqlDbType.UniqueIdentifier,context["classId"]),("@year",SqlDbType.UniqueIdentifier,context["yearId"]),("@term",SqlDbType.UniqueIdentifier,term),("@student",SqlDbType.UniqueIdentifier,student));
    public async Task<object> Grades(AccountSession a,Guid id,Guid? term,Guid? student,CancellationToken ct)
    {
        Role(a);var school=OperationalSchool(a,null);
        await using var c=accounts.Connect();await c.OpenAsync(ct);
        await using var t=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable,ct);
        var scope=await Scope(c,t,a,school,"homeroom.read",ct);
        var context=await GradeContext(c,t,a,school,id,ct);
        var terms=await Read(c,t,"SELECT TermId AS id,Name AS name,StartDate AS startDate,EndDate AS endDate FROM core.AcademicTerm WHERE SchoolId=@s AND SchoolYearId=@y ORDER BY StartDate,TermId;",ct,("@s",SqlDbType.UniqueIdentifier,school),("@y",SqlDbType.UniqueIdentifier,context["yearId"]));
        term??=terms.FirstOrDefault(r=>(DateOnly)r["startDate"]!<=scope.Today&&(DateOnly)r["endDate"]!>=scope.Today)?["id"] as Guid?
            ??terms.LastOrDefault(r=>(DateOnly)r["startDate"]!<=scope.Today)?["id"] as Guid?
            ??(terms.Count>0?(Guid)terms[0]["id"]!:null);
        if(term is null||!terms.Any(x=>(Guid)x["id"]! == term))throw new OperationProblem(400,"اختر فصلًا ضمن سنة الشعبة.");
        var rows=await GradeRows(c,t,school,id,context,term.Value,student,ct);
        if(student.HasValue&&rows.Count==0)throw new OperationProblem(404,"الطالب أو مواد الفصل غير متاحة في هذه الشعبة.");
        await t.CommitAsync(ct);return new{terms,termId=term,rows};
    }
    public async Task<object> ApproveGrades(AccountSession a,Guid id,HomeroomGradeDecision x,CancellationToken ct)
    {
        if(a.Role!="teacher")throw new OperationProblem(403,"التدقيق الأول واعتماد كشف الشعبة لمربي الصف فقط.");
        if(x.Books is null||x.Books.Count is <1 or >100||x.Books.Any(b=>b is null||b.Id==Guid.Empty||b.Revision<1)||x.Books.Select(b=>b.Id).Distinct().Count()!=x.Books.Count)throw new OperationProblem(400,"اختر كشوفًا مختلفة بإصداراتها الحالية.");
        var school=OperationalSchool(a,null);
        await using var c=accounts.Connect();await c.OpenAsync(ct);
        await using var t=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable,ct);
        var scope=await Scope(c,t,a,school,"homeroom.read",ct);
        var context=await GradeContext(c,t,a,school,id,ct);
        var rows=await GradeRows(c,t,school,id,context,x.TermId,null,ct);
        var notified=0;
        foreach(var book in x.Books.OrderBy(b=>b.Id))
        {
            var marks=rows.Where(r=>r["bookId"] is Guid b&&b==book.Id).ToList();
            if(marks.Count==0)throw new OperationProblem(404,"الكشف ليس ضمن مواد شعبة تربية الصف وفصلها.");
            if(marks.Any(r=>(int)r["revision"]! != book.Revision||(string?)r["status"]!="submitted"||r["homeroomReviewedAt"] is not null))throw new OperationProblem(409,"تغير الكشف أو سبق اعتماده؛ حدّث البيانات قبل الاعتماد.");
            if(marks.Any(r=>!(bool)r["complete"]!))throw new OperationProblem(409,
                (string?)marks[0]["assessmentMode"]=="descriptive"
                    ? "أكمل مستويات التقييم الوصفي المطلوبة لجميع الطلاب قبل الاعتماد."
                    : "أكمل علامات جميع الطلاب وحدد الشهر الأول والثاني والمشاركة في سياسة التقييم؛ الفراغ لا يُحتسب صفرًا.");
            var ps=new (string,SqlDbType,object?)[]{("@s",SqlDbType.UniqueIdentifier,school),("@book",SqlDbType.UniqueIdentifier,book.Id),("@v",SqlDbType.Int,book.Revision),("@h",SqlDbType.UniqueIdentifier,id),("@u",SqlDbType.UniqueIdentifier,a.Id),("@employee",SqlDbType.UniqueIdentifier,marks[0]["employeeId"]),("@subject",SqlDbType.UniqueIdentifier,marks[0]["subjectId"]),("@d",SqlDbType.Date,scope.Today.ToDateTime(TimeOnly.MinValue)),("@note",SqlDbType.NVarChar,x.Note?.Trim()??"تم تدقيق علامات الشعبة واعتمادها من مربي الصف.")};
            // A captured roster may contain students not returned by the current section query.
            var missing=await Read(c,t,"SELECT COUNT(*) AS n FROM assessment.GradebookEnrollment ro JOIN assessment.Gradebook b ON b.SchoolId=ro.SchoolId AND b.GradebookId=ro.GradebookId CROSS JOIN assessment.GradingComponent co LEFT JOIN assessment.GradeItem g ON g.SchoolId=ro.SchoolId AND g.GradebookId=ro.GradebookId AND g.EnrollmentId=ro.EnrollmentId AND g.GradingComponentId=co.GradingComponentId WHERE ro.SchoolId=@s AND ro.GradebookId=@book AND co.GradingPolicyId=b.GradingPolicyId AND(co.IsRequired=1 OR co.MaximumScore IS NOT NULL) AND(g.GradeItemId IS NULL OR(co.MaximumScore IS NOT NULL AND g.Score IS NULL) OR(co.MaximumScore IS NULL AND g.DescriptiveLevel IS NULL));",ct,ps);
            if((int)missing[0]["n"]!>0)throw new OperationProblem(409,"توجد علامات ناقصة في قائمة طلاب الكشف الأصلية؛ أعده لمعلم المادة لإكمالها.");
            var captured=await Read(c,t,"SELECT COUNT(*) AS n FROM assessment.GradebookEnrollment WHERE SchoolId=@s AND GradebookId=@book;",ct,ps);
            if((int)captured[0]["n"]! != marks.Count)throw new OperationProblem(409,"قائمة طلاب الكشف لا تطابق طلاب الشعبة المعروضين؛ أعد الكشف لمعلم المادة لمراجعة التسجيلات.");
            var recipients=await Read(c,t,"SELECT DISTINCT u.UserId AS id FROM security.UserAccount u WHERE u.Status='active' AND u.UserId<>@u AND EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role role ON role.RoleId=ur.RoleId WHERE ur.UserId=u.UserId AND ur.SchoolId=@s AND role.Code='supervisor' AND ur.Status='active' AND ur.ValidFrom<=SYSUTCDATETIME() AND(ur.ValidTo IS NULL OR ur.ValidTo>SYSUTCDATETIME())) AND security.HasSchoolPermission(u.UserId,@s,'grades.review')=1 AND security.CanSupervise(u.UserId,@s,@employee,@subject,@d)=1;",ct,ps);
            if(recipients.Count==0)throw new OperationProblem(409,"لا يوجد مشرف تربوي مخول لهذه المادة حاليًا؛ يرجى مراجعة المدير لإسناد الإشراف.");
            await using var insert=Command(c,t,"INSERT assessment.HomeroomGradeReview(SchoolId,GradebookId,SubmissionRevision,HomeroomAssignmentId,ReviewedByUserId,Note) VALUES(@s,@book,@v,@h,@u,@note);",ps);await insert.ExecuteNonQueryAsync(ct);
            foreach(var recipient in recipients)
            {
                await using var notification=Command(c,t,"INSERT learning.Notification(SchoolId,RecipientUserId,Title,Body) VALUES(@s,@recipient,N'اعتماد مربي الصف لعلامات المادة',@body);",("@s",SqlDbType.UniqueIdentifier,school),("@recipient",SqlDbType.UniqueIdentifier,recipient["id"]),("@body",SqlDbType.NVarChar,$"اعتمد مربي الصف كشف {marks[0]["subjectName"]} للشعبة {context["className"]}. الكشف جاهز لتدقيقك في العلامات والنتائج؛ وبعد اعتمادك ينتقل إلى مدير المدرسة."));
                await notification.ExecuteNonQueryAsync(ct);notified++;
            }
            await Audit(c,t,a,school,scope.Org,"grading.homeroom.approved","assessment.Gradebook",book.Id,new{revision=book.Revision,homeroom=id,note=x.Note},ct);
        }
        await t.CommitAsync(ct);return new{approved=x.Books.Count,notifications=notified};
    }
    public async Task<object> ReturnGrades(AccountSession a,Guid id,HomeroomGradeReturn x,CancellationToken ct)
    {
        if(a.Role!="teacher")throw new OperationProblem(403,"إعادة الكشف من هذا السجل لمربي الصف فقط.");
        Text(x.Note,1000,"سبب إعادة الكشف");
        var school=OperationalSchool(a,null);
        await using var c=accounts.Connect();await c.OpenAsync(ct);
        await using var t=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable,ct);
        var scope=await Scope(c,t,a,school,"homeroom.read",ct);
        await GradeContext(c,t,a,school,id,ct);
        var ps=new (string,SqlDbType,object?)[]{("@s",SqlDbType.UniqueIdentifier,school),("@h",SqlDbType.UniqueIdentifier,id),("@book",SqlDbType.UniqueIdentifier,x.BookId),("@u",SqlDbType.UniqueIdentifier,a.Id),("@v",SqlDbType.Int,x.Revision),("@note",SqlDbType.NVarChar,x.Note.Trim())};
        await using var cmd=Command(c,t,"EXEC assessment.ReturnHomeroomGradebook @SchoolId=@s,@HomeroomAssignmentId=@h,@GradebookId=@book,@ActorUserId=@u,@ExpectedRevision=@v,@Note=@note;",ps);await cmd.ExecuteNonQueryAsync(ct);
        await using var notification=Command(c,t,"INSERT learning.Notification(SchoolId,RecipientUserId,Title,Body) SELECT @s,u.UserId,N'أعاد مربي الصف كشف العلامات للتصحيح',@note FROM assessment.Gradebook b JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=b.TeachingAssignmentId JOIN people.EmployeeProfile e ON e.EmployeeId=ta.EmployeeId JOIN security.UserAccount u ON u.PersonId=e.PersonId WHERE b.SchoolId=@s AND b.GradebookId=@book;",ps);await notification.ExecuteNonQueryAsync(ct);
        await Audit(c,t,a,school,scope.Org,"grading.homeroom.returned","assessment.Gradebook",x.BookId,new{x.Revision,x.Note},ct);
        await t.CommitAsync(ct);return new{id=x.BookId};
    }

}
