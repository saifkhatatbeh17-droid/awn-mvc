using System.Data;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;
namespace awn_mvc.Files;

public sealed record PrivateFilePayload(byte[] Content, string ContentType, string Name);
public sealed class PrivateFileService(SqlAccountStore accounts, IConfiguration configuration, IWebHostEnvironment environment, ILogger<PrivateFileService> logger)
{
    public const int MaxSize = 10 * 1024 * 1024;
    private string Root(SqlConnection c)
    {
        var code = c.Database.StartsWith("Awn_AcademicQA_", StringComparison.Ordinal) ? c.Database : configuration["Storage:Namespace"] ?? Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(c.DataSource + "|" + c.Database)))[..16];
        if (!System.Text.RegularExpressions.Regex.IsMatch(code, "^[A-Za-z0-9_-]{1,100}$"))
            throw new OperationProblem(503, "إعداد مساحة المرفقات غير صالح.");
        var root = Path.GetFullPath(configuration["Storage:Root"] ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Awn", "PrivateFiles"), environment.ContentRootPath);
        var publicRoot = Path.GetFullPath(environment.WebRootPath ?? Path.Combine(environment.ContentRootPath, "wwwroot"));
        if (root.Equals(publicRoot, StringComparison.OrdinalIgnoreCase) || root.StartsWith(publicRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new OperationProblem(503, "مجلد المرفقات الخاصة يجب أن يكون خارج مجلد الموقع العام.");
        return Path.Combine(root, code);
    }
    public string ResolvePhysicalPath(SqlConnection c, string key) => Physical(c, key);
    private string Physical(SqlConnection c, string key)
    {
        var root = Root(c);
        var result = Path.GetFullPath(Path.Combine(root, key));
        if (!result.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new OperationProblem(404, "الملف غير متاح.");
        return result;
    }
    private static string Content(byte[] bytes, string name)
    {
        var extension = Path.GetExtension(name).ToLowerInvariant();
        if (extension == ".png" && bytes.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }))
            return "image/png";
        if (extension is ".jpg" or ".jpeg" && bytes.Length > 3 && bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255)
            return "image/jpeg";
        if (extension == ".pdf" && bytes.AsSpan().StartsWith("%PDF-"u8))
            return "application/pdf";
        if (extension == ".txt")
        {
            try
            {
                var text = new UTF8Encoding(false, true).GetString(bytes);
                if (!text.Contains('\0'))
                    return "text/plain";
            }
            catch (DecoderFallbackException) { }
        }
        if (extension == ".docx")
        {
            try
            {
                using var zip = new ZipArchive(new MemoryStream(bytes));
                if (zip.Entries.Count < 1000 && zip.Entries.Sum(e => e.Length) < 50L * 1024 * 1024 && zip.GetEntry("[Content_Types].xml") is not null && zip.GetEntry("word/document.xml") is not null && !zip.Entries.Any(e => e.FullName.Contains("vbaProject", StringComparison.OrdinalIgnoreCase)))
                    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            }
            catch (Exception error) when (error is InvalidDataException or IOException or OverflowException) { }
        }
        throw new OperationProblem(400, "الملف غير مدعوم أو محتواه لا يطابق امتداده. ارفع PNG أو JPEG أو PDF أو TXT أو DOCX.");
    }

    public async Task<object> UploadAsync(AccountSession actor, Guid? schoolId, IFormFile file, CancellationToken cancellation)
    {
        if (file.Length is <= 0 or > MaxSize)
            throw new OperationProblem(400, "حجم الملف يجب أن يكون أكبر من صفر ولا يتجاوز 10 ميجابايت.");
        var school = School(actor, schoolId);
        await using var c = accounts.Connect();
        await c.OpenAsync(cancellation);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, cancellation);
        var scope = await Scope(c, t, actor, school, "files.upload", cancellation);
        var name = Path.GetFileName(file.FileName.Replace('\\', '/'));
        if (string.IsNullOrWhiteSpace(name) || name.Length > 255 || name.Any(char.IsControl))
            throw new OperationProblem(400, "اسم الملف غير صالح.");
        await using var incoming = file.OpenReadStream();
        using var memory = new MemoryStream();
        var buffer = new byte[81920];
        int read;
        while ((read = await incoming.ReadAsync(buffer, cancellation)) > 0)
        {
            if (memory.Length + read > MaxSize)
                throw new OperationProblem(400, "تجاوز الملف الحجم المسموح.");
            await memory.WriteAsync(buffer.AsMemory(0, read), cancellation);
        }
        var bytes = memory.ToArray();
        if (bytes.Length == 0)
            throw new OperationProblem(400, "الملف فارغ.");
        var mime = Content(bytes, name);
        // Only active files count, so a deletion frees its space. A student or parent also has a personal share,
        // so one such account cannot fill the whole school's storage.
        await using (var quota = Command(c, t, "SELECT COALESCE(SUM(SizeBytes),0),COALESCE(SUM(CASE WHEN UploadedByUserId=@u THEN SizeBytes END),0) FROM core.FileObject WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@s AND Status='active';", ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, actor.Id)))
        await using (var used = await quota.ExecuteReaderAsync(cancellation))
        {
            await used.ReadAsync(cancellation);
            if (used.GetInt64(0) + bytes.Length > configuration.GetValue<long?>("Storage:SchoolQuotaBytes").GetValueOrDefault(1024L * 1024 * 1024))
                throw new OperationProblem(409, "وصلت المدرسة إلى مساحة المرفقات المسموحة.");
            if (actor.Role is "student" or "parent" && used.GetInt64(1) + bytes.Length > configuration.GetValue<long?>("Storage:LearnerQuotaBytes").GetValueOrDefault(100L * 1024 * 1024))
                throw new OperationProblem(409, "وصلت إلى المساحة المسموحة لمرفقاتك؛ احذف ملفات لم تعد تحتاجها.");
        }
        var id = Guid.NewGuid();
        var key = school.ToString("N") + "/" + id.ToString("N");
        var target = Physical(c, key);
        Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        var written = false;
        var committed = false;
        try
        {
            await using (var output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, true))
            {
                written = true;
                await output.WriteAsync(bytes, cancellation);
            }
            await using (var cmd = Command(c, t, "INSERT core.FileObject(FileObjectId,SchoolId,StorageKey,OriginalName,ContentType,SizeBytes,Sha256,Classification,UploadedByUserId) VALUES(@id,@s,@key,@name,@type,@size,@hash,'personal',@u);", ("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@key", SqlDbType.NVarChar, key), ("@name", SqlDbType.NVarChar, name), ("@type", SqlDbType.VarChar, mime), ("@size", SqlDbType.BigInt, bytes.Length), ("@hash", SqlDbType.Binary, SHA256.HashData(bytes)), ("@u", SqlDbType.UniqueIdentifier, actor.Id)))
                await cmd.ExecuteNonQueryAsync(cancellation);
            await Audit(c, t, actor, school, scope.Org, "files.upload", "core.FileObject", id, new
            {
                name,
                size = bytes.Length
            }, cancellation);
            await t.CommitAsync(cancellation);
            committed = true;
            return new
            {
                id,
                name,
                size = bytes.Length,
                contentType = mime
            };
        }
        finally { if (written && !committed) { try { System.IO.File.Delete(target); } catch (IOException) { logger.LogWarning("An uncommitted private upload requires cleanup."); } } }
    }
    public async Task<PrivateFilePayload> DownloadAsync(AccountSession actor, Guid id, Guid? schoolId, CancellationToken cancellation)
    {
        var school = School(actor, schoolId);
        await using var c = accounts.Connect();
        await c.OpenAsync(cancellation);
        var scope = await Scope(c, null, actor, school, null, cancellation);
        var review = await SqlPermissionGate.AllowsAsync(c, null, actor, "plans.review", cancellation);
        var decide = await SqlPermissionGate.AllowsAsync(c, null, actor, "leave.decide", cancellation);
        var integrationsRead = await SqlPermissionGate.AllowsAsync(c, null, actor, "integrations.read", cancellation);
        var studentsRead = await SqlPermissionGate.AllowsAsync(c, null, actor, "profiles.students.read", cancellation);
        var employeesRead = await SqlPermissionGate.AllowsAsync(c, null, actor, "profiles.employees.read", cancellation);
        var assignmentAccess=awn_mvc.Learning.LearningService.AssignmentAccess(actor.Role);
        var resourceAccess=awn_mvc.Learning.LearningService.ResourceAccess(actor.Role);
        var assignmentRead=(actor.Role is "teacher" or "student") && await SqlPermissionGate.AllowsAsync(c,null,actor,actor.Role=="teacher"?"assignments.manage":"assignments.read",cancellation);
        var resourceRead=(actor.Role is "teacher" or "student") && await SqlPermissionGate.AllowsAsync(c,null,actor,actor.Role=="teacher"?"resources.manage":"resources.read",cancellation);
        var submissionAccess=actor.Role=="teacher"?awn_mvc.Learning.LearningService.TeacherAccess:"EXISTS(SELECT 1 FROM people.StudentEnrollment se JOIN people.StudentProfile sp ON sp.StudentId=se.StudentId JOIN security.UserAccount us ON us.PersonId=sp.PersonId WHERE se.EnrollmentId=sb.EnrollmentId AND us.UserId=@u)";
        var ownEmployment=await SqlPermissionGate.AllowsAsync(c,null,actor,"employee.self.read",cancellation);
        var contractFiles=" OR(@ownEmployment=1 AND EXISTS(SELECT 1 FROM hr.EmploymentContract ec JOIN people.EmployeeProfile em ON em.SchoolId=ec.SchoolId AND em.EmployeeId=ec.EmployeeId JOIN security.UserAccount us ON us.PersonId=em.PersonId WHERE ec.SchoolId=f.SchoolId AND ec.DocumentFileObjectId=f.FileObjectId AND ec.Status<>'draft' AND us.UserId=@u))";
        var learningFiles=" OR(@assignmentRead=1 AND EXISTS(SELECT 1 FROM learning.AssignmentFile af JOIN learning.Assignment a ON a.SchoolId=af.SchoolId AND a.AssignmentId=af.AssignmentId JOIN academic.TeachingAssignment ta ON ta.SchoolId=a.SchoolId AND ta.TeachingAssignmentId=a.TeachingAssignmentId WHERE af.SchoolId=f.SchoolId AND af.FileObjectId=f.FileObjectId AND "+assignmentAccess+")) OR(@assignmentRead=1 AND EXISTS(SELECT 1 FROM learning.SubmissionRevisionFile rf JOIN learning.SubmissionRevision rv ON rv.SchoolId=rf.SchoolId AND rv.SubmissionRevisionId=rf.SubmissionRevisionId JOIN learning.Submission sb ON sb.SchoolId=rv.SchoolId AND sb.SubmissionId=rv.SubmissionId JOIN learning.Assignment a ON a.SchoolId=sb.SchoolId AND a.AssignmentId=sb.AssignmentId JOIN academic.TeachingAssignment ta ON ta.SchoolId=a.SchoolId AND ta.TeachingAssignmentId=a.TeachingAssignmentId WHERE rf.SchoolId=f.SchoolId AND rf.FileObjectId=f.FileObjectId AND "+submissionAccess+")) OR(@resourceRead=1 AND EXISTS(SELECT 1 FROM learning.ResourceFile rf JOIN learning.Resource r ON r.SchoolId=rf.SchoolId AND r.ResourceId=rf.ResourceId JOIN academic.TeachingAssignment ta ON ta.SchoolId=r.SchoolId AND ta.TeachingAssignmentId=r.TargetTeachingAssignmentId WHERE rf.SchoolId=f.SchoolId AND rf.FileObjectId=f.FileObjectId AND "+resourceAccess+"))";
        await using var cmd = Command(c, null, "SELECT f.StorageKey,f.OriginalName,f.ContentType,f.Sha256 FROM core.FileObject f WHERE f.FileObjectId=@id AND f.SchoolId=@s AND f.Status='active' AND((f.UploadedByUserId=@u AND NOT EXISTS(SELECT 1 FROM operations.ExportJob ej WHERE ej.SchoolId=f.SchoolId AND ej.FileObjectId=f.FileObjectId)) OR(@integrationsRead=1 AND EXISTS(SELECT 1 FROM operations.ExportJob ej WHERE ej.SchoolId=f.SchoolId AND ej.FileObjectId=f.FileObjectId AND ((@studentsRead=1 AND ej.EntityType IN('students','openemis_students')) OR(@employeesRead=1 AND ej.EntityType IN('employees','staff','openemis_staff'))))) OR(@decide=1 AND EXISTS(SELECT 1 FROM attendance.LeaveRequest lr WHERE lr.SchoolId=f.SchoolId AND lr.AttachmentFileObjectId=f.FileObjectId)) OR(@review=1 AND EXISTS(SELECT 1 FROM learning.PlanVersion v JOIN learning.[Plan] pl ON pl.PlanId=v.PlanId JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=pl.TeachingAssignmentId CROSS APPLY OPENJSON(v.PayloadJson,'$.fileIds') j WHERE v.SchoolId=f.SchoolId AND TRY_CONVERT(uniqueidentifier,j.value)=f.FileObjectId AND pl.Status<>'draft' AND(@scopeAll=1 OR security.CanSupervise(@u,@s,ta.EmployeeId,ta.SubjectId,@today)=1)))"+learningFiles+contractFiles+");", ("@ownEmployment",SqlDbType.Bit,ownEmployment),("@assignmentRead",SqlDbType.Bit,assignmentRead),("@resourceRead",SqlDbType.Bit,resourceRead),("@id", SqlDbType.UniqueIdentifier, id), ("@s", SqlDbType.UniqueIdentifier, school), ("@u", SqlDbType.UniqueIdentifier, actor.Id), ("@review", SqlDbType.Bit, review), ("@decide", SqlDbType.Bit, decide), ("@integrationsRead", SqlDbType.Bit, integrationsRead), ("@studentsRead", SqlDbType.Bit, studentsRead), ("@employeesRead", SqlDbType.Bit, employeesRead), ("@scopeAll", SqlDbType.Bit, actor.Role != "supervisor"), ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)));
        string key, name, mime;
        byte[] hash;
        await using (var r = await cmd.ExecuteReaderAsync(cancellation))
        {
            if (!await r.ReadAsync(cancellation))
                throw new OperationProblem(404, "الملف غير متاح لهذا الحساب.");
            key = r.GetString(0);
            name = r.GetString(1);
            mime = r.GetString(2);
            hash = (byte[])r[3];
        }
        var path = Physical(c, key);
        if (!System.IO.File.Exists(path))
            throw new OperationProblem(503, "ملف التخزين غير متاح؛ راجع مسؤول النظام.");
        var bytes = await System.IO.File.ReadAllBytesAsync(path, cancellation);
        if (!CryptographicOperations.FixedTimeEquals(hash, SHA256.HashData(bytes)))
            throw new OperationProblem(503, "تعذر التحقق من سلامة الملف.");
        return new PrivateFilePayload(bytes, mime, name);
    }
    public async Task DeleteAsync(AccountSession actor, Guid id, Guid? schoolId, CancellationToken cancellation)
    {
        var school = School(actor, schoolId);
        await using var c = accounts.Connect();
        await c.OpenAsync(cancellation);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, cancellation);
        var scope = await Scope(c, t, actor, school, "files.upload", cancellation);
        await using (var linked = Command(c, t, "SELECT (SELECT COUNT(*) FROM hr.EmploymentContract WHERE SchoolId=@s AND DocumentFileObjectId=@id)+(SELECT COUNT(*) FROM operations.ExportJob WHERE SchoolId=@s AND FileObjectId=@id)+(SELECT COUNT(*) FROM attendance.LeaveRequest WHERE SchoolId=@s AND AttachmentFileObjectId=@id)+(SELECT COUNT(*) FROM learning.PlanVersion v CROSS APPLY OPENJSON(v.PayloadJson,'$.fileIds') j WHERE v.SchoolId=@s AND TRY_CONVERT(uniqueidentifier,j.value)=@id)+(SELECT COUNT(*) FROM learning.AssignmentFile WHERE SchoolId=@s AND FileObjectId=@id)+(SELECT COUNT(*) FROM learning.SubmissionRevision WHERE SchoolId=@s AND AttachmentFileObjectId=@id)+(SELECT COUNT(*) FROM learning.SubmissionRevisionFile WHERE SchoolId=@s AND FileObjectId=@id)+(SELECT COUNT(*) FROM learning.ResourceFile WHERE SchoolId=@s AND FileObjectId=@id)+(SELECT COUNT(*) FROM learning.Message WHERE SchoolId=@s AND AttachmentFileObjectId=@id);", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id)))
        if (Convert.ToInt32(await linked.ExecuteScalarAsync(cancellation)) > 0)
            throw new OperationProblem(409, "الملف مرتبط بسجل؛ لا يمكن حذفه.");
        await using (var cmd = Command(c, t, "UPDATE core.FileObject SET Status='deleted' WHERE SchoolId=@s AND FileObjectId=@id AND UploadedByUserId=@u AND Status='active';", ("@s", SqlDbType.UniqueIdentifier, school), ("@id", SqlDbType.UniqueIdentifier, id), ("@u", SqlDbType.UniqueIdentifier, actor.Id)))
        if (await cmd.ExecuteNonQueryAsync(cancellation) != 1)
            throw new OperationProblem(404, "الملف غير متاح.");
        await Audit(c, t, actor, school, scope.Org, "files.delete", "core.FileObject", id, new
        {
            softDelete = true
        }, cancellation);
        await t.CommitAsync(cancellation);
    }
}
