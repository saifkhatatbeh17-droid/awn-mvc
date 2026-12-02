using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using awn_mvc.AccountManagement;
using awn_mvc.Authentication;
using awn_mvc.SchoolOperations;
using Microsoft.Data.SqlClient;
using static awn_mvc.SchoolOperations.SchoolOperation;

namespace awn_mvc.Transport;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record VehicleInput(
    Guid? Id,
    [Required, StringLength(50)] string RegistrationNo,
    [Required, Range(1, 150)] short Capacity,
    [Required, StringLength(20)] string Status, // active, maintenance, retired, inactive
    string? Revision = null
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RouteInput(
    Guid? Id,
    [Required, StringLength(50)] string Code,
    [Required, StringLength(150)] string Name,
    [Required, StringLength(20)] string Status, // active, inactive, archived
    string? Revision = null
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RouteStopInput(
    Guid? Id,
    [Required, StringLength(150)] string Name,
    [Required, Range(1, 100)] short SequenceNo,
    TimeOnly? PlannedArrival,
    [Range(-90, 90)] decimal? Latitude,
    [Range(-180, 180)] decimal? Longitude
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CreateRunInput(
    [Required] Guid RouteId,
    [Required] DateOnly RunDate,
    [Required, StringLength(20)] string Direction, // morning, afternoon
    [Required] Guid VehicleId,
    [Required] Guid DriverEmployeeId
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record UpdateRunStatusInput(
    [Required, StringLength(20)] string Status // in_progress, completed, cancelled
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record StudentRideActionInput(
    [Required] Guid TransportEnrollmentId
);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record TransportEnrollmentInput(
    Guid? Id,
    [Required] Guid StudentEnrollmentId,
    [Required] Guid RouteId,
    [Required] Guid PickupRouteStopId,
    [Required] Guid DropoffRouteStopId,
    [Required] DateOnly ValidFrom,
    DateOnly? ValidTo,
    [Required, StringLength(20)] string Status, // active, paused, ended
    string? Revision = null
);

// "Won't ride today": sent by a guardian for one child and one day (morning, afternoon or both).
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RideNoticeInput(
    [Required] Guid TransportEnrollmentId,
    [Required] DateOnly NoticeDate,
    [Required, StringLength(20)] string Direction, // morning, afternoon, both
    [StringLength(300)] string? Reason
);

public sealed class TransportService(SqlAccountStore accounts)
{
    private static Guid School(AccountSession a, Guid? requested) => OperationalSchool(a, requested);
    private static async Task<List<Dictionary<string, object?>>> QueryRows(
        SqlConnection c,
        SqlTransaction? t,
        string sql,
        CancellationToken ct,
        params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        var list = new List<Dictionary<string, object?>>();
        while (await rd.ReadAsync(ct))
        {
            var row = Row(rd);
            foreach (var k in row.Keys.ToArray())
            {
                if (row[k] is DateTime d)
                {
                    row[k] = DateTime.SpecifyKind(d, DateTimeKind.Utc);
                }
            }
            list.Add(row);
        }
        return list;
    }

    private static async Task<int> ExecCommand(
        SqlConnection c,
        SqlTransaction? t,
        string sql,
        CancellationToken ct,
        params (string, SqlDbType, object?)[] ps)
    {
        await using var cmd = Command(c, t, sql, ps);
        return await cmd.ExecuteNonQueryAsync(ct);
    }

    // =========================================================================
    // 0. Options / Lookups
    // =========================================================================

    // Default-deny: administrators and principals read the whole service, guardians only their own children
    // (each query filters them). No other role has a screen or a reason to read children's pickup points.
    private static Task<(Guid Org, DateOnly Today)> ReadScope(SqlConnection c, AccountSession a, Guid school, CancellationToken ct)
    {
        if (a.Role is not ("admin" or "principal" or "parent"))
            throw new OperationProblem(403, "بيانات النقل متاحة لإدارة المدرسة ولولي الأمر عن أبنائه فقط.");
        return Scope(c, null, a, school, "transport.read", ct);
    }

    private const string ParentRouteEligibilitySql =
        "EXISTS (" +
        "SELECT 1 FROM transport.TransportEnrollment te " +
        "JOIN people.StudentEnrollment se ON se.SchoolId = te.SchoolId AND se.EnrollmentId = te.StudentEnrollmentId " +
        "JOIN people.StudentGuardian sg ON sg.SchoolId = se.SchoolId AND sg.StudentId = se.StudentId " +
        "JOIN people.GuardianProfile gp ON gp.GuardianId = sg.GuardianId " +
        "JOIN security.UserAccount u ON u.PersonId = gp.PersonId " +
        "WHERE te.SchoolId = r.SchoolId AND te.RouteId = r.RouteId AND u.UserId = @u " +
        "AND te.Status = 'active' AND te.ValidFrom <= @today AND (te.ValidTo IS NULL OR te.ValidTo >= @today) " +
        "AND sg.Status = 'active' AND sg.ValidFrom <= @today AND (sg.ValidTo IS NULL OR sg.ValidTo >= @today)" +
        ")";

    public async Task<object> GetOptions(AccountSession a, Guid school, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await ReadScope(c, a, schoolId, ct);
        var today = scope.Today.ToDateTime(TimeOnly.MinValue);

        if (a.Role == "parent")
        {
            var parentRoutes = await QueryRows(
                c, null,
                "SELECT r.RouteId AS id, r.Code AS code, r.Name AS name " +
                "FROM transport.Route r WHERE r.SchoolId = @s AND r.Status = 'active' AND " + ParentRouteEligibilitySql + " ORDER BY r.Code;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@u", SqlDbType.UniqueIdentifier, a.Id),
                ("@today", SqlDbType.Date, today));

            return new
            {
                vehicles = Array.Empty<object>(),
                routes = parentRoutes,
                drivers = Array.Empty<object>(),
                studentEnrollments = Array.Empty<object>(),
                stops = Array.Empty<object>()
            };
        }

        var vehicles = await QueryRows(
            c, null,
            "SELECT VehicleId AS id, RegistrationNo AS registrationNo, Capacity AS capacity " +
            "FROM transport.Vehicle WHERE SchoolId = @s AND Status = 'active' ORDER BY RegistrationNo;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        var routes = await QueryRows(
            c, null,
            "SELECT RouteId AS id, Code AS code, Name AS name " +
            "FROM transport.Route WHERE SchoolId = @s AND Status = 'active' ORDER BY Code;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        var drivers = await QueryRows(
            c, null,
            "SELECT emp.EmployeeId AS id, CONCAT(p.GivenName, N' ', p.FamilyName) AS name, emp.EmployeeNumber AS code " +
            "FROM people.EmployeeProfile emp " +
            "JOIN people.Person p ON p.PersonId = emp.PersonId " +
            "WHERE emp.SchoolId = @s AND emp.EmploymentStatus = 'active' " +
            "ORDER BY p.FamilyName, p.GivenName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        var studentEnrollments = await QueryRows(
            c, null,
            "SELECT TOP 100 se.EnrollmentId AS id, sp.StudentId AS studentId, sp.StudentNumber AS studentNumber, " +
            "CONCAT(p.GivenName, N' ', p.FamilyName) AS studentName, cs.Name AS className " +
            "FROM people.StudentEnrollment se " +
            "JOIN people.StudentProfile sp ON sp.SchoolId = se.SchoolId AND sp.StudentId = se.StudentId " +
            "JOIN people.Person p ON p.PersonId = sp.PersonId " +
            "LEFT JOIN academic.ClassSection cs ON cs.SchoolId = se.SchoolId AND cs.ClassSectionId = se.ClassSectionId " +
            "WHERE se.SchoolId = @s AND se.Status = 'active' AND sp.Status = 'active' " +
            "AND se.StartDate <= @today AND (se.EndDate IS NULL OR se.EndDate >= @today) " +
            "ORDER BY p.FamilyName, p.GivenName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@today", SqlDbType.Date, today));

        var stops = await QueryRows(
            c, null,
            "SELECT RouteStopId AS id, RouteId AS routeId, Name AS name, SequenceNo AS sequenceNo " +
            "FROM transport.RouteStop WHERE SchoolId = @s ORDER BY RouteId, SequenceNo;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId));

        return new
        {
            vehicles,
            routes,
            drivers,
            studentEnrollments,
            stops
        };
    }

    // =========================================================================
    // 1. Vehicles (أسطول وحافلات النقل المدرسي)
    // =========================================================================

    public async Task<object> GetVehicles(
        AccountSession a,
        Guid school,
        string? status,
        int offset = 0,
        int limit = 50,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await ReadScope(c, a, schoolId, ct);
        if (a.Role == "parent")
            return new { records = Array.Empty<object>(), total = 0, offset, limit };

        var where = "WHERE v.SchoolId = @s ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@lim", SqlDbType.Int, Math.Clamp(limit, 1, 100)),
            ("@off", SqlDbType.Int, Math.Max(0, offset))
        };

        if (!string.IsNullOrWhiteSpace(status))
        {
            where += "AND v.Status = @st ";
            ps.Add(("@st", SqlDbType.VarChar, status));
        }

        var sql =
            "SELECT v.VehicleId AS id, v.RegistrationNo AS registrationNo, " +
            "v.Capacity AS capacity, v.Status AS status, CONVERT(varbinary(8), HASHBYTES('SHA2_256', CONCAT(v.RegistrationNo, N'|', v.Capacity, N'|', v.Status))) AS revision " +
            "FROM transport.Vehicle v " +
            where +
            "ORDER BY v.RegistrationNo " +
            "OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY; " +
            "SELECT COUNT(*) AS total FROM transport.Vehicle v " + where + ";";

        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (n, t, v) in ps)
            cmd.Parameters.Add(new SqlParameter(n, t) { Value = v });

        await using var r = await cmd.ExecuteReaderAsync(ct);
        var records = new List<Dictionary<string, object?>>();
        while (await r.ReadAsync(ct))
        {
            records.Add(new Dictionary<string, object?>
            {
                ["id"] = r.GetGuid(0),
                ["registrationNo"] = r.GetString(1),
                ["capacity"] = r.GetInt16(2),
                ["status"] = r.GetString(3),
                ["revision"] = Convert.ToBase64String((byte[])r.GetValue(4))
            });
        }

        var total = 0;
        if (await r.NextResultAsync(ct) && await r.ReadAsync(ct))
            total = r.GetInt32(0);

        return new { records, total, offset, limit };
    }

    public async Task<object> SaveVehicle(AccountSession a, Guid school, VehicleInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.RegistrationNo, 50, "رقم تسجيل المركبة / اللوحة");

        if (x.Status is not ("active" or "maintenance" or "inactive" or "retired"))
            throw new OperationProblem(400, "حالة المركبة غير صالحة.");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "transport.manage", ct);

        Guid vehicleId;
        if (x.Id.HasValue)
        {
            vehicleId = x.Id.Value;
            var existingRows = await QueryRows(
                c, t,
                "SELECT CONVERT(varbinary(8), HASHBYTES('SHA2_256', CONCAT(RegistrationNo, N'|', Capacity, N'|', Status))) AS revision FROM transport.Vehicle WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND VehicleId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, vehicleId));

            if (existingRows.Count == 0)
                throw new OperationProblem(404, "المركبة غير موجودة.");

            Revision((string?)existingRows[0]["revision"], x.Revision);

            var rows = await ExecCommand(
                c, t,
                "UPDATE transport.Vehicle SET " +
                "RegistrationNo = @reg, Capacity = @cap, Status = @st " +
                "WHERE SchoolId = @s AND VehicleId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, vehicleId),
                ("@reg", SqlDbType.NVarChar, x.RegistrationNo.Trim()),
                ("@cap", SqlDbType.SmallInt, x.Capacity),
                ("@st", SqlDbType.VarChar, x.Status));

            await Audit(c, t, a, schoolId, scope.Org, "transport.vehicle.updated", "transport.Vehicle", vehicleId, new { x.RegistrationNo, x.Status }, ct);
        }
        else
        {
            vehicleId = Guid.NewGuid();
            await ExecCommand(
                c, t,
                "INSERT transport.Vehicle (VehicleId, SchoolId, RegistrationNo, Capacity, Status) " +
                "VALUES (@id, @s, @reg, @cap, @st);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, vehicleId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@reg", SqlDbType.NVarChar, x.RegistrationNo.Trim()),
                ("@cap", SqlDbType.SmallInt, x.Capacity),
                ("@st", SqlDbType.VarChar, x.Status));

            await Audit(c, t, a, schoolId, scope.Org, "transport.vehicle.created", "transport.Vehicle", vehicleId, new { x.RegistrationNo, x.Status }, ct);
        }

        var savedVehicle = await QueryRows(
            c, t,
            "SELECT CONVERT(varbinary(8), HASHBYTES('SHA2_256', CONCAT(RegistrationNo, N'|', Capacity, N'|', Status))) AS revision FROM transport.Vehicle WHERE SchoolId = @s AND VehicleId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, vehicleId));

        await t.CommitAsync(ct);
        return new { id = vehicleId, registrationNo = x.RegistrationNo, revision = savedVehicle.Count > 0 ? savedVehicle[0]["revision"] : null };
    }

    // =========================================================================
    // 2. Routes & Stops (المسارات والمحطات المدرسية)
    // =========================================================================

    public async Task<object> GetRoutes(AccountSession a, Guid school, string? status, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await ReadScope(c, a, schoolId, ct);
        var today = scope.Today.ToDateTime(TimeOnly.MinValue);

        var where = "WHERE r.SchoolId = @s ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@today", SqlDbType.Date, today)
        };

        if (a.Role == "parent")
            where += "AND " + ParentRouteEligibilitySql + " ";

        if (!string.IsNullOrWhiteSpace(status))
        {
            where += "AND r.Status = @st ";
            ps.Add(("@st", SqlDbType.VarChar, status));
        }

        var countExpr = a.Role == "parent"
            ? "(SELECT COUNT(*) FROM transport.TransportEnrollment te JOIN people.StudentEnrollment se ON se.SchoolId = te.SchoolId AND se.EnrollmentId = te.StudentEnrollmentId JOIN people.StudentGuardian sg ON sg.SchoolId = se.SchoolId AND sg.StudentId = se.StudentId JOIN people.GuardianProfile gp ON gp.GuardianId = sg.GuardianId JOIN security.UserAccount u ON u.PersonId = gp.PersonId WHERE te.SchoolId = r.SchoolId AND te.RouteId = r.RouteId AND u.UserId = @u AND te.Status = 'active' AND te.ValidFrom <= @today AND (te.ValidTo IS NULL OR te.ValidTo >= @today) AND sg.Status = 'active' AND sg.ValidFrom <= @today AND (sg.ValidTo IS NULL OR sg.ValidTo >= @today)) AS activeStudentsCount "
            : "(SELECT COUNT(*) FROM transport.TransportEnrollment te WHERE te.SchoolId = r.SchoolId AND te.RouteId = r.RouteId AND te.Status = 'active') AS activeStudentsCount ";

        var sql =
            "SELECT r.RouteId AS id, r.Code AS code, r.Name AS name, r.Status AS status, CONVERT(varbinary(8), HASHBYTES('SHA2_256', CONCAT(r.Code, N'|', r.Name, N'|', r.Status))) AS revision, " +
            "(SELECT COUNT(*) FROM transport.RouteStop rs WHERE rs.SchoolId = r.SchoolId AND rs.RouteId = r.RouteId) AS stopsCount, " +
            countExpr +
            "FROM transport.Route r " +
            where +
            "ORDER BY r.Code;";

        var rows = await QueryRows(c, null, sql, ct, ps.ToArray());
        return new { records = rows };
    }

    public async Task<object> GetRoute(AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await ReadScope(c, a, schoolId, ct);
        var today = scope.Today.ToDateTime(TimeOnly.MinValue);

        var routeRows = await QueryRows(
            c, null,
            "SELECT r.RouteId AS id, r.Code AS code, r.Name AS name, r.Status AS status, CONVERT(varbinary(8), HASHBYTES('SHA2_256', CONCAT(r.Code, N'|', r.Name, N'|', r.Status))) AS revision " +
            "FROM transport.Route r " +
            "WHERE r.SchoolId = @s AND r.RouteId = @id" + (a.Role == "parent" ? " AND " + ParentRouteEligibilitySql : "") + ";",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, id),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@today", SqlDbType.Date, today));

        if (routeRows.Count == 0)
            throw new OperationProblem(404, "المسار غير موجود.");

        var stops = await QueryRows(
            c, null,
            "SELECT rs.RouteStopId AS id, rs.Name AS name, rs.SequenceNo AS sequenceNo, " +
            "rs.PlannedArrival AS plannedArrival, rs.Latitude AS latitude, rs.Longitude AS longitude " +
            "FROM transport.RouteStop rs " +
            "WHERE rs.SchoolId = @s AND rs.RouteId = @id " +
            "ORDER BY rs.SequenceNo;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, id));

        return new
        {
            route = routeRows[0],
            stops
        };
    }

    public async Task<object> SaveRoute(AccountSession a, Guid school, RouteInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        Text(x.Code, 50, "رمز المسار");
        Text(x.Name, 150, "اسم المسار");

        if (x.Status is not ("active" or "inactive" or "archived"))
            throw new OperationProblem(400, "حالة المسار غير صالحة.");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "transport.manage", ct);

        Guid routeId;
        if (x.Id.HasValue)
        {
            routeId = x.Id.Value;
            var existingRows = await QueryRows(
                c, t,
                "SELECT CONVERT(varbinary(8), HASHBYTES('SHA2_256', CONCAT(Code, N'|', Name, N'|', Status))) AS revision FROM transport.Route WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND RouteId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, routeId));

            if (existingRows.Count == 0)
                throw new OperationProblem(404, "المسار غير موجود.");

            Revision((string?)existingRows[0]["revision"], x.Revision);

            var rows = await ExecCommand(
                c, t,
                "UPDATE transport.Route SET " +
                "Code = @code, Name = @name, Status = @st " +
                "WHERE SchoolId = @s AND RouteId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, routeId),
                ("@code", SqlDbType.NVarChar, x.Code.Trim()),
                ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                ("@st", SqlDbType.VarChar, x.Status));

            await Audit(c, t, a, schoolId, scope.Org, "transport.route.updated", "transport.Route", routeId, new { x.Code, x.Name }, ct);
        }
        else
        {
            routeId = Guid.NewGuid();
            await ExecCommand(
                c, t,
                "INSERT transport.Route (RouteId, SchoolId, Code, Name, Status) " +
                "VALUES (@id, @s, @code, @name, @st);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, routeId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@code", SqlDbType.NVarChar, x.Code.Trim()),
                ("@name", SqlDbType.NVarChar, x.Name.Trim()),
                ("@st", SqlDbType.VarChar, x.Status));

            await Audit(c, t, a, schoolId, scope.Org, "transport.route.created", "transport.Route", routeId, new { x.Code, x.Name }, ct);
        }

        var savedRoute = await QueryRows(
            c, t,
            "SELECT CONVERT(varbinary(8), HASHBYTES('SHA2_256', CONCAT(Code, N'|', Name, N'|', Status))) AS revision FROM transport.Route WHERE SchoolId = @s AND RouteId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, routeId));

        await t.CommitAsync(ct);
        return new { id = routeId, code = x.Code, revision = savedRoute.Count > 0 ? savedRoute[0]["revision"] : null };
    }

    public async Task<object> SaveRouteStops(AccountSession a, Guid school, Guid routeId, List<RouteStopInput> stops, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "transport.manage", ct);

        // Verify route exists
        var rExists = await QueryRows(
            c, t,
            "SELECT 1 FROM transport.Route WHERE SchoolId = @s AND RouteId = @r;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@r", SqlDbType.UniqueIdentifier, routeId));

        if (rExists.Count == 0)
            throw new OperationProblem(404, "المسار غير موجود.");

        // Clear existing stops and re-insert
        await ExecCommand(
            c, t,
            "DELETE FROM transport.RouteStop WHERE SchoolId = @s AND RouteId = @r;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@r", SqlDbType.UniqueIdentifier, routeId));

        foreach (var s in stops)
        {
            Text(s.Name, 150, "اسم المحطة");
            var stopId = s.Id ?? Guid.NewGuid();

            await ExecCommand(
                c, t,
                "INSERT transport.RouteStop (RouteStopId, SchoolId, RouteId, SequenceNo, Name, Latitude, Longitude, PlannedArrival) " +
                "VALUES (@id, @s, @r, @seq, @name, @lat, @lng, @arr);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, stopId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@r", SqlDbType.UniqueIdentifier, routeId),
                ("@seq", SqlDbType.SmallInt, s.SequenceNo),
                ("@name", SqlDbType.NVarChar, s.Name.Trim()),
                ("@lat", SqlDbType.Decimal, (object?)s.Latitude ?? DBNull.Value),
                ("@lng", SqlDbType.Decimal, (object?)s.Longitude ?? DBNull.Value),
                ("@arr", SqlDbType.Time, s.PlannedArrival.HasValue ? s.PlannedArrival.Value.ToTimeSpan() : DBNull.Value));
        }

        await Audit(c, t, a, schoolId, scope.Org, "transport.stops.updated", "transport.RouteStop", routeId, new { count = stops.Count }, ct);
        await t.CommitAsync(ct);

        return new { routeId, stopsCount = stops.Count };
    }

    // =========================================================================
    // 3. Route Runs & Tracking (رحلات المسار اليومية وحالة الرحلة)
    // =========================================================================

    public async Task<object> GetRuns(
        AccountSession a,
        Guid school,
        DateOnly? date,
        Guid? routeId,
        string? direction,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await ReadScope(c, a, schoolId, ct);
        var today = scope.Today.ToDateTime(TimeOnly.MinValue);

        var where = "WHERE rr.SchoolId = @s ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId)
        };

        var studentCountSql =
            "(SELECT COUNT(*) FROM transport.StudentRide sr WHERE sr.SchoolId = rr.SchoolId AND sr.RouteRunId = rr.RouteRunId) AS studentCount ";

        if (a.Role == "parent")
        {
            where +=
                "AND EXISTS (" +
                "SELECT 1 FROM transport.StudentRide sr " +
                "JOIN transport.TransportEnrollment te ON te.SchoolId = sr.SchoolId AND te.TransportEnrollmentId = sr.TransportEnrollmentId " +
                "JOIN people.StudentEnrollment se ON se.SchoolId = te.SchoolId AND se.EnrollmentId = te.StudentEnrollmentId " +
                "JOIN people.StudentGuardian sg ON sg.SchoolId = se.SchoolId AND sg.StudentId = se.StudentId " +
                "JOIN people.GuardianProfile gp ON gp.GuardianId = sg.GuardianId " +
                "JOIN security.UserAccount u ON u.PersonId = gp.PersonId " +
                "WHERE sr.SchoolId = rr.SchoolId AND sr.RouteRunId = rr.RouteRunId AND u.UserId = @u " +
                "AND sg.Status = 'active' AND sg.ValidFrom <= @today AND (sg.ValidTo IS NULL OR sg.ValidTo >= @today)" +
                ") ";
            studentCountSql =
                "(SELECT COUNT(*) FROM transport.StudentRide sr " +
                "JOIN transport.TransportEnrollment te ON te.SchoolId = sr.SchoolId AND te.TransportEnrollmentId = sr.TransportEnrollmentId " +
                "JOIN people.StudentEnrollment se ON se.SchoolId = te.SchoolId AND se.EnrollmentId = te.StudentEnrollmentId " +
                "JOIN people.StudentGuardian sg ON sg.SchoolId = se.SchoolId AND sg.StudentId = se.StudentId " +
                "JOIN people.GuardianProfile gp ON gp.GuardianId = sg.GuardianId " +
                "JOIN security.UserAccount u ON u.PersonId = gp.PersonId " +
                "WHERE sr.SchoolId = rr.SchoolId AND sr.RouteRunId = rr.RouteRunId AND u.UserId = @u " +
                "AND sg.Status = 'active' AND sg.ValidFrom <= @today AND (sg.ValidTo IS NULL OR sg.ValidTo >= @today)) AS studentCount ";
            ps.Add(("@u", SqlDbType.UniqueIdentifier, a.Id));
            ps.Add(("@today", SqlDbType.Date, today));
        }

        if (date.HasValue)
        {
            where += "AND rr.RunDate = @dt ";
            ps.Add(("@dt", SqlDbType.Date, date.Value.ToDateTime(TimeOnly.MinValue)));
        }

        if (routeId.HasValue)
        {
            where += "AND rr.RouteId = @r ";
            ps.Add(("@r", SqlDbType.UniqueIdentifier, routeId.Value));
        }

        if (!string.IsNullOrWhiteSpace(direction))
        {
            where += "AND rr.Direction = @dir ";
            ps.Add(("@dir", SqlDbType.VarChar, direction));
        }

        var sql =
            "SELECT rr.RouteRunId AS id, rr.RouteId AS routeId, r.Code AS routeCode, r.Name AS routeName, " +
            "rr.RunDate AS runDate, rr.Direction AS direction, rr.Status AS status, " +
            "rr.VehicleId AS vehicleId, v.RegistrationNo AS vehiclePlate, " +
            "rr.DriverEmployeeId AS driverEmployeeId, CONCAT(p.GivenName, N' ', p.FamilyName) AS driverName, " +
            "rr.StartedAtUtc AS startedAt, rr.CompletedAtUtc AS completedAt, " +
            studentCountSql +
            "FROM transport.RouteRun rr " +
            "JOIN transport.Route r ON r.SchoolId = rr.SchoolId AND r.RouteId = rr.RouteId " +
            "LEFT JOIN transport.Vehicle v ON v.SchoolId = rr.SchoolId AND v.VehicleId = rr.VehicleId " +
            "LEFT JOIN people.EmployeeProfile emp ON emp.SchoolId = rr.SchoolId AND emp.EmployeeId = rr.DriverEmployeeId " +
            "LEFT JOIN people.Person p ON p.PersonId = emp.PersonId " +
            where +
            "ORDER BY rr.RunDate DESC, rr.Direction;";

        var rows = await QueryRows(c, null, sql, ct, ps.ToArray());
        return new { records = rows };
    }

    public async Task<object> CreateRun(AccountSession a, Guid school, CreateRunInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        if (x.Direction is not ("morning" or "afternoon"))
            throw new OperationProblem(400, "اتجاه الرحلة يجب أن يكون morning أو afternoon.");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "transport.manage", ct);

        var rExists = await QueryRows(
            c, t,
            "SELECT 1 FROM transport.Route WHERE SchoolId = @s AND RouteId = @r;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@r", SqlDbType.UniqueIdentifier, x.RouteId));

        if (rExists.Count == 0)
            throw new OperationProblem(404, "المسار غير موجود.");

        var runId = Guid.NewGuid();
        await ExecCommand(
            c, t,
            "INSERT transport.RouteRun (RouteRunId, SchoolId, RouteId, RunDate, Direction, VehicleId, DriverEmployeeId, Status) " +
            "VALUES (@id, @s, @r, @dt, @dir, @v, @drv, 'scheduled');",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, runId),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@r", SqlDbType.UniqueIdentifier, x.RouteId),
            ("@dt", SqlDbType.Date, x.RunDate.ToDateTime(TimeOnly.MinValue)),
            ("@dir", SqlDbType.VarChar, x.Direction),
            ("@v", SqlDbType.UniqueIdentifier, x.VehicleId),
            ("@drv", SqlDbType.UniqueIdentifier, x.DriverEmployeeId));

        // Automatically populate StudentRide for all active enrollments on this route
        var enrollments = await QueryRows(
            c, t,
            "SELECT TransportEnrollmentId FROM transport.TransportEnrollment " +
            "WHERE SchoolId = @s AND RouteId = @r AND Status = 'active' " +
            "AND ValidFrom <= @dt AND (ValidTo IS NULL OR ValidTo >= @dt);",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@r", SqlDbType.UniqueIdentifier, x.RouteId),
            ("@dt", SqlDbType.Date, x.RunDate.ToDateTime(TimeOnly.MinValue)));

        foreach (var en in enrollments)
        {
            var enId = (Guid)en["TransportEnrollmentId"]!;
            var rideId = Guid.NewGuid();
            await ExecCommand(
                c, t,
                "INSERT transport.StudentRide (StudentRideId, SchoolId, RouteRunId, TransportEnrollmentId, RecordedByUserId) " +
                "VALUES (@id, @s, @run, @en, @u);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, rideId),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@run", SqlDbType.UniqueIdentifier, runId),
                ("@en", SqlDbType.UniqueIdentifier, enId),
                ("@u", SqlDbType.UniqueIdentifier, a.Id));
        }

        await Audit(c, t, a, schoolId, scope.Org, "transport.run.created", "transport.RouteRun", runId, new { x.RouteId, x.RunDate, x.Direction, studentsCount = enrollments.Count }, ct);
        await t.CommitAsync(ct);

        return new { id = runId, status = "scheduled", studentsCount = enrollments.Count };
    }

    public async Task<object> UpdateRunStatus(AccountSession a, Guid school, Guid runId, UpdateRunStatusInput x, CancellationToken ct)
    {
        var schoolId = School(a, school);
        if (x.Status is not ("in_progress" or "completed" or "cancelled"))
            throw new OperationProblem(400, "حالة الرحلة غير صالحة (in_progress / completed / cancelled).");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "transport.manage", ct);

        var runRows = await QueryRows(
            c, t,
            "SELECT RouteRunId, Status, StartedAtUtc FROM transport.RouteRun WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND RouteRunId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, runId));

        if (runRows.Count == 0)
            throw new OperationProblem(404, "الرحلة غير موجودة.");

        if (x.Status == "in_progress")
        {
            await ExecCommand(
                c, t,
                "UPDATE transport.RouteRun SET Status = 'in_progress', StartedAtUtc = COALESCE(StartedAtUtc, SYSUTCDATETIME()) WHERE SchoolId = @s AND RouteRunId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, runId));
        }
        else if (x.Status == "completed")
        {
            await ExecCommand(
                c, t,
                "UPDATE transport.RouteRun SET Status = 'completed', StartedAtUtc = COALESCE(StartedAtUtc, SYSUTCDATETIME()), CompletedAtUtc = SYSUTCDATETIME() WHERE SchoolId = @s AND RouteRunId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, runId));
        }
        else if (x.Status == "cancelled")
        {
            await ExecCommand(
                c, t,
                "UPDATE transport.RouteRun SET Status = 'cancelled' WHERE SchoolId = @s AND RouteRunId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, runId));
        }

        await Audit(c, t, a, schoolId, scope.Org, "transport.run.status", "transport.RouteRun", runId, new { status = x.Status }, ct);
        await t.CommitAsync(ct);

        return new { id = runId, status = x.Status };
    }

    // =========================================================================
    // 4. Student Rides (سجل صعود ونزول الطلاب في الحافلة)
    // =========================================================================

    public async Task<object> GetRunRides(AccountSession a, Guid school, Guid runId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await ReadScope(c, a, schoolId, ct);
        var today = scope.Today.ToDateTime(TimeOnly.MinValue);

        var where = "WHERE sr.SchoolId = @s AND sr.RouteRunId = @run ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@run", SqlDbType.UniqueIdentifier, runId)
        };

        if (a.Role == "parent")
        {
            where +=
                "AND EXISTS (" +
                "SELECT 1 FROM people.StudentGuardian sg " +
                "JOIN people.GuardianProfile gp ON gp.GuardianId = sg.GuardianId " +
                "JOIN security.UserAccount u ON u.PersonId = gp.PersonId " +
                "WHERE sg.SchoolId = se.SchoolId AND sg.StudentId = se.StudentId AND u.UserId = @u " +
                "AND sg.Status = 'active' AND sg.ValidFrom <= @today AND (sg.ValidTo IS NULL OR sg.ValidTo >= @today)" +
                ") ";
            ps.Add(("@u", SqlDbType.UniqueIdentifier, a.Id));
            ps.Add(("@today", SqlDbType.Date, today));
        }

        var sql =
            "SELECT sr.StudentRideId AS id, sr.TransportEnrollmentId AS transportEnrollmentId, " +
            "se.StudentId AS studentId, sp.StudentNumber AS studentNumber, " +
            "CONCAT(p.GivenName, N' ', p.FamilyName) AS studentName, " +
            "stopPick.Name AS pickupStop, stopDrop.Name AS dropoffStop, " +
            "sr.BoardedAtUtc AS boardedAt, sr.AlightedAtUtc AS alightedAt, " +
            "notice.Direction AS rideNotice, notice.Reason AS rideNoticeReason " +
            "FROM transport.StudentRide sr " +
            "JOIN transport.RouteRun rr ON rr.SchoolId = sr.SchoolId AND rr.RouteRunId = sr.RouteRunId " +
            "OUTER APPLY (SELECT TOP(1) n.Direction, n.Reason FROM transport.RideNotice n WHERE n.SchoolId = sr.SchoolId " +
            "AND n.TransportEnrollmentId = sr.TransportEnrollmentId AND n.NoticeDate = rr.RunDate AND n.Status = 'active' " +
            "AND n.Direction IN ('both', rr.Direction)) notice " +
            "JOIN transport.TransportEnrollment te ON te.SchoolId = sr.SchoolId AND te.TransportEnrollmentId = sr.TransportEnrollmentId " +
            "JOIN people.StudentEnrollment se ON se.SchoolId = te.SchoolId AND se.EnrollmentId = te.StudentEnrollmentId " +
            "JOIN people.StudentProfile sp ON sp.SchoolId = se.SchoolId AND sp.StudentId = se.StudentId " +
            "JOIN people.Person p ON p.PersonId = sp.PersonId " +
            "LEFT JOIN transport.RouteStop stopPick ON stopPick.SchoolId = te.SchoolId AND stopPick.RouteStopId = te.PickupRouteStopId " +
            "LEFT JOIN transport.RouteStop stopDrop ON stopDrop.SchoolId = te.SchoolId AND stopDrop.RouteStopId = te.DropoffRouteStopId " +
            where +
            "ORDER BY p.FamilyName, p.GivenName;";

        var rows = await QueryRows(c, null, sql, ct, ps.ToArray());
        if (!await RunsServicesAsync(c, a, ct))
            foreach (var row in rows)
            {
                row["rideNotice"] = null;
                row["rideNoticeReason"] = null;
            }

        return new { records = rows };
    }

    public async Task<object> RecordStudentBoarding(AccountSession a, Guid school, Guid runId, Guid transportEnrollmentId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "transport.manage", ct);

        var boardedAt = DateTime.UtcNow;

        // H4: a seat is taken from boarding until alighting. The run row is locked so two boardings cannot
        // both take the last seat; a student already on board may be recorded again.
        var load = await QueryRows(
            c, t,
            "SELECT v.Capacity AS capacity, " +
            "(SELECT COUNT(*) FROM transport.StudentRide sr WITH (UPDLOCK, HOLDLOCK) WHERE sr.SchoolId = rr.SchoolId AND sr.RouteRunId = rr.RouteRunId " +
            "AND sr.BoardedAtUtc IS NOT NULL AND sr.AlightedAtUtc IS NULL AND sr.TransportEnrollmentId <> @en) AS onBoard " +
            "FROM transport.RouteRun rr WITH (UPDLOCK, HOLDLOCK) " +
            "LEFT JOIN transport.Vehicle v ON v.SchoolId = rr.SchoolId AND v.VehicleId = rr.VehicleId " +
            "WHERE rr.SchoolId = @s AND rr.RouteRunId = @run;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@run", SqlDbType.UniqueIdentifier, runId),
            ("@en", SqlDbType.UniqueIdentifier, transportEnrollmentId));
        if (load.Count == 0)
            throw new OperationProblem(404, "الرحلة غير موجودة.");
        if (load[0]["capacity"] is short capacity && Convert.ToInt32(load[0]["onBoard"]) >= capacity)
            throw new OperationProblem(409, $"الحافلة ممتلئة: {capacity} مقعداً مشغولاً. سجّل نزول طالب أو اختر حافلة أكبر.");

        var rows = await ExecCommand(
            c, t,
            "UPDATE transport.StudentRide SET BoardedAtUtc = @dt, RecordedByUserId = @u " +
            "WHERE SchoolId = @s AND RouteRunId = @run AND TransportEnrollmentId = @en;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@run", SqlDbType.UniqueIdentifier, runId),
            ("@en", SqlDbType.UniqueIdentifier, transportEnrollmentId),
            ("@dt", SqlDbType.DateTime2, boardedAt),
            ("@u", SqlDbType.UniqueIdentifier, a.Id));

        if (rows == 0)
            throw new OperationProblem(404, "سجل ركوب الطالب غير موجود في هذه الرحلة.");

        await Audit(c, t, a, schoolId, scope.Org, "transport.ride.boarded", "transport.StudentRide", transportEnrollmentId, new { runId, boardedAt }, ct);
        await t.CommitAsync(ct);

        return new { transportEnrollmentId, boardedAt };
    }

    public async Task<object> RecordStudentAlighting(AccountSession a, Guid school, Guid runId, Guid transportEnrollmentId, CancellationToken ct)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "transport.manage", ct);

        var alightedAt = DateTime.UtcNow;

        var rows = await ExecCommand(
            c, t,
            "UPDATE transport.StudentRide SET AlightedAtUtc = @dt, RecordedByUserId = @u " +
            "WHERE SchoolId = @s AND RouteRunId = @run AND TransportEnrollmentId = @en;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@run", SqlDbType.UniqueIdentifier, runId),
            ("@en", SqlDbType.UniqueIdentifier, transportEnrollmentId),
            ("@dt", SqlDbType.DateTime2, alightedAt),
            ("@u", SqlDbType.UniqueIdentifier, a.Id));

        if (rows == 0)
            throw new OperationProblem(404, "سجل ركوب الطالب غير موجود في هذه الرحلة.");

        await Audit(c, t, a, schoolId, scope.Org, "transport.ride.alighted", "transport.StudentRide", transportEnrollmentId, new { runId, alightedAt }, ct);
        await t.CommitAsync(ct);

        return new { transportEnrollmentId, alightedAt };
    }

    // =========================================================================
    // 5. Transport Enrollments (اشتراكات الطلاب في مسارات النقل المدرسي)
    // =========================================================================

    public async Task<object> GetEnrollments(
        AccountSession a,
        Guid school,
        Guid? routeId,
        string? status,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await ReadScope(c, a, schoolId, ct);
        var today = scope.Today.ToDateTime(TimeOnly.MinValue);

        var where = "WHERE te.SchoolId = @s ";
        var ps = new List<(string, SqlDbType, object?)>
        {
            ("@s", SqlDbType.UniqueIdentifier, schoolId)
        };

        if (a.Role == "parent")
        {
            where +=
                "AND EXISTS (" +
                "SELECT 1 FROM people.StudentGuardian sg " +
                "JOIN people.GuardianProfile gp ON gp.GuardianId = sg.GuardianId " +
                "JOIN security.UserAccount u ON u.PersonId = gp.PersonId " +
                "WHERE sg.SchoolId = se.SchoolId AND sg.StudentId = se.StudentId AND u.UserId = @u " +
                "AND sg.Status = 'active' AND sg.ValidFrom <= @today AND (sg.ValidTo IS NULL OR sg.ValidTo >= @today)" +
                ") ";
            ps.Add(("@u", SqlDbType.UniqueIdentifier, a.Id));
            ps.Add(("@today", SqlDbType.Date, today));
        }

        if (routeId.HasValue)
        {
            where += "AND te.RouteId = @r ";
            ps.Add(("@r", SqlDbType.UniqueIdentifier, routeId.Value));
        }

        if (!string.IsNullOrWhiteSpace(status))
        {
            where += "AND te.Status = @st ";
            ps.Add(("@st", SqlDbType.VarChar, status));
        }

        var sql =
            "SELECT te.TransportEnrollmentId AS id, te.StudentEnrollmentId AS studentEnrollmentId, " +
            "se.StudentId AS studentId, sp.StudentNumber AS studentNumber, " +
            "CONCAT(p.GivenName, N' ', p.FamilyName) AS studentName, " +
            "te.RouteId AS routeId, r.Code AS routeCode, r.Name AS routeName, " +
            "te.PickupRouteStopId AS pickupRouteStopId, stopPick.Name AS pickupStopName, " +
            "te.DropoffRouteStopId AS dropoffRouteStopId, stopDrop.Name AS dropoffStopName, " +
            "te.ValidFrom AS validFrom, te.ValidTo AS validTo, te.Status AS status, " +
            "CONVERT(varbinary(8), HASHBYTES('SHA2_256', CONCAT(te.StudentEnrollmentId, N'|', te.RouteId, N'|', te.PickupRouteStopId, N'|', te.DropoffRouteStopId, N'|', CONVERT(varchar(10), te.ValidFrom, 23), N'|', COALESCE(CONVERT(varchar(10), te.ValidTo, 23), N''), N'|', te.Status))) AS revision " +
            "FROM transport.TransportEnrollment te " +
            "JOIN people.StudentEnrollment se ON se.SchoolId = te.SchoolId AND se.EnrollmentId = te.StudentEnrollmentId " +
            "JOIN people.StudentProfile sp ON sp.SchoolId = se.SchoolId AND sp.StudentId = se.StudentId " +
            "JOIN people.Person p ON p.PersonId = sp.PersonId " +
            "JOIN transport.Route r ON r.SchoolId = te.SchoolId AND r.RouteId = te.RouteId " +
            "LEFT JOIN transport.RouteStop stopPick ON stopPick.SchoolId = te.SchoolId AND stopPick.RouteStopId = te.PickupRouteStopId " +
            "LEFT JOIN transport.RouteStop stopDrop ON stopDrop.SchoolId = te.SchoolId AND stopDrop.RouteStopId = te.DropoffRouteStopId " +
            where +
            "ORDER BY r.Code, p.FamilyName, p.GivenName;";

        var rows = await QueryRows(c, null, sql, ct, ps.ToArray());
        return new { records = rows };
    }

    public async Task<object> SaveEnrollment(
        AccountSession a,
        Guid school,
        TransportEnrollmentInput x,
        CancellationToken ct = default)
    {
        var schoolId = School(a, school);
        if (x.Status is not ("active" or "paused" or "ended"))
            throw new OperationProblem(400, "حالة اشتراك النقل غير صالحة (active / paused / ended).");

        if (x.ValidTo.HasValue && x.ValidTo.Value < x.ValidFrom)
            throw new OperationProblem(400, "تاريخ انتهاء اشتراك النقل لا يمكن أن يسبق تاريخ البداية.");

        if (x.PickupRouteStopId == Guid.Empty || x.DropoffRouteStopId == Guid.Empty)
            throw new OperationProblem(400, "نقطة الصعود ونقطة النزول مطلوبتان.");

        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "transport.manage", ct);

        var studentCheck = await QueryRows(
            c, t,
            "SELECT 1 FROM people.StudentEnrollment WHERE SchoolId = @s AND EnrollmentId = @se;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@se", SqlDbType.UniqueIdentifier, x.StudentEnrollmentId));
        if (studentCheck.Count == 0)
            throw new OperationProblem(404, "قيد الطالب غير موجود في هذه المدرسة.");

        var stopsCheck = await QueryRows(
            c, t,
            "SELECT RouteStopId FROM transport.RouteStop WHERE SchoolId = @s AND RouteId = @r AND RouteStopId IN (@p, @d);",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@r", SqlDbType.UniqueIdentifier, x.RouteId),
            ("@p", SqlDbType.UniqueIdentifier, x.PickupRouteStopId),
            ("@d", SqlDbType.UniqueIdentifier, x.DropoffRouteStopId));

        var expectedStopCount = x.PickupRouteStopId == x.DropoffRouteStopId ? 1 : 2;
        if (stopsCheck.Count < expectedStopCount)
            throw new OperationProblem(400, "نقطة الصعود أو النزول لا تتبع المسار المحدد.");

        // A student rides one route at a time: an active subscription may not overlap another active one.
        if (x.Status == "active")
        {
            var overlapping = await QueryRows(c, t,
                "SELECT TOP(1) TransportEnrollmentId FROM transport.TransportEnrollment WITH(UPDLOCK,HOLDLOCK) " +
                "WHERE SchoolId=@s AND StudentEnrollmentId=@se AND Status='active' AND (@id IS NULL OR TransportEnrollmentId<>@id) " +
                "AND ValidFrom<=COALESCE(@to,'99991231') AND COALESCE(ValidTo,'99991231')>=@from;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@se", SqlDbType.UniqueIdentifier, x.StudentEnrollmentId),
                ("@id", SqlDbType.UniqueIdentifier, x.Id.HasValue ? x.Id.Value : DBNull.Value),
                ("@from", SqlDbType.Date, x.ValidFrom.ToDateTime(TimeOnly.MinValue)),
                ("@to", SqlDbType.Date, x.ValidTo.HasValue ? x.ValidTo.Value.ToDateTime(TimeOnly.MinValue) : DBNull.Value));
            if (overlapping.Count > 0)
                throw new OperationProblem(409, "للطالب اشتراك نقل فعال في الفترة نفسها. أنهِ الاشتراك القائم أو عدّله بدل إضافة اشتراك ثانٍ.");
        }

        Guid id;
        if (x.Id.HasValue)
        {
            id = x.Id.Value;

            var existingRows = await QueryRows(
                c, t,
                "SELECT CONVERT(varbinary(8), HASHBYTES('SHA2_256', CONCAT(StudentEnrollmentId, N'|', RouteId, N'|', PickupRouteStopId, N'|', DropoffRouteStopId, N'|', CONVERT(varchar(10), ValidFrom, 23), N'|', COALESCE(CONVERT(varchar(10), ValidTo, 23), N''), N'|', Status))) AS revision " +
                "FROM transport.TransportEnrollment WITH (UPDLOCK, HOLDLOCK) WHERE SchoolId = @s AND TransportEnrollmentId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, id));

            if (existingRows.Count == 0)
                throw new OperationProblem(404, "اشتراك النقل غير موجود.");

            Revision((string?)existingRows[0]["revision"], x.Revision);

            await ExecCommand(
                c, t,
                "UPDATE transport.TransportEnrollment " +
                "SET StudentEnrollmentId = @se, RouteId = @r, PickupRouteStopId = @p, DropoffRouteStopId = @d, " +
                "ValidFrom = @vf, ValidTo = @vt, Status = @st " +
                "WHERE SchoolId = @s AND TransportEnrollmentId = @id;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@id", SqlDbType.UniqueIdentifier, id),
                ("@se", SqlDbType.UniqueIdentifier, x.StudentEnrollmentId),
                ("@r", SqlDbType.UniqueIdentifier, x.RouteId),
                ("@p", SqlDbType.UniqueIdentifier, x.PickupRouteStopId),
                ("@d", SqlDbType.UniqueIdentifier, x.DropoffRouteStopId),
                ("@vf", SqlDbType.Date, x.ValidFrom.ToDateTime(TimeOnly.MinValue)),
                ("@vt", SqlDbType.Date, x.ValidTo.HasValue ? x.ValidTo.Value.ToDateTime(TimeOnly.MinValue) : DBNull.Value),
                ("@st", SqlDbType.VarChar, x.Status));

            await Audit(c, t, a, schoolId, scope.Org, "transport.enrollment.updated", "transport.TransportEnrollment", id, x, ct);
        }
        else
        {
            id = Guid.NewGuid();
            await ExecCommand(
                c, t,
                "INSERT transport.TransportEnrollment (TransportEnrollmentId, SchoolId, StudentEnrollmentId, RouteId, PickupRouteStopId, DropoffRouteStopId, ValidFrom, ValidTo, Status) " +
                "VALUES (@id, @s, @se, @r, @p, @d, @vf, @vt, @st);",
                ct,
                ("@id", SqlDbType.UniqueIdentifier, id),
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@se", SqlDbType.UniqueIdentifier, x.StudentEnrollmentId),
                ("@r", SqlDbType.UniqueIdentifier, x.RouteId),
                ("@p", SqlDbType.UniqueIdentifier, x.PickupRouteStopId),
                ("@d", SqlDbType.UniqueIdentifier, x.DropoffRouteStopId),
                ("@vf", SqlDbType.Date, x.ValidFrom.ToDateTime(TimeOnly.MinValue)),
                ("@vt", SqlDbType.Date, x.ValidTo.HasValue ? x.ValidTo.Value.ToDateTime(TimeOnly.MinValue) : DBNull.Value),
                ("@st", SqlDbType.VarChar, x.Status));

            await Audit(c, t, a, schoolId, scope.Org, "transport.enrollment.created", "transport.TransportEnrollment", id, x, ct);
        }

        if (x.Status == "active")
        {
            await ExecCommand(
                c, t,
                "INSERT transport.StudentRide (StudentRideId, SchoolId, RouteRunId, TransportEnrollmentId, RecordedByUserId) " +
                "SELECT NEWID(), rr.SchoolId, rr.RouteRunId, @en, @u " +
                "FROM transport.RouteRun rr " +
                "WHERE rr.SchoolId = @s AND rr.RouteId = @r AND rr.Status IN ('scheduled', 'in_progress') " +
                "AND rr.RunDate >= @vf AND (@vt IS NULL OR rr.RunDate <= @vt) " +
                "AND NOT EXISTS (SELECT 1 FROM transport.StudentRide sr WHERE sr.SchoolId = rr.SchoolId AND sr.RouteRunId = rr.RouteRunId AND sr.TransportEnrollmentId = @en);",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@r", SqlDbType.UniqueIdentifier, x.RouteId),
                ("@en", SqlDbType.UniqueIdentifier, id),
                ("@u", SqlDbType.UniqueIdentifier, a.Id),
                ("@vf", SqlDbType.Date, x.ValidFrom.ToDateTime(TimeOnly.MinValue)),
                ("@vt", SqlDbType.Date, x.ValidTo.HasValue ? x.ValidTo.Value.ToDateTime(TimeOnly.MinValue) : DBNull.Value));
        }

        var revRows = await QueryRows(
            c, t,
            "SELECT CONVERT(varbinary(8), HASHBYTES('SHA2_256', CONCAT(StudentEnrollmentId, N'|', RouteId, N'|', PickupRouteStopId, N'|', DropoffRouteStopId, N'|', CONVERT(varchar(10), ValidFrom, 23), N'|', COALESCE(CONVERT(varchar(10), ValidTo, 23), N''), N'|', Status))) AS revision " +
            "FROM transport.TransportEnrollment WHERE SchoolId = @s AND TransportEnrollmentId = @id;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, id));

        await t.CommitAsync(ct);

        return new { id, revision = revRows.FirstOrDefault()?["revision"] };
    }
    // =========================================================================
    // 6. Ride notices ("won't ride today")
    // =========================================================================

    // Who will not ride (names and reasons) is for the services department that runs the buses, not for every
    // account that may read transport: an admin working in 'services' (or the unrestricted 'all').
    private static async Task<bool> RunsServicesAsync(SqlConnection c, AccountSession a, CancellationToken ct)
    {
        if (a.Role != "admin")
            return false;
        var departments = await SqlPermissionGate.DepartmentsAsync(c, null, a, ct);
        return departments.Contains("services") || departments.Contains("all");
    }

    // How far ahead a guardian may tell the school; a notice beyond that is a change of subscription.
    private const int RideNoticeDaysAhead = 14;

    // The signed-in guardian of the student on this enrollment (alias se), on the school's today.
    private const string GuardianOfEnrollmentSql =
        "EXISTS (SELECT 1 FROM people.StudentGuardian sg " +
        "JOIN people.GuardianProfile gp ON gp.GuardianId = sg.GuardianId " +
        "JOIN security.UserAccount u ON u.PersonId = gp.PersonId " +
        "WHERE sg.SchoolId = se.SchoolId AND sg.StudentId = se.StudentId AND u.UserId = @u " +
        "AND sg.Status = 'active' AND sg.ValidFrom <= @today AND (sg.ValidTo IS NULL OR sg.ValidTo >= @today))";

    private static readonly Dictionary<string, string> NoticeDirections = new()
    {
        ["morning"] = "رحلة الذهاب",
        ["afternoon"] = "رحلة العودة",
        ["both"] = "الذهاب والعودة"
    };

    // The guardian's transport page: each child's subscription, today's trips and the notices ahead.
    public async Task<object> GetFamilyTransport(AccountSession a, Guid school, CancellationToken ct)
    {
        if (a.Role != "parent")
            throw new OperationProblem(403, "هذه الصفحة لولي الأمر عن أبنائه.");
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await ReadScope(c, a, schoolId, ct);
        var today = scope.Today.ToDateTime(TimeOnly.MinValue);
        (string, SqlDbType, object?)[] ps =
        [
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@today", SqlDbType.Date, today),
            ("@until", SqlDbType.Date, today.AddDays(RideNoticeDaysAhead))
        ];
        const string mine =
            "FROM transport.TransportEnrollment te " +
            "JOIN people.StudentEnrollment se ON se.SchoolId = te.SchoolId AND se.EnrollmentId = te.StudentEnrollmentId ";
        const string current =
            "te.SchoolId = @s AND te.Status = 'active' AND te.ValidFrom <= @today AND (te.ValidTo IS NULL OR te.ValidTo >= @today) AND " + GuardianOfEnrollmentSql;

        var subscriptions = await QueryRows(c, null,
            "SELECT te.TransportEnrollmentId AS id, se.StudentId AS studentId, CONCAT(p.GivenName, N' ', p.FamilyName) AS studentName, " +
            "r.RouteId AS routeId, r.Code AS routeCode, r.Name AS routeName, " +
            "stopPick.Name AS pickupStop, CONVERT(varchar(5), stopPick.PlannedArrival, 108) AS pickupTime, " +
            "stopDrop.Name AS dropoffStop, CONVERT(varchar(5), stopDrop.PlannedArrival, 108) AS dropoffTime, " +
            "te.ValidFrom AS validFrom, te.ValidTo AS validTo " +
            mine +
            "JOIN people.StudentProfile sp ON sp.SchoolId = se.SchoolId AND sp.StudentId = se.StudentId " +
            "JOIN people.Person p ON p.PersonId = sp.PersonId " +
            "JOIN transport.Route r ON r.SchoolId = te.SchoolId AND r.RouteId = te.RouteId " +
            "LEFT JOIN transport.RouteStop stopPick ON stopPick.SchoolId = te.SchoolId AND stopPick.RouteStopId = te.PickupRouteStopId " +
            "LEFT JOIN transport.RouteStop stopDrop ON stopDrop.SchoolId = te.SchoolId AND stopDrop.RouteStopId = te.DropoffRouteStopId " +
            "WHERE te.SchoolId = @s AND te.Status = 'active' AND te.ValidFrom <= @until AND (te.ValidTo IS NULL OR te.ValidTo >= @today) AND " +
            GuardianOfEnrollmentSql + " ORDER BY p.GivenName, p.FamilyName;", ct, ps);

        var trips = await QueryRows(c, null,
            "SELECT sr.TransportEnrollmentId AS transportEnrollmentId, rr.RouteRunId AS runId, rr.Direction AS direction, rr.Status AS status, " +
            "rr.StartedAtUtc AS startedAt, rr.CompletedAtUtc AS completedAt, v.RegistrationNo AS vehicle, " +
            "CONCAT(dp.GivenName, N' ', dp.FamilyName) AS driver, sr.BoardedAtUtc AS boardedAt, sr.AlightedAtUtc AS alightedAt " +
            mine +
            "JOIN transport.StudentRide sr ON sr.SchoolId = te.SchoolId AND sr.TransportEnrollmentId = te.TransportEnrollmentId " +
            "JOIN transport.RouteRun rr ON rr.SchoolId = sr.SchoolId AND rr.RouteRunId = sr.RouteRunId AND rr.RunDate = @today " +
            "LEFT JOIN transport.Vehicle v ON v.SchoolId = rr.SchoolId AND v.VehicleId = rr.VehicleId " +
            "LEFT JOIN people.EmployeeProfile ep ON ep.SchoolId = rr.SchoolId AND ep.EmployeeId = rr.DriverEmployeeId " +
            "LEFT JOIN people.Person dp ON dp.PersonId = ep.PersonId " +
            "WHERE " + current + " ORDER BY CASE rr.Direction WHEN 'morning' THEN 0 ELSE 1 END;", ct, ps);

        var notices = await QueryRows(c, null,
            "SELECT n.RideNoticeId AS id, n.TransportEnrollmentId AS transportEnrollmentId, n.NoticeDate AS noticeDate, " +
            "n.Direction AS direction, n.Reason AS reason, n.CreatedAtUtc AS createdAt " +
            "FROM transport.RideNotice n " +
            "JOIN transport.TransportEnrollment te ON te.SchoolId = n.SchoolId AND te.TransportEnrollmentId = n.TransportEnrollmentId " +
            "JOIN people.StudentEnrollment se ON se.SchoolId = te.SchoolId AND se.EnrollmentId = te.StudentEnrollmentId " +
            "WHERE n.SchoolId = @s AND n.Status = 'active' AND n.NoticeDate BETWEEN @today AND @until AND " + GuardianOfEnrollmentSql + " " +
            "ORDER BY n.NoticeDate;", ct, ps);

        return new { today = scope.Today, daysAhead = RideNoticeDaysAhead, subscriptions, trips, notices };
    }

    public async Task<object> SaveRideNotice(AccountSession a, Guid school, RideNoticeInput x, CancellationToken ct)
    {
        if (a.Role != "parent")
            throw new OperationProblem(403, "يرسل ولي الأمر إشعار عدم الركوب عن أبنائه فقط.");
        if (!NoticeDirections.ContainsKey(x.Direction))
            throw new OperationProblem(400, "اختر رحلة الذهاب أو العودة أو كليهما.");
        var reason = string.IsNullOrWhiteSpace(x.Reason) ? null : x.Reason.Trim();
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "transport.ride_notice", ct);
        if (x.NoticeDate < scope.Today || x.NoticeDate > scope.Today.AddDays(RideNoticeDaysAhead))
            throw new OperationProblem(400, $"اختر اليوم أو يوماً خلال {RideNoticeDaysAhead} يوماً قادمة.");
        var day = x.NoticeDate.ToDateTime(TimeOnly.MinValue);
        var today = scope.Today.ToDateTime(TimeOnly.MinValue);

        var enrollment = await QueryRows(c, t,
            "SELECT te.RouteId AS routeId FROM transport.TransportEnrollment te WITH (UPDLOCK, HOLDLOCK) " +
            "JOIN people.StudentEnrollment se ON se.SchoolId = te.SchoolId AND se.EnrollmentId = te.StudentEnrollmentId " +
            "WHERE te.SchoolId = @s AND te.TransportEnrollmentId = @en AND te.Status = 'active' " +
            "AND te.ValidFrom <= @day AND (te.ValidTo IS NULL OR te.ValidTo >= @day) AND " + GuardianOfEnrollmentSql + ";",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@en", SqlDbType.UniqueIdentifier, x.TransportEnrollmentId),
            ("@day", SqlDbType.Date, day),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@today", SqlDbType.Date, today));
        if (enrollment.Count == 0)
            throw new OperationProblem(404, "لا يوجد اشتراك نقل فعال لهذا الابن في اليوم المختار.");

        // A trip that has already left cannot be told about it any more.
        if (x.NoticeDate == scope.Today)
        {
            var left = await QueryRows(c, t,
                "SELECT TOP(1) Direction AS direction FROM transport.RouteRun " +
                "WHERE SchoolId = @s AND RouteId = @r AND RunDate = @day AND Status IN ('in_progress', 'completed') " +
                "AND (@dir = 'both' OR Direction = @dir) ORDER BY CASE Direction WHEN 'morning' THEN 0 ELSE 1 END;",
                ct,
                ("@s", SqlDbType.UniqueIdentifier, schoolId),
                ("@r", SqlDbType.UniqueIdentifier, enrollment[0]["routeId"]),
                ("@day", SqlDbType.Date, day),
                ("@dir", SqlDbType.VarChar, x.Direction));
            if (left.Count > 0)
                throw new OperationProblem(409, Convert.ToString(left[0]["direction"]) == "morning"
                    ? "انطلقت رحلة الذهاب اليوم. يمكنك إرسال إشعار لرحلة العودة فقط."
                    : "انطلقت رحلة العودة اليوم، فلا يمكن إرسال إشعار عنها.");
        }

        var existing = await QueryRows(c, t,
            "SELECT TOP(1) RideNoticeId FROM transport.RideNotice WITH (UPDLOCK, HOLDLOCK) " +
            "WHERE SchoolId = @s AND TransportEnrollmentId = @en AND NoticeDate = @day AND Status = 'active';",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@en", SqlDbType.UniqueIdentifier, x.TransportEnrollmentId),
            ("@day", SqlDbType.Date, day));
        if (existing.Count > 0)
            throw new OperationProblem(409, "يوجد إشعار لهذا اليوم. ألغِه أولاً إن أردت تغييره.");

        var id = Guid.NewGuid();
        await ExecCommand(c, t,
            "INSERT transport.RideNotice (RideNoticeId, SchoolId, TransportEnrollmentId, NoticeDate, Direction, Reason, Status, CreatedByUserId) " +
            "VALUES (@id, @s, @en, @day, @dir, @reason, 'active', @u);",
            ct,
            ("@id", SqlDbType.UniqueIdentifier, id),
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@en", SqlDbType.UniqueIdentifier, x.TransportEnrollmentId),
            ("@day", SqlDbType.Date, day),
            ("@dir", SqlDbType.VarChar, x.Direction),
            ("@reason", SqlDbType.NVarChar, (object?)reason ?? DBNull.Value),
            ("@u", SqlDbType.UniqueIdentifier, a.Id));
        await Audit(c, t, a, schoolId, scope.Org, "transport.ride_notice.created", "transport.RideNotice", id,
            new { x.TransportEnrollmentId, noticeDate = x.NoticeDate, x.Direction }, ct);
        await t.CommitAsync(ct);
        return new { id, transportEnrollmentId = x.TransportEnrollmentId, noticeDate = x.NoticeDate, direction = x.Direction, reason };
    }

    public async Task<object> CancelRideNotice(AccountSession a, Guid school, Guid id, CancellationToken ct)
    {
        if (a.Role != "parent")
            throw new OperationProblem(403, "يلغي ولي الأمر إشعاراته عن أبنائه فقط.");
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        await using var t = (SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var scope = await Scope(c, t, a, schoolId, "transport.ride_notice", ct);
        // Same rule as sending: once a trip the notice covers has left, the driver's list for it is settled.
        var left = await QueryRows(c, t,
            "SELECT TOP(1) rr.Direction AS direction FROM transport.RideNotice n WITH (UPDLOCK, HOLDLOCK) " +
            "JOIN transport.TransportEnrollment te ON te.SchoolId = n.SchoolId AND te.TransportEnrollmentId = n.TransportEnrollmentId " +
            "JOIN transport.RouteRun rr ON rr.SchoolId = te.SchoolId AND rr.RouteId = te.RouteId AND rr.RunDate = n.NoticeDate " +
            "WHERE n.SchoolId = @s AND n.RideNoticeId = @id AND n.Status = 'active' AND rr.Status IN ('in_progress', 'completed') " +
            "AND (n.Direction = 'both' OR rr.Direction = n.Direction);",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, id));
        if (left.Count > 0)
            throw new OperationProblem(409, "انطلقت الرحلة التي يشملها الإشعار، فلا يمكن إلغاؤه الآن. إن تغيّر الأمر فتواصل مع قسم الخدمات.");
        var rows = await ExecCommand(c, t,
            "UPDATE n SET Status = 'cancelled', CancelledAtUtc = SYSUTCDATETIME() FROM transport.RideNotice n " +
            "JOIN transport.TransportEnrollment te ON te.SchoolId = n.SchoolId AND te.TransportEnrollmentId = n.TransportEnrollmentId " +
            "JOIN people.StudentEnrollment se ON se.SchoolId = te.SchoolId AND se.EnrollmentId = te.StudentEnrollmentId " +
            "WHERE n.SchoolId = @s AND n.RideNoticeId = @id AND n.Status = 'active' AND n.NoticeDate >= @today AND " + GuardianOfEnrollmentSql + ";",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@id", SqlDbType.UniqueIdentifier, id),
            ("@u", SqlDbType.UniqueIdentifier, a.Id),
            ("@today", SqlDbType.Date, scope.Today.ToDateTime(TimeOnly.MinValue)));
        if (rows == 0)
            throw new OperationProblem(404, "الإشعار غير موجود أو انتهى يومه.");
        await Audit(c, t, a, schoolId, scope.Org, "transport.ride_notice.cancelled", "transport.RideNotice", id, new { }, ct);
        await t.CommitAsync(ct);
        return new { id, status = "cancelled" };
    }

    // The services department: who will not ride, on every route, from a day for a number of days (today alone by default).
    public async Task<object> GetRideNotices(AccountSession a, Guid school, DateOnly? date, int? days, CancellationToken ct)
    {
        if (a.Role == "parent")
            throw new OperationProblem(403, "يرى ولي الأمر إشعاراته من صفحة النقل الخاصة بأبنائه.");
        var schoolId = School(a, school);
        await using var c = accounts.Connect();
        await c.OpenAsync(ct);
        var scope = await ReadScope(c, a, schoolId, ct);
        if (!await RunsServicesAsync(c, a, ct))
            throw new OperationProblem(403, "قائمة إشعارات عدم الركوب لقسم الخدمات المدرسية فقط.");
        var day = date ?? scope.Today;
        var span = Math.Clamp(days ?? 1, 1, RideNoticeDaysAhead + 1);
        var records = await QueryRows(c, null,
            "SELECT n.RideNoticeId AS id, n.NoticeDate AS noticeDate, n.Direction AS direction, n.Reason AS reason, n.CreatedAtUtc AS createdAt, " +
            "te.TransportEnrollmentId AS transportEnrollmentId, sp.StudentNumber AS studentNumber, CONCAT(p.GivenName, N' ', p.FamilyName) AS studentName, " +
            "r.RouteId AS routeId, r.Code AS routeCode, r.Name AS routeName, stopPick.Name AS pickupStop " +
            "FROM transport.RideNotice n " +
            "JOIN transport.TransportEnrollment te ON te.SchoolId = n.SchoolId AND te.TransportEnrollmentId = n.TransportEnrollmentId " +
            "JOIN people.StudentEnrollment se ON se.SchoolId = te.SchoolId AND se.EnrollmentId = te.StudentEnrollmentId " +
            "JOIN people.StudentProfile sp ON sp.SchoolId = se.SchoolId AND sp.StudentId = se.StudentId " +
            "JOIN people.Person p ON p.PersonId = sp.PersonId " +
            "JOIN transport.Route r ON r.SchoolId = te.SchoolId AND r.RouteId = te.RouteId " +
            "LEFT JOIN transport.RouteStop stopPick ON stopPick.SchoolId = te.SchoolId AND stopPick.RouteStopId = te.PickupRouteStopId " +
            "WHERE n.SchoolId = @s AND n.NoticeDate BETWEEN @day AND @last AND n.Status = 'active' " +
            "ORDER BY n.NoticeDate, r.Code, p.FamilyName, p.GivenName;",
            ct,
            ("@s", SqlDbType.UniqueIdentifier, schoolId),
            ("@day", SqlDbType.Date, day.ToDateTime(TimeOnly.MinValue)),
            ("@last", SqlDbType.Date, day.AddDays(span - 1).ToDateTime(TimeOnly.MinValue)));
        return new { date = day, days = span, records };
    }
}
