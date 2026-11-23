using System.Data;
using awn_mvc.Authentication;
using awn_mvc.AccountManagement;
using awn_mvc.SchoolOperations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace awn_mvc.Controllers;

[ApiController, Route("api/admin/audit"), Authorize(Roles = "admin")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AdminAuditController(SqlAccountStore accounts) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List([FromQuery] string? cursor, [FromQuery] int limit = 200, CancellationToken cancellation = default)
    {
        if (HttpContext.Items[typeof(AccountSession)] is not AccountSession actor)
            return Unauthorized();
        Keyset page;
        try
        {
            page = Keyset.Parse($"admin.audit|{actor.Id}", cursor, 0, Math.Clamp(limit, 1, 200),
                new KeyColumn("e.OccurredAtUtc", SqlDbType.DateTime2, true),
                new KeyColumn("e.AuditEventId", SqlDbType.BigInt, true));
        }
        catch (OperationProblem problem) { return BadRequest(new { success = false, message = problem.Message }); }
        try
        {
            await using var connection = accounts.Connect();
            await connection.OpenAsync(cancellation);
            if (!await SqlPermissionGate.AllowsAsync(connection, null, actor, "audit.read", cancellation))
                return Forbid();
            await using var command = new SqlCommand($$"""
                SELECT TOP(@lim) e.AuditEventId,e.ActionCode,e.EntityId,e.OccurredAtUtc,a.Username,
                    COALESCE(NULLIF(p.PreferredName,N''),u.Username,y.Name,t.Name,st.Name,g.Name,c.Name,su.Name,pp.PreferredName,NULLIF(CONCAT(pp.GivenName,N' ',pp.FamilyName),N' '),ep.PreferredName,NULLIF(CONCAT(ep.GivenName,N' ',ep.FamilyName),N' '),lp.PreferredName,NULLIF(CONCAT(lp.GivenName,N' ',lp.FamilyName),N' '),tp.PreferredName,NULLIF(CONCAT(tp.GivenName,N' ',tp.FamilyName),N' '),pr.Name,rr.Name,NULLIF(CONCAT(ts.Name,N' / ',tc.Name),N' / '),e.EntityId),COALESCE(u.Username,y.Code,t.Code,st.Code,g.Code,c.Code,su.Code,ps.StudentNumber,pe.EmployeeNumber,es.StudentNumber,ls.StudentNumber,te.EmployeeNumber,pr.Code,rr.Code,tc.Code)
                    {{page.Select}}
                FROM audit.AuditEvent e LEFT JOIN security.UserAccount a ON a.UserId=e.ActorUserId
                LEFT JOIN security.UserAccount u ON u.UserId=TRY_CONVERT(uniqueidentifier,e.EntityId) AND e.EntityType='security.UserAccount'
                LEFT JOIN people.Person p ON p.PersonId=u.PersonId
                LEFT JOIN core.SchoolYear y ON e.EntityType='core.SchoolYear' AND y.SchoolYearId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN core.AcademicTerm t ON e.EntityType='core.AcademicTerm' AND t.TermId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN academic.Stage st ON e.EntityType='academic.Stage' AND st.StageId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN academic.GradeLevel g ON e.EntityType='academic.GradeLevel' AND g.GradeLevelId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN academic.ClassSection c ON e.EntityType='academic.ClassSection' AND c.ClassSectionId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN academic.Subject su ON e.EntityType='academic.Subject' AND su.SubjectId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN people.StudentProfile ps ON e.EntityType='people.StudentProfile' AND ps.StudentId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN people.EmployeeProfile pe ON e.EntityType='people.EmployeeProfile' AND pe.EmployeeId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN people.GuardianProfile pg ON e.EntityType='people.GuardianProfile' AND pg.GuardianId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN people.Person pp ON pp.PersonId=COALESCE(ps.PersonId,pe.PersonId,pg.PersonId)
                LEFT JOIN people.StudentEnrollment en ON e.EntityType='people.StudentEnrollment' AND en.EnrollmentId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN people.StudentProfile es ON es.StudentId=en.StudentId
                LEFT JOIN people.Person ep ON ep.PersonId=es.PersonId
                LEFT JOIN people.StudentGuardian lg ON e.EntityType='people.StudentGuardian' AND lg.StudentGuardianId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN people.StudentProfile ls ON ls.StudentId=lg.StudentId
                LEFT JOIN people.Person lp ON lp.PersonId=ls.PersonId
                LEFT JOIN academic.TeachingAssignment ta ON e.EntityType='academic.TeachingAssignment' AND ta.TeachingAssignmentId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN people.EmployeeProfile te ON te.EmployeeId=ta.EmployeeId
                LEFT JOIN people.Person tp ON tp.PersonId=te.PersonId
                LEFT JOIN academic.PeriodDefinition pr ON e.EntityType='academic.PeriodDefinition' AND pr.PeriodId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN academic.Room rr ON e.EntityType='academic.Room' AND rr.RoomId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN academic.TimetableLesson tl ON e.EntityType='academic.TimetableLesson' AND tl.TimetableLessonId=TRY_CONVERT(uniqueidentifier,e.EntityId)
                LEFT JOIN academic.TeachingAssignment tx ON tx.TeachingAssignmentId=tl.TeachingAssignmentId
                LEFT JOIN academic.Subject ts ON ts.SubjectId=tx.SubjectId
                LEFT JOIN academic.ClassSection tc ON tc.ClassSectionId=tx.ClassSectionId
                -- H2: every module's events, within the reader's organization and school.
                WHERE (@global=1 OR (e.OrganizationId=@org AND (@school IS NULL OR e.SchoolId=@school)))
                  {{page.Where}}
                {{page.OrderBy}};
                """, connection);
            command.Parameters.Add("@lim", SqlDbType.Int).Value = page.Fetch;
            foreach (var (name, type, value) in page.Parameters)
                command.Parameters.Add(name, type).Value = value;
            command.Parameters.Add("@global", SqlDbType.Bit).Value = AdminAccountManagement.CanManage(actor);
            command.Parameters.Add("@org", SqlDbType.UniqueIdentifier).Value = (object?)actor.OrganizationId ?? DBNull.Value;
            command.Parameters.Add("@school", SqlDbType.UniqueIdentifier).Value = (object?)actor.SchoolId ?? DBNull.Value;
            var rows = new List<Dictionary<string, object?>>();
            await using var reader = await command.ExecuteReaderAsync(cancellation);
            while (await reader.ReadAsync(cancellation))
                rows.Add(new Dictionary<string, object?>
                {
                    ["id"] = reader.GetInt64(0),
                    ["action"] = reader.GetString(1).Replace("users.", ""),
                    ["targetId"] = reader.IsDBNull(2) ? null : reader.GetString(2),
                    ["createdAt"] = DateTime.SpecifyKind(reader.GetDateTime(3), DateTimeKind.Utc),
                    ["actor"] = reader.IsDBNull(4) ? "" : reader.GetString(4),
                    ["targetName"] = reader.IsDBNull(5) ? "" : reader.GetString(5),
                    ["targetUsername"] = reader.IsDBNull(6) ? "" : reader.GetString(6),
                    ["detail"] = "إجراء مسجل على الخادم",
                    ["__k0"] = reader.GetDateTime(7),
                    ["__k1"] = reader.GetInt64(8)
                });
            var (items, nextCursor) = page.Page(rows);
            return Ok(new
            {
                success = true,
                data = items,
                nextCursor
            });
        }
        catch (SqlException) { return StatusCode(503, new { success = false, message = "تعذر تحميل سجل التدقيق." }); }
    }
}




