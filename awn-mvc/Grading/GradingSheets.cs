using System.Data;
using awn_mvc.AccountManagement;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Grading;

public sealed partial class GradingService
{
    public async Task<object> SheetOptions(AccountSession a, Guid school, CancellationToken ct)
    {
        Teacher(a); School(a,school);
        await using var c=accounts.Connect(); await c.OpenAsync(ct);
        var scope=await Scope(c,null,a,school,BookPermission(a),ct);
        var books=await Rows(c,null,"SELECT "+BookCols+BookJoin+" WHERE b.SchoolId=@s AND p.AssessmentMode='weighted' AND (SELECT COUNT(*) FROM assessment.GradingComponent co WHERE co.SchoolId=p.SchoolId AND co.GradingPolicyId=p.GradingPolicyId)=4 AND (SELECT COUNT(*) FROM assessment.GradingComponent co WHERE co.SchoolId=p.SchoolId AND co.GradingPolicyId=p.GradingPolicyId AND co.RegistrySlot IN('month1','month2','participation','final_exam') AND co.MaximumScore IS NOT NULL)=4 AND "+Owner+" ORDER BY b.CreatedAtUtc DESC,b.GradebookId;",ct,Ps(a,school,scope.Today));
        return new { options=await Options(a,school,ct), books };
    }
    public async Task<object> SyncSheet(AccountSession a,Guid school,Guid id,CancellationToken ct)
    {
        Teacher(a); School(a,school);
        await using var c=accounts.Connect(); await c.OpenAsync(ct);
        await using var t=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable,ct);
        var scope=await Scope(c,t,a,school,BookPermission(a),ct);
        await Lock(c,t,school,id.ToString(),ct);
        var b=await Book(c,t,a,school,id,scope.Today,ct);
        var imported=await SyncElectronic(c,t,a,school,b,ct);
        if(imported>0) await Audit(c,t,a,school,scope.Org,"grading.sheet.synced","assessment.Gradebook",id,new { imported },ct);
        await t.CommitAsync(ct);
        return new { imported, readOnly=(string)b["status"]! is not ("draft" or "returned") };
    }
    // Called inside the announcement transaction: no unannounced result can reach the sheet.
    internal static async Task SyncReleasedExam(SqlConnection c,SqlTransaction t,AccountSession a,Guid school,Guid exam,DateOnly today,CancellationToken ct)
    {
        if(!await SqlPermissionGate.AllowsAsync(c,t,a,"grades.enter",ct)) return;
        var scope=await Scope(c,t,a,school,"grades.enter",ct);
        var books=await Rows(c,t,"SELECT "+BookCols+BookJoin+" WHERE b.SchoolId=@s AND b.Status IN('draft','returned') AND EXISTS(SELECT 1 FROM assessment.Exam ex WHERE ex.SchoolId=b.SchoolId AND ex.ExamId=@id AND ex.TeachingAssignmentId=b.TeachingAssignmentId AND ex.ExamKind<>'quiz' AND ex.ResultsReleasedAtUtc IS NOT NULL) AND "+Owner+" ORDER BY b.GradebookId;",ct,Ps(a,school,today,exam));
        foreach(var b in books)
        {
            await Lock(c,t,school,((Guid)b["id"]!).ToString(),ct);
            // Read again after the application lock, sharing the manual-save revision boundary.
            var current=await Book(c,t,a,school,(Guid)b["id"]!,today,ct);
            var imported=await SyncElectronic(c,t,a,school,current,ct);
            if(imported>0) await Audit(c,t,a,school,scope.Org,"grading.sheet.synced","assessment.Gradebook",(Guid)b["id"]!,new { imported,exam },ct);
        }
    }
    private static async Task<int> SyncElectronic(SqlConnection c,SqlTransaction t,AccountSession a,Guid school,Dictionary<string,object?> b,CancellationToken ct)
    {
        if((string)b["status"]! is not ("draft" or "returned") || (string)b["mode"]! != "weighted") return 0;
        var id=(Guid)b["id"]!;
        var ps=new (string,SqlDbType,object?)[]{("@s",SqlDbType.UniqueIdentifier,school),("@id",SqlDbType.UniqueIdentifier,id),("@ta",SqlDbType.UniqueIdentifier,b["teachingAssignmentId"]),("@p",SqlDbType.UniqueIdentifier,b["policyId"]),("@u",SqlDbType.UniqueIdentifier,a.Id)};
        var rosterBefore=await Rows(c,t,"SELECT COUNT(*) AS n FROM assessment.GradebookEnrollment WHERE SchoolId=@s AND GradebookId=@id;",ct,ps);
        await Exec(c,t,"EXEC assessment.SyncGradebookRoster @SchoolId=@s,@GradebookId=@id,@ActorUserId=@u;",ct,ps);
        var rosterAfter=await Rows(c,t,"SELECT COUNT(*) AS n FROM assessment.GradebookEnrollment WHERE SchoolId=@s AND GradebookId=@id;",ct,ps);
        var rosterChanged=!Equals(rosterBefore[0]["n"],rosterAfter[0]["n"]);
        var exams=await Rows(c,t,"SELECT co.GradingComponentId AS componentId,latest.ExamId AS examId FROM assessment.GradingComponent co CROSS APPLY(SELECT TOP(1) ex.ExamId FROM assessment.Exam ex WHERE ex.SchoolId=co.SchoolId AND ex.TeachingAssignmentId=@ta AND ex.ExamKind=co.RegistrySlot AND ex.ResultsReleasedAtUtc IS NOT NULL ORDER BY ex.OpensAtUtc DESC,ex.ResultsReleasedAtUtc DESC,ex.ExamId DESC) latest WHERE co.SchoolId=@s AND co.GradingPolicyId=@p AND co.RegistrySlot IN('month1','month2','final_exam') AND co.MaximumScore IS NOT NULL;",ct,ps);
        var count=0;
        foreach(var ex in exams)
        {
            var component=(Guid)ex["componentId"]!; var exam=(Guid)ex["examId"]!;
            var preview=await Preview(c,t,a,school,id,b,new GradeImport((int)b["revision"]!,component,"exam",exam,false),ct);
            foreach(var row in preview.Where(r=>r["score"] is decimal))
            {
                var en=(Guid)row["enrollmentId"]!;
                var cellPs=ps.Concat(new (string,SqlDbType,object?)[]{("@en",SqlDbType.UniqueIdentifier,en),("@co",SqlDbType.UniqueIdentifier,component),("@ex",SqlDbType.UniqueIdentifier,exam),("@score",SqlDbType.Decimal,row["score"])}).ToArray();
                // Existing manual entries are deliberately protected. Repeating sync is a no-op.
                var current=await Rows(c,t,"SELECT Score AS score,SourceExamId AS source FROM assessment.GradeItem WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND GradebookId=@id AND EnrollmentId=@en AND GradingComponentId=@co;",ct,cellPs);
                if(current.Count>0 && (current[0]["source"] is null || Equals(current[0]["source"],exam) && Equals(current[0]["score"],row["score"]))) continue;
                await Exec(c,t,"EXEC sys.sp_set_session_context @key=N'Awn.GradingActor',@value=@u;",ct,("@u",SqlDbType.UniqueIdentifier,a.Id));
                try {
                    await Exec(c,t,"UPDATE assessment.GradeItem SET Score=@score,SourceExamId=@ex,UpdatedByUserId=@u,UpdatedAtUtc=SYSUTCDATETIME() WHERE SchoolId=@s AND GradebookId=@id AND EnrollmentId=@en AND GradingComponentId=@co;IF @@ROWCOUNT=0 INSERT assessment.GradeItem(SchoolId,GradebookId,EnrollmentId,GradingComponentId,Score,SourceExamId,UpdatedByUserId) VALUES(@s,@id,@en,@co,@score,@ex,@u);",ct,cellPs);
                } finally { await Exec(c,t,"EXEC sys.sp_set_session_context @key=N'Awn.GradingActor',@value=NULL;",ct); }
                count++;
            }
        }
        if(count>0 || rosterChanged) await Exec(c,t,"EXEC assessment.TouchGradebook @SchoolId=@s,@GradebookId=@id,@ActorUserId=@u,@ExpectedRevision=@v;",ct,ps.Append(("@v",SqlDbType.Int,b["revision"])).ToArray());
        return count;
    }
}
