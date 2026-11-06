using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.Authentication;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.SchoolOperations;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record HomeroomInput(Guid ClassSectionId, Guid EmployeeId);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record HomeroomEnd([Required] string Revision);

public sealed partial class HomeroomService(SqlAccountStore accounts)
{
    private static void Role(AccountSession a, bool manage=false)
    {
        if (manage ? a.Role != "principal" : a.Role is not ("teacher" or "principal"))
            throw new OperationProblem(403,"هذا السجل لمربي الصف ومدير المدرسة فقط.");
    }
    private static async Task<List<Dictionary<string,object?>>> Read(SqlConnection c, SqlTransaction? t, string sql, CancellationToken ct, params (string,SqlDbType,object?)[] ps)
    {
        await using var cmd=Command(c,t,sql,ps);
        await using var r=await cmd.ExecuteReaderAsync(ct);
        var rows=new List<Dictionary<string,object?>>();
        while(await r.ReadAsync(ct)) rows.Add(Row(r));
        return rows;
    }
    private const string Name="CONCAT(p.GivenName,N' ',p.FamilyName)";
    public async Task<object> Options(AccountSession a, CancellationToken ct)
    {
        Role(a); var school=OperationalSchool(a,null);
        await using var c=accounts.Connect(); await c.OpenAsync(ct);
        var scope=await Scope(c,null,a,school,"homeroom.read",ct);
        var employee=a.Role=="teacher"?await Employee(c,null,a,school,ct):(Guid?)null;
        var ps=new (string,SqlDbType,object?)[]{("@s",SqlDbType.UniqueIdentifier,school),("@e",SqlDbType.UniqueIdentifier,employee)};
        var assignments=await Read(c,null,"SELECT h.HomeroomAssignmentId AS id,h.ClassSectionId AS classId,h.SchoolYearId AS yearId,h.EmployeeId AS employeeId,h.RowVersion AS revision,cl.Name AS className,y.Name AS yearName,y.StartDate AS startDate,y.EndDate AS endDate,"+Name+" AS teacherName FROM academic.HomeroomAssignment h JOIN academic.ClassSection cl ON cl.SchoolId=h.SchoolId AND cl.ClassSectionId=h.ClassSectionId JOIN core.SchoolYear y ON y.SchoolYearId=h.SchoolYearId JOIN people.EmployeeProfile e ON e.EmployeeId=h.EmployeeId JOIN people.Person p ON p.PersonId=e.PersonId WHERE h.SchoolId=@s AND h.Status='active' AND(@e IS NULL OR h.EmployeeId=@e) ORDER BY y.StartDate DESC,cl.Name;",ct,ps);
        var classes=a.Role=="principal"?await Read(c,null,"SELECT cl.ClassSectionId AS id,cl.Name AS name,y.Name AS yearName FROM academic.ClassSection cl JOIN core.SchoolYear y ON y.SchoolYearId=cl.SchoolYearId WHERE cl.SchoolId=@s AND cl.Status='active' ORDER BY y.StartDate DESC,cl.Name;",ct,ps):[];
        var teachers=a.Role=="principal"?await Read(c,null,"SELECT e.EmployeeId AS id,"+Name+" AS name FROM people.EmployeeProfile e JOIN people.Person p ON p.PersonId=e.PersonId WHERE e.SchoolId=@s AND e.EmploymentStatus='active' AND EXISTS(SELECT 1 FROM security.UserAccount u JOIN security.SchoolMembership m ON m.UserId=u.UserId WHERE u.PersonId=e.PersonId AND m.SchoolId=e.SchoolId AND m.MemberType='teacher' AND m.Status='active' AND m.ValidFrom<=@d AND(m.ValidTo IS NULL OR m.ValidTo>=@d)) ORDER BY name;",ct,ps.Append(("@d",SqlDbType.Date,(object?)scope.Today.ToDateTime(TimeOnly.MinValue))).ToArray()):[];
        return new {assignments,classes,teachers};
    }
    public async Task<object> Assign(AccountSession a,HomeroomInput x,CancellationToken ct)
    {
        Role(a,true); var school=OperationalSchool(a,null);
        await using var c=accounts.Connect(); await c.OpenAsync(ct);
        await using var t=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable,ct);
        var scope=await Scope(c,t,a,school,"homeroom.manage",ct);
        var ps=new (string,SqlDbType,object?)[]{("@s",SqlDbType.UniqueIdentifier,school),("@cl",SqlDbType.UniqueIdentifier,x.ClassSectionId),("@e",SqlDbType.UniqueIdentifier,x.EmployeeId),("@u",SqlDbType.UniqueIdentifier,a.Id),("@d",SqlDbType.Date,scope.Today.ToDateTime(TimeOnly.MinValue))};
        var valid=await Read(c,t,"SELECT cl.SchoolYearId AS yearId FROM academic.ClassSection cl JOIN people.EmployeeProfile e ON e.SchoolId=cl.SchoolId AND e.EmployeeId=@e WHERE cl.SchoolId=@s AND cl.ClassSectionId=@cl AND cl.Status='active' AND e.EmploymentStatus='active' AND EXISTS(SELECT 1 FROM security.UserAccount u JOIN security.SchoolMembership m ON m.UserId=u.UserId WHERE u.PersonId=e.PersonId AND m.SchoolId=@s AND m.MemberType='teacher' AND m.Status='active' AND m.ValidFrom<=@d AND(m.ValidTo IS NULL OR m.ValidTo>=@d));",ct,ps);
        if(valid.Count!=1)throw new OperationProblem(400,"اختر شعبة ومعلمًا فعالين ضمن المدرسة.");
        await using var cmd=Command(c,t,"",ps);
        // OUTPUT without INTO is prohibited on tables with enabled triggers.
        var id=Guid.NewGuid();
        cmd.CommandText="INSERT academic.HomeroomAssignment(HomeroomAssignmentId,SchoolId,SchoolYearId,ClassSectionId,EmployeeId,AssignedByUserId) VALUES(@id,@s,@y,@cl,@e,@u);";
        cmd.Parameters.Add("@id",SqlDbType.UniqueIdentifier).Value=id;
        cmd.Parameters.Add("@y",SqlDbType.UniqueIdentifier).Value=valid[0]["yearId"]!;
        await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c,t,a,school,scope.Org,"homeroom.assigned","academic.HomeroomAssignment",id,x,ct);
        await t.CommitAsync(ct); return new {id};
    }
    public async Task<object> End(AccountSession a,Guid id,HomeroomEnd x,CancellationToken ct)
    {
        Role(a,true);var school=OperationalSchool(a,null);
        await using var c=accounts.Connect();await c.OpenAsync(ct);
        await using var t=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable,ct);
        var scope=await Scope(c,t,a,school,"homeroom.manage",ct);
        var ps=new (string,SqlDbType,object?)[]{("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,id)};
        var rows=await Read(c,t,"SELECT RowVersion AS revision FROM academic.HomeroomAssignment WITH(UPDLOCK) WHERE SchoolId=@s AND HomeroomAssignmentId=@id AND Status='active';",ct,ps);
        if(rows.Count!=1)throw new OperationProblem(404,"الإسناد غير متاح.");
        Revision((string?)rows[0]["revision"],x.Revision);
        await using var cmd=Command(c,t,"UPDATE academic.HomeroomAssignment SET Status='ended',EndedAtUtc=SYSUTCDATETIME() WHERE SchoolId=@s AND HomeroomAssignmentId=@id;",ps);await cmd.ExecuteNonQueryAsync(ct);
        await Audit(c,t,a,school,scope.Org,"homeroom.ended","academic.HomeroomAssignment",id,new{},ct);
        await t.CommitAsync(ct);return new{id};
    }
    public async Task<object> Registry(AccountSession a,Guid id,Guid? student,DateOnly? from,DateOnly? to,int offset,int limit,CancellationToken ct)
    {
        Role(a);Paging(offset,limit);var school=OperationalSchool(a,null);
        await using var c=accounts.Connect();await c.OpenAsync(ct);
        // Hold assignment ownership through all reads; revocation cannot race a detail request.
        await using var t=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable,ct);
        var scope=await Scope(c,t,a,school,"homeroom.read",ct);
        var employee=a.Role=="teacher"?await Employee(c,t,a,school,ct):(Guid?)null;
        var ps=new List<(string,SqlDbType,object?)>{("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,id),("@e",SqlDbType.UniqueIdentifier,employee),("@student",SqlDbType.UniqueIdentifier,student)};
        var assignment=await Read(c,t,"SELECT h.ClassSectionId AS classId,h.SchoolYearId AS yearId,cl.Name AS className,y.Name AS yearName,y.StartDate AS startDate,y.EndDate AS endDate FROM academic.HomeroomAssignment h JOIN academic.ClassSection cl ON cl.ClassSectionId=h.ClassSectionId JOIN core.SchoolYear y ON y.SchoolYearId=h.SchoolYearId WHERE h.SchoolId=@s AND h.HomeroomAssignmentId=@id AND h.Status='active' AND(@e IS NULL OR h.EmployeeId=@e);",ct,ps.ToArray());
        if(assignment.Count!=1)throw new OperationProblem(404,"الشعبة غير مسندة لك لتربية الصف.");
        var h=assignment[0];var start=(DateOnly)h["startDate"]!;var end=(DateOnly)h["endDate"]!;
        from??=start;to??=end;
        if(from<start||to>end||from>to)throw new OperationProblem(400,"اختر فترة ضمن السنة الدراسية.");
        ps.AddRange([("@cl",SqlDbType.UniqueIdentifier,h["classId"]),("@y",SqlDbType.UniqueIdentifier,h["yearId"]),("@from",SqlDbType.Date,from.Value.ToDateTime(TimeOnly.MinValue)),("@to",SqlDbType.Date,to.Value.ToDateTime(TimeOnly.MinValue)),("@off",SqlDbType.Int,offset),("@lim",SqlDbType.Int,limit)]);
        const string roster=" FROM people.StudentProfile st JOIN people.Person p ON p.PersonId=st.PersonId WHERE st.SchoolId=@s AND EXISTS(SELECT 1 FROM people.StudentEnrollment en WHERE en.SchoolId=st.SchoolId AND en.StudentId=st.StudentId AND en.ClassSectionId=@cl AND en.SchoolYearId=@y AND en.Status<>'cancelled' AND en.StartDate<=@to AND(en.EndDate IS NULL OR en.EndDate>=@from))";
        var students=await Read(c,t,"SELECT st.StudentId AS id,st.StudentNumber AS number,"+Name+" AS name"+roster+" ORDER BY name,st.StudentId;",ct,ps.ToArray());
        if(student.HasValue&&!students.Any(r=>(Guid)r["id"]! == student))throw new OperationProblem(404,"الطالب غير موجود في الشعبة والفترة المحددة.");
        const string attendanceFrom=" FROM attendance.StudentAttendance sa JOIN attendance.AttendanceSession ses ON ses.SchoolId=sa.SchoolId AND ses.AttendanceSessionId=sa.AttendanceSessionId JOIN people.StudentEnrollment en ON en.SchoolId=sa.SchoolId AND en.EnrollmentId=sa.EnrollmentId WHERE sa.SchoolId=@s AND en.ClassSectionId=@cl AND en.SchoolYearId=@y AND en.Status<>'cancelled' AND ses.ClassSectionId=@cl AND ses.SessionType='student_class' AND ses.Status IN('submitted','locked') AND ses.SessionDate BETWEEN @from AND @to AND ses.SessionDate>=en.StartDate AND(en.EndDate IS NULL OR ses.SessionDate<=en.EndDate) AND(@student IS NULL OR en.StudentId=@student)";
        var totals=await Read(c,t,"SELECT en.StudentId AS studentId,sa.StatusCode AS status,COUNT(*) AS count"+attendanceFrom+" GROUP BY en.StudentId,sa.StatusCode;",ct,ps.ToArray());
        var attendance=new List<Dictionary<string,object?>>();var grades=new List<Dictionary<string,object?>>();var attendanceCount=0;
        if(student.HasValue)
        {
            var count=await Read(c,t,"SELECT COUNT(*) AS n"+attendanceFrom,ct,ps.ToArray());attendanceCount=(int)count[0]["n"]!;
            attendance=await Read(c,t,"SELECT ses.SessionDate AS date,sa.StatusCode AS status,sa.Reason AS reason,(SELECT su.Name FROM academic.TimetableLesson l JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=l.TeachingAssignmentId JOIN academic.Subject su ON su.SubjectId=ta.SubjectId WHERE l.SchoolId=ses.SchoolId AND l.TimetableLessonId=ses.TimetableLessonId) AS subjectName,(SELECT Name FROM academic.PeriodDefinition pe WHERE pe.PeriodId=ses.PeriodId) AS periodName"+attendanceFrom+" ORDER BY ses.SessionDate DESC,ses.AttendanceSessionId OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;",ct,ps.ToArray());
            grades=await Read(c,t,"SELECT su.Name AS subjectName,term.Name AS termName,g.Score AS score,g.MaximumScore AS maximumScore,g.DescriptiveResult AS descriptiveResult,g.DetailsJson AS details,pub.PublishedAtUtc AS publishedAt FROM assessment.PublishedGrade g JOIN assessment.GradePublication pub ON pub.SchoolId=g.SchoolId AND pub.GradePublicationId=g.GradePublicationId JOIN assessment.Gradebook b ON b.SchoolId=pub.SchoolId AND b.GradebookId=pub.GradebookId JOIN academic.TeachingAssignment ta ON ta.SchoolId=b.SchoolId AND ta.TeachingAssignmentId=b.TeachingAssignmentId JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN people.StudentEnrollment en ON en.SchoolId=g.SchoolId AND en.EnrollmentId=g.EnrollmentId WHERE g.SchoolId=@s AND en.StudentId=@student AND en.ClassSectionId=@cl AND en.SchoolYearId=@y AND ta.ClassSectionId=@cl AND ta.SchoolYearId=@y AND pub.SealedAtUtc IS NOT NULL AND pub.RevokedAtUtc IS NULL AND NOT EXISTS(SELECT 1 FROM assessment.GradePublication p2 JOIN assessment.Gradebook b2 ON b2.SchoolId=p2.SchoolId AND b2.GradebookId=p2.GradebookId JOIN academic.TeachingAssignment ta2 ON ta2.SchoolId=b2.SchoolId AND ta2.TeachingAssignmentId=b2.TeachingAssignmentId JOIN assessment.PublishedGrade g2 ON g2.SchoolId=p2.SchoolId AND g2.GradePublicationId=p2.GradePublicationId JOIN people.StudentEnrollment en2 ON en2.SchoolId=g2.SchoolId AND en2.EnrollmentId=g2.EnrollmentId WHERE p2.SchoolId=pub.SchoolId AND ta2.ClassSectionId=ta.ClassSectionId AND ta2.SchoolYearId=ta.SchoolYearId AND ta2.SubjectId=ta.SubjectId AND ta2.TermId=ta.TermId AND en2.StudentId=en.StudentId AND en2.ClassSectionId=@cl AND en2.SchoolYearId=@y AND p2.SealedAtUtc IS NOT NULL AND p2.RevokedAtUtc IS NULL AND(p2.PublishedAtUtc>pub.PublishedAtUtc OR(p2.PublishedAtUtc=pub.PublishedAtUtc AND p2.GradePublicationId>pub.GradePublicationId))) ORDER BY term.StartDate,su.Name;",ct,ps.ToArray());
        }
        var subjects=await Read(c,t,"SELECT DISTINCT su.Name AS subjectName,term.Name AS termName FROM academic.TeachingAssignment ta JOIN academic.Subject su ON su.SubjectId=ta.SubjectId JOIN core.AcademicTerm term ON term.TermId=ta.TermId WHERE ta.SchoolId=@s AND ta.ClassSectionId=@cl AND ta.SchoolYearId=@y AND ta.Status IN('active','ended') ORDER BY termName,subjectName;",ct,ps.ToArray());
        await t.CommitAsync(ct);
        return new {assignment=h,students,totals,attendance,attendanceCount,grades,subjects,from,to,offset,limit};
    }
}
