"use strict";
const assert = require("node:assert/strict");
const { spawn, execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { createRunner } = require("./qa-db-runner.cjs");
const { reportRoot } = require("../../scripts/output-paths.cjs");

const root = path.resolve(__dirname, "../..");
const base = "http://localhost:5069";

function client() {
  const jar = new Map();
  let csrf = "";
  return {
    async request(route, options = {}) {
      const r = await fetch(base + route, {
        ...options,
        redirect: "manual",
        headers: {
          Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
          ...options.headers,
        },
      });
      for (const raw of r.headers.getSetCookie()) {
        const first = raw.split(";")[0];
        const idx = first.indexOf("=");
        jar.set(first.slice(0, idx), first.slice(idx + 1));
      }
      csrf = r.headers.get("X-XSRF-TOKEN") || csrf;
      return r;
    },
    send(route, body, method = "POST") {
      return this.request(route, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-XSRF-TOKEN": csrf,
        },
        body: JSON.stringify(body),
      });
    },
    async login(username, password) {
      const page = await this.request("/index.html");
      assert.equal(page.status, 200, "GET /index.html");
      const html = await page.text();
      csrf = html.match(/name="awn-csrf-token" content="([^"]+)"/)?.[1] || csrf;
      assert(csrf, "Missing CSRF token on /index.html");
      const res = await this.send("/api/auth/login", { username, password });
      const text = await res.text();
      assert.equal(res.status, 200, `Login failed for ${username}: ${text}`);
      return JSON.parse(text).data.user;
    },
  };
}

async function expectStatus(resPromise, expectedStatus, label) {
  const res = await resPromise;
  const raw = await res.text();
  assert.equal(res.status, expectedStatus, `${label} (expected ${expectedStatus}, got ${res.status}): ${raw}`);
  return raw && res.headers.get("content-type")?.includes("application/json") ? JSON.parse(raw) : raw;
}

(async () => {
  const credFile = process.env.AWN_ADMIN_CREDENTIAL_FILE;
  assert(credFile && fs.existsSync(credFile), "Set AWN_ADMIN_CREDENTIAL_FILE");
  const password = fs
    .readFileSync(credFile, "utf8")
    .match(/^Password: (.+)$/m)[1]
    .trim();

  const qaRunner = createRunner();
  const dbName = qaRunner.dbName;
  let hostProc = null;

  try {
    console.log(`[HTTP R03-R09 Verification] Provisioned isolated QA DB: ${dbName}`);

    // Seed QA accounts & fixtures needed for R03-R09 HTTP tests inside the isolated QA database
    const seedSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
DECLARE @SchoolId uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Code = N'AWN');
DECLARE @OrgId uniqueidentifier = (SELECT OrganizationId FROM core.School WHERE SchoolId = @SchoolId);
DECLARE @Hash nvarchar(500) = (SELECT CredentialHash FROM security.UserAccount WHERE Username = N'awn.admin');
DECLARE @Scheme nvarchar(100) = (SELECT CredentialScheme FROM security.UserAccount WHERE Username = N'awn.admin');
DECLARE @Today date = CONVERT(date, SYSUTCDATETIME());
DECLARE @TeacherRoleId smallint = (SELECT RoleId FROM security.Role WHERE Code = 'teacher');

-- Department test actors, only in the owned disposable database.
DECLARE @Roles TABLE(Code varchar(60));
INSERT @Roles VALUES('admissions_officer'),('hr_officer'),('school_admin');
DECLARE @RoleCode varchar(60);
DECLARE dept CURSOR LOCAL FAST_FORWARD FOR SELECT Code FROM @Roles;
OPEN dept; FETCH NEXT FROM dept INTO @RoleCode;
WHILE @@FETCH_STATUS=0
BEGIN
 DECLARE @DeptUser uniqueidentifier=NEWID(), @DeptPerson uniqueidentifier=NEWID();
 INSERT people.Person(PersonId,GivenName,FamilyName) VALUES(@DeptPerson,N'Department',@RoleCode);
 INSERT security.UserAccount(UserId,PersonId,Username,NormalizedUsername,CredentialHash,CredentialScheme,Status)
 VALUES(@DeptUser,@DeptPerson,'qa.dept.'+@RoleCode,UPPER('qa.dept.'+@RoleCode),@Hash,@Scheme,'active');
 INSERT security.UserRole(UserId,RoleId,OrganizationId,SchoolId)
 SELECT @DeptUser,RoleId,@OrgId,@SchoolId FROM security.Role WHERE Code=@RoleCode;
 INSERT security.SchoolMembership(UserId,SchoolId,MemberType,Status,ValidFrom)
 VALUES(@DeptUser,@SchoolId,@RoleCode,'active',@Today);
 FETCH NEXT FROM dept INTO @RoleCode;
END
CLOSE dept; DEALLOCATE dept;

-- 1. Platform owner account
DECLARE @PoPerson uniqueidentifier = NEWID(), @PoUser uniqueidentifier = NEWID();
INSERT people.Person(PersonId, GivenName, FamilyName) VALUES (@PoPerson, N'Platform', N'OwnerQA');
INSERT security.UserAccount(UserId, PersonId, Username, NormalizedUsername, CredentialHash, CredentialScheme, Status)
VALUES (@PoUser, @PoPerson, N'qa.platform.owner', N'QA.PLATFORM.OWNER', @Hash, @Scheme, 'active');
INSERT security.UserRole(UserId, RoleId)
SELECT @PoUser, RoleId FROM security.Role WHERE Code = 'platform_owner';

-- 2. Organization owner account (scoped to @OrgId)
DECLARE @OoPerson uniqueidentifier = NEWID(), @OoUser uniqueidentifier = NEWID();
INSERT people.Person(PersonId, GivenName, FamilyName) VALUES (@OoPerson, N'Org', N'OwnerQA');
INSERT security.UserAccount(UserId, PersonId, Username, NormalizedUsername, CredentialHash, CredentialScheme, Status)
VALUES (@OoUser, @OoPerson, N'qa.org.owner', N'QA.ORG.OWNER', @Hash, @Scheme, 'active');
INSERT security.UserRole(UserId, RoleId, OrganizationId)
SELECT @OoUser, RoleId, @OrgId FROM security.Role WHERE Code = 'organization_owner';

-- 3. Second organization for cross-org 403 check
DECLARE @OtherOrgId uniqueidentifier = NEWID();
INSERT core.Organization(OrganizationId, Code, Name, CountryCode, Status)
VALUES (@OtherOrgId, N'QA-OTHER-ORG', N'Other Organization QA', 'JO', 'active');

-- 4. Second teacher with EmployeeProfile record for R05 slot filter test
DECLARE @T2Person uniqueidentifier = NEWID(), @T2User uniqueidentifier = NEWID(), @T2Emp uniqueidentifier = NEWID();
INSERT people.Person(PersonId, GivenName, FamilyName) VALUES (@T2Person, N'TeacherTwo', N'QA');
INSERT security.UserAccount(UserId, PersonId, Username, NormalizedUsername, CredentialHash, CredentialScheme, Status)
VALUES (@T2User, @T2Person, N'qa.teacher2', N'QA.TEACHER2', @Hash, @Scheme, 'active');
INSERT security.UserRole(UserId, RoleId, OrganizationId, SchoolId)
SELECT @T2User, RoleId, @OrgId, @SchoolId FROM security.Role WHERE Code = 'teacher';
INSERT security.SchoolMembership(UserId, SchoolId, MemberType, Status, ValidFrom)
VALUES (@T2User, @SchoolId, 'teacher', 'active', @Today);
INSERT people.EmployeeProfile(EmployeeId, SchoolId, PersonId, EmployeeNumber, EmploymentStatus, HireDate)
VALUES (@T2Emp, @SchoolId, @T2Person, N'EMP-QA-T2', 'active', @Today);

-- Ensure primary teacher has an active EmployeeProfile record
DECLARE @T1Person uniqueidentifier = (SELECT PersonId FROM security.UserAccount WHERE Username = N'teacher');
DECLARE @T1Emp uniqueidentifier = (SELECT TOP 1 EmployeeId FROM people.EmployeeProfile WHERE PersonId = @T1Person AND SchoolId = @SchoolId);
IF @T1Emp IS NULL
BEGIN
    SET @T1Emp = NEWID();
    INSERT people.EmployeeProfile(EmployeeId, SchoolId, PersonId, EmployeeNumber, EmploymentStatus, HireDate)
    VALUES (@T1Emp, @SchoolId, @T1Person, N'EMP-QA-T1', 'active', @Today);
END

-- 5. Second parent with linked GuardianProfile for R05 slot privacy masking test
DECLARE @P2Person uniqueidentifier = NEWID(), @P2User uniqueidentifier = NEWID(), @P2Guardian uniqueidentifier = NEWID();
INSERT people.Person(PersonId, GivenName, FamilyName) VALUES (@P2Person, N'ParentTwo', N'QA');
INSERT security.UserAccount(UserId, PersonId, Username, NormalizedUsername, CredentialHash, CredentialScheme, Status)
VALUES (@P2User, @P2Person, N'qa.parent2', N'QA.PARENT2', @Hash, @Scheme, 'active');
INSERT security.UserRole(UserId, RoleId, OrganizationId, SchoolId)
SELECT @P2User, RoleId, @OrgId, @SchoolId FROM security.Role WHERE Code = 'parent';
INSERT security.SchoolMembership(UserId, SchoolId, MemberType, Status, ValidFrom)
VALUES (@P2User, @SchoolId, 'parent', 'active', @Today);
INSERT people.GuardianProfile(GuardianId, PersonId)
VALUES (@P2Guardian, @P2Person);

-- Ensure primary parent has GuardianProfile + StudentGuardian link to primary student
DECLARE @P1Person uniqueidentifier = (SELECT PersonId FROM security.UserAccount WHERE Username = N'parent');
DECLARE @P1Guardian uniqueidentifier = (SELECT TOP 1 GuardianId FROM people.GuardianProfile WHERE PersonId = @P1Person);
IF @P1Guardian IS NULL
BEGIN
    SET @P1Guardian = NEWID();
    INSERT people.GuardianProfile(GuardianId, PersonId)
    VALUES (@P1Guardian, @P1Person);
END

DECLARE @S1Person uniqueidentifier = (SELECT PersonId FROM security.UserAccount WHERE Username = N'student');
DECLARE @S1Student uniqueidentifier = (SELECT TOP 1 StudentId FROM people.StudentProfile WHERE PersonId = @S1Person AND SchoolId = @SchoolId);
IF @S1Student IS NULL
BEGIN
    SET @S1Student = NEWID();
    INSERT people.StudentProfile(StudentId, SchoolId, PersonId, StudentNumber, Status)
    VALUES (@S1Student, @SchoolId, @S1Person, N'STU-QA-S1', 'active');
END

IF NOT EXISTS (SELECT 1 FROM people.StudentGuardian WHERE StudentId = @S1Student AND GuardianId = @P1Guardian)
BEGIN
    INSERT people.StudentGuardian(SchoolId, StudentId, GuardianId, RelationshipCode, IsPrimaryContact, ValidFrom)
    VALUES (@SchoolId, @S1Student, @P1Guardian, 'father', 1, @Today);
END

IF NOT EXISTS (SELECT 1 FROM people.StudentEnrollment WHERE SchoolId = @SchoolId AND StudentId = @S1Student AND Status = 'active')
BEGIN
    DECLARE @YearId uniqueidentifier = (SELECT TOP 1 SchoolYearId FROM core.SchoolYear WHERE SchoolId = @SchoolId ORDER BY StartDate DESC);
    IF @YearId IS NULL
    BEGIN
        SET @YearId = NEWID();
        INSERT core.SchoolYear(SchoolYearId, SchoolId, Code, Name, StartDate, EndDate, Status)
        VALUES (@YearId, @SchoolId, N'SY-2026', N'2026-2027', '2026-09-01', '2027-06-30', 'active');
    END
    DECLARE @StageId uniqueidentifier = (SELECT TOP 1 StageId FROM academic.Stage WHERE SchoolId = @SchoolId);
    IF @StageId IS NULL
    BEGIN
        SET @StageId = NEWID();
        INSERT academic.Stage(StageId, SchoolId, Code, Name, SortOrder, Status)
        VALUES (@StageId, @SchoolId, N'STG-1', N'المرحلة الأساسية', 1, 'active');
    END
    DECLARE @GradeId uniqueidentifier = (SELECT TOP 1 GradeLevelId FROM academic.GradeLevel WHERE SchoolId = @SchoolId);
    IF @GradeId IS NULL
    BEGIN
        SET @GradeId = NEWID();
        INSERT academic.GradeLevel(GradeLevelId, SchoolId, StageId, Code, Name, SortOrder, Status)
        VALUES (@GradeId, @SchoolId, @StageId, N'GRD-1', N'الصف الأول', 1, 'active');
    END
    DECLARE @ClassId uniqueidentifier = (SELECT TOP 1 ClassSectionId FROM academic.ClassSection WHERE SchoolId = @SchoolId AND SchoolYearId = @YearId);
    IF @ClassId IS NULL
    BEGIN
        SET @ClassId = NEWID();
        INSERT academic.ClassSection(ClassSectionId, SchoolId, SchoolYearId, GradeLevelId, Code, Name, Capacity, Status)
        VALUES (@ClassId, @SchoolId, @YearId, @GradeId, N'CLS-1A', N'الشعبة أ', 30, 'active');
    END
    INSERT people.StudentEnrollment(SchoolId, StudentId, SchoolYearId, ClassSectionId, StartDate, Status)
    VALUES (@SchoolId, @S1Student, @YearId, @ClassId, '2026-09-01', 'active');
END

SELECT
    CONVERT(varchar(36), @SchoolId) AS SchoolId,
    CONVERT(varchar(36), @OrgId) AS OrgId,
    CONVERT(varchar(36), @OtherOrgId) AS OtherOrgId,
    CONVERT(varchar(36), @T1Emp) AS T1Emp,
    CONVERT(varchar(36), @T2Emp) AS T2Emp,
    CONVERT(varchar(36), @S1Student) AS S1Student,
    CONVERT(varchar(10), @TeacherRoleId) AS TeacherRoleId;
`;
    const tmpSeed = path.join(reportRoot, `artifacts/seed-http-r03-r09-${Date.now()}.sql`);
    fs.writeFileSync(tmpSeed, seedSql, "utf8");
    let seedOut;
    try {
      seedOut = execSync(`sqlcmd -S localhost -d "${dbName}" -E -b -h -1 -W -s "|" -i "${tmpSeed}"`, {
        encoding: "utf8",
      }).trim();
    } finally {
      try {
        fs.unlinkSync(tmpSeed);
      } catch {}
    }
    const seedLines = seedOut.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[0-9a-fA-F-]{36}\|/.test(l));
    assert(seedLines.length >= 1, `Unexpected seed output: ${seedOut}`);
    const [schoolId, orgId, otherOrgId, t1EmpId, t2EmpId, s1StudentId, teacherRoleIdStr] = seedLines[0].split("|");
    const teacherRoleId = Number(teacherRoleIdStr);

    // Start isolated QA host on port 5069
    const dllPath = process.env.AWN_HTTP_QA_DLL;
    assert(dllPath && path.isAbsolute(dllPath) && fs.existsSync(dllPath), "Set AWN_HTTP_QA_DLL to the freshly built QA assembly");
    const contentRoot = path.join(root, "awn-mvc");
    const storageRoot = path.join(reportRoot, "artifacts/qa-private-files");

    hostProc = spawn("dotnet", [dllPath, "--contentRoot", contentRoot, "--urls", base], {
      cwd: root,
      windowsHide: true,
      env: {
        ...process.env,
        ASPNETCORE_ENVIRONMENT: "Development",
        Frontend__DemoMode: "false",
        AcademicQA__Enabled: "true",
        ConnectionStrings__Awn: `Server=localhost;Database=${dbName};Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn HTTP R03-R09 QA`,
        Storage__Root: storageRoot,
        Storage__Namespace: dbName,
        AccountProvisioning__InitialPassword: password,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const hostLog = path.join(reportRoot, `artifacts/http-r03-r09-host-${dbName}.log`);
    hostProc.stdout.on("data", chunk => fs.appendFileSync(hostLog, chunk));
    hostProc.stderr.on("data", chunk => fs.appendFileSync(hostLog, chunk));

    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        const r = await fetch(`${base}/index.html`);
        if (r.status === 200) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    assert(ready, "Isolated HTTP R03-R09 host did not become ready on port 5069");

    const qaIdentityClient = client();
    await qaIdentityClient.login("awn.admin", password);
    const qaIdentity = await expectStatus(qaIdentityClient.request("/api/academic/qa-context"), 200, "Protected QA identity is available");
    assert.equal(qaIdentity.data.database, dbName, "HTTP host must use this owned disposable database before domain writes");

    const admissions = client(), hr = client(), setup = client();
    await admissions.login("qa.dept.admissions_officer", password);
    await hr.login("qa.dept.hr_officer", password);
    await setup.login("qa.dept.school_admin", password);
    const principal = client();
    await principal.login("principal", password);

    const teacher1 = client();
    await teacher1.login("teacher", password);

    const teacher2 = client();
    await teacher2.login("qa.teacher2", password);

    const parent1 = client();
    await parent1.login("parent", password);

    const parent2 = client();
    await parent2.login("qa.parent2", password);

    const student1 = client();
    await student1.login("student", password);

    const platformOwner = client();
    await platformOwner.login("qa.platform.owner", password);

    const orgOwner = client();
    await orgOwner.login("qa.org.owner", password);

    const results = {};

    // =========================================================================
    // 1. R03 & R09: Payroll CalculatePayroll (DateOnly fix) + Contract Revision
    // =========================================================================
    const contractCreated = await expectStatus(
      principal.send(`/api/payroll/${schoolId}/contracts`, {
        employeeId: t1EmpId,
        contractNumber: "CNT-R03-" + Date.now(),
        contractType: "full_time",
        startDate: "2026-01-01",
        endDate: "2027-12-31",
        status: "active",
      }),
      201,
      "R03: Create active contract",
    );
    const contractId = contractCreated.data.id;
    const contractDetail = (
      await expectStatus(principal.request(`/api/payroll/${schoolId}/contracts/${contractId}`), 200, "R09: Get contract with revision")
    ).data;
    assert(contractDetail.revision, "R09: Contract must expose revision");

    // Missing revision on contract update -> 409 Conflict
    await expectStatus(
      principal.send(`/api/payroll/${schoolId}/contracts`, {
        id: contractId,
        employeeId: t1EmpId,
        contractNumber: contractDetail.contractNumber,
        contractType: "full_time",
        startDate: "2026-01-01",
        endDate: "2027-12-31",
        status: "active",
        revision: null,
      }),
      409,
      "R09: Missing contract revision rejected with 409",
    );

    // Stale revision on contract update -> 409 Conflict
    await expectStatus(
      principal.send(`/api/payroll/${schoolId}/contracts`, {
        id: contractId,
        employeeId: t1EmpId,
        contractNumber: contractDetail.contractNumber,
        contractType: "full_time",
        startDate: "2026-01-01",
        endDate: "2027-12-31",
        status: "active",
        revision: "AAAAAAAAB9E=",
      }),
      409,
      "R09: Stale contract revision rejected with 409",
    );

    // Valid revision on contract update -> 201
    await expectStatus(
      principal.send(`/api/payroll/${schoolId}/contracts`, {
        id: contractId,
        employeeId: t1EmpId,
        contractNumber: contractDetail.contractNumber,
        contractType: "full_time",
        startDate: "2026-01-01",
        endDate: "2027-12-31",
        status: "active",
        revision: contractDetail.revision,
      }),
      201,
      "R09: Valid contract revision accepted",
    );

    // Assign a salary component to t1EmpId so CalculatePayroll computes > 0
    const components = (
      await expectStatus(principal.request(`/api/payroll/${schoolId}/components`), 200, "R03: Get salary components")
    ).data.records;
    assert(components.length >= 1, "R03: Standard salary components exist");
    const basicComp = components.find((c) => c.componentType === "earning") || components[0];

    await expectStatus(
      principal.send(`/api/payroll/${schoolId}/employees/${t1EmpId}/components`, {
        employeeId: t1EmpId,
        salaryComponentId: basicComp.id,
        effectiveFrom: "2026-01-01",
        effectiveTo: "2027-12-31",
        amount: 1250,
        currencyCode: "JOD",
      }),
      201,
      "R03: Assign salary component to employee",
    );

    const runCreated = await expectStatus(
      principal.send(`/api/payroll/${schoolId}/runs`, {
        periodStart: "2026-10-01",
        periodEnd: "2026-10-31",
        runNo: 1,
        currencyCode: "JOD",
      }),
      201,
      "R03: Create draft payroll run",
    );
    const runId = runCreated.data.id;

    const calcRes = await expectStatus(
      principal.send(`/api/payroll/${schoolId}/runs/${runId}/calculate`, {}),
      200,
      "R03: CalculatePayroll succeeds without DateOnly InvalidCastException",
    );
    assert.equal(calcRes.data.status, "calculated", "R03: status === calculated");
    assert(calcRes.data.linesCount >= 1, "R03: linesCount >= 1");
    results.R03 = {
      status: "PASS",
      httpStatus: 200,
      runStatus: calcRes.data.status,
      linesCount: calcRes.data.linesCount,
    };

    // =========================================================================
    // 2. R09: Transport Vehicle & Route Optimistic Concurrency (Revision 409)
    // =========================================================================
    const vehicleSaved = await expectStatus(
      principal.send(`/api/transport/${schoolId}/vehicles`, {
        registrationNo: "BUS-R09-" + Date.now(),
        capacity: 30,
        status: "active",
      }),
      200,
      "R09: Create transport vehicle",
    );
    const vehicleId = vehicleSaved.data.id;
    const vehiclesList = (
      await expectStatus(principal.request(`/api/transport/${schoolId}/vehicles`), 200, "R09: List vehicles")
    ).data.records;
    const vehicleRow = vehiclesList.find((v) => (v.id || v.vehicleId) === vehicleId);
    assert(vehicleRow && vehicleRow.revision, "R09: Vehicle must expose revision");

    await expectStatus(
      principal.send(`/api/transport/${schoolId}/vehicles`, {
        id: vehicleId,
        registrationNo: vehicleRow.registrationNo,
        capacity: 35,
        status: "active",
        revision: null,
      }),
      409,
      "R09: Missing vehicle revision rejected with 409",
    );

    await expectStatus(
      principal.send(`/api/transport/${schoolId}/vehicles`, {
        id: vehicleId,
        registrationNo: vehicleRow.registrationNo,
        capacity: 35,
        status: "active",
        revision: "AAAAAAAAB9E=",
      }),
      409,
      "R09: Stale vehicle revision rejected with 409",
    );

    await expectStatus(
      principal.send(`/api/transport/${schoolId}/vehicles`, {
        id: vehicleId,
        registrationNo: vehicleRow.registrationNo,
        capacity: 35,
        status: "active",
        revision: vehicleRow.revision,
      }),
      200,
      "R09: Valid vehicle revision accepted",
    );

    const routeSaved = await expectStatus(
      principal.send(`/api/transport/${schoolId}/routes`, {
        code: "RT-R09-" + Date.now(),
        name: "مسار اختبار التزامن",
        status: "active",
      }),
      200,
      "R09: Create transport route",
    );
    const routeId = routeSaved.data.id;
    const routeDetail = (
      await expectStatus(principal.request(`/api/transport/${schoolId}/routes/${routeId}`), 200, "R09: Get route with revision")
    ).data.route;
    assert(routeDetail.revision, "R09: Route must expose revision");

    await expectStatus(
      principal.send(`/api/transport/${schoolId}/routes`, {
        id: routeId,
        code: routeDetail.code || routeDetail.routeCode,
        name: "مسار محدث",
        status: "active",
        revision: null,
      }),
      409,
      "R09: Missing route revision rejected with 409",
    );

    await expectStatus(
      principal.send(`/api/transport/${schoolId}/routes`, {
        id: routeId,
        code: routeDetail.code || routeDetail.routeCode,
        name: "مسار محدث",
        status: "active",
        revision: "AAAAAAAAB9E=",
      }),
      409,
      "R09: Stale route revision rejected with 409",
    );

    await expectStatus(
      principal.send(`/api/transport/${schoolId}/routes`, {
        id: routeId,
        code: routeDetail.code || routeDetail.routeCode,
        name: "مسار محدث",
        status: "active",
        revision: routeDetail.revision,
      }),
      200,
      "R09: Valid route revision accepted",
    );

    results.R09 = {
      status: "PASS",
      contractMissingRevisionStatus: 409,
      contractStaleRevisionStatus: 409,
      vehicleMissingRevisionStatus: 409,
      vehicleStaleRevisionStatus: 409,
      routeMissingRevisionStatus: 409,
      routeStaleRevisionStatus: 409,
    };

    // =========================================================================
    // 3. R04: Circular Audience Enforcement on List, Detail, and Acknowledge
    // =========================================================================
    const teacherOnlyCircular = await expectStatus(
      principal.send(`/api/communication/${schoolId}/circulars`, {
        title: "تعميم خاص بالمعلمين فقط R04",
        body: "محتوى خاص بالمعلمين لا يظهر للطلاب أو أولياء الأمور.",
        expiresOn: "2027-12-31",
        audiences: [{ audienceType: "role", roleId: teacherRoleId }],
      }),
      201,
      "R04: Create teacher-only circular",
    );
    const circularId = teacherOnlyCircular.data.id;

    // Draft circular is hidden from teacher before publish
    await expectStatus(
      teacher1.request(`/api/communication/${schoolId}/circulars/${circularId}`),
      404,
      "R04: Draft circular hidden from non-manager before publish",
    );

    // Publish circular
    await expectStatus(
      principal.send(`/api/communication/${schoolId}/circulars/${circularId}/publish`, {}),
      200,
      "R04: Publish teacher-only circular",
    );

    // Teacher can view and acknowledge
    await expectStatus(
      teacher1.request(`/api/communication/${schoolId}/circulars/${circularId}`),
      200,
      "R04: Target role (teacher) can read published circular detail",
    );
    await expectStatus(
      teacher1.send(`/api/communication/${schoolId}/circulars/${circularId}/acknowledge`, {}),
      200,
      "R04: Target role (teacher) can acknowledge published circular",
    );

    // Parent and Student cannot see in list, cannot fetch by ID (404), cannot acknowledge (404)
    const parentCirculars = (
      await expectStatus(parent1.request(`/api/communication/${schoolId}/circulars`), 200, "R04: Parent circular list")
    ).data.records;
    assert(!parentCirculars.some((c) => (c.id || c.circularId) === circularId), "R04: Teacher-only circular excluded from parent list");

    await expectStatus(
      parent1.request(`/api/communication/${schoolId}/circulars/${circularId}`),
      404,
      "R04: Non-target parent gets 404 on teacher-only circular detail",
    );
    await expectStatus(
      parent1.send(`/api/communication/${schoolId}/circulars/${circularId}/acknowledge`, {}),
      404,
      "R04: Non-target parent gets 404 on teacher-only circular acknowledge",
    );
    await expectStatus(
      student1.request(`/api/communication/${schoolId}/circulars/${circularId}`),
      404,
      "R04: Non-target student gets 404 on teacher-only circular detail",
    );
    await expectStatus(
      student1.send(`/api/communication/${schoolId}/circulars/${circularId}/acknowledge`, {}),
      404,
      "R04: Non-target student gets 404 on teacher-only circular acknowledge",
    );

    results.R04 = {
      status: "PASS",
      draftNonManagerDetailStatus: 404,
      teacherDetailStatus: 200,
      teacherAcknowledgeStatus: 200,
      parentDetailStatus: 404,
      parentAcknowledgeStatus: 404,
      studentDetailStatus: 404,
      studentAcknowledgeStatus: 404,
    };

    // =========================================================================
    // 4. R05: Office-Hour Slot Privacy Masking & Teacher Filter Restriction
    // =========================================================================
    const slotDate = "2026-11-15";
    const t1Slot = await expectStatus(
      teacher1.send(`/api/communication/${schoolId}/slots`, {
        startsAtUtc: "2026-11-15T09:00:00Z",
        endsAtUtc: "2026-11-15T09:30:00Z",
      }),
      201,
      "R05: Teacher 1 creates slot",
    );
    const t2Slot = await expectStatus(
      teacher2.send(`/api/communication/${schoolId}/slots`, {
        startsAtUtc: "2026-11-15T10:00:00Z",
        endsAtUtc: "2026-11-15T10:30:00Z",
      }),
      201,
      "R05: Teacher 2 creates slot",
    );

    // Teacher 1 querying with employeeId=t2EmpId must NOT see Teacher 2's slots
    const t1FilteredSlots = (
      await expectStatus(
        teacher1.request(`/api/communication/${schoolId}/slots?employeeId=${t2EmpId}&fromDate=${slotDate}`),
        200,
        "R05: Teacher 1 queries slots with employeeId=t2EmpId",
      )
    ).data.records;
    assert(
      !t1FilteredSlots.some((s) => (s.id || s.slotId) === t2Slot.data.id),
      "R05: Teacher cannot inspect another teacher's slots via employeeId query param",
    );
    const t1OwnSlots = (
      await expectStatus(
        teacher1.request(`/api/communication/${schoolId}/slots?fromDate=${slotDate}`),
        200,
        "R05: Teacher 1 queries own slots",
      )
    ).data.records;
    assert(
      t1OwnSlots.some((s) => (s.id || s.slotId) === t1Slot.data.id) &&
        !t1OwnSlots.some((s) => (s.id || s.slotId) === t2Slot.data.id),
      "R05: Teacher sees only own slots",
    );

    // Parent 1 books Teacher 1's slot with a confidential reason
    await expectStatus(
      parent1.send(`/api/communication/${schoolId}/appointments`, {
        officeHourSlotId: t1Slot.data.id,
        studentId: s1StudentId,
        reason: "مناقشة صحية خاصة بالعائلة",
      }),
      201,
      "R05: Parent 1 books Teacher 1 slot",
    );

    // Parent 1 sees their own booking details
    const p1Slots = (
      await expectStatus(
        parent1.request(`/api/communication/${schoolId}/slots?fromDate=${slotDate}`),
        200,
        "R05: Parent 1 lists slots",
      )
    ).data.records;
    const p1BookedSlot = p1Slots.find((s) => (s.id || s.slotId) === t1Slot.data.id);
    assert(p1BookedSlot, "R05: Parent 1 finds booked slot");
    assert.equal(p1BookedSlot.appointmentReason, "مناقشة صحية خاصة بالعائلة");
    assert(p1BookedSlot.studentName && p1BookedSlot.guardianName, "R05: Parent 1 sees own student & guardian name");

    // Parent 2 sees the slot is booked, but appointmentId, appointmentReason, studentName, guardianName are NULL
    const p2Slots = (
      await expectStatus(
        parent2.request(`/api/communication/${schoolId}/slots?fromDate=${slotDate}`),
        200,
        "R05: Parent 2 lists slots",
      )
    ).data.records;
    const p2BookedSlot = p2Slots.find((s) => (s.id || s.slotId) === t1Slot.data.id);
    assert(p2BookedSlot, "R05: Parent 2 finds slot");
    assert.equal(p2BookedSlot.status, "closed", "R05: Slot status is closed");
    assert.equal(p2BookedSlot.appointmentId, null, "R05: Other family's appointmentId masked");
    assert.equal(p2BookedSlot.appointmentStatus, null, "R05: Other family's appointmentStatus masked");
    assert.equal(p2BookedSlot.appointmentReason, null, "R05: Other family's appointmentReason masked");
    assert.equal(p2BookedSlot.studentName, null, "R05: Other family's studentName masked");
    assert.equal(p2BookedSlot.guardianName, null, "R05: Other family's guardianName masked");

    results.R05 = {
      status: "PASS",
      teacherCrossEmployeeFilterBlocked: true,
      ownParentSeesReason: true,
      otherParentMaskedFields: ["appointmentId", "appointmentStatus", "appointmentReason", "studentName", "guardianName"],
    };

    // =========================================================================
    // 5. R06: Real Export File Generation, Format Validation & Download
    // =========================================================================
    await expectStatus(
      admissions.send(`/api/integrations/${schoolId}/exports`, {
        entityType: "students",
        formatCode: "xml",
      }),
      400,
      "R06: Unsupported formatCode rejected with 400",
    );
    await expectStatus(
      admissions.send(`/api/integrations/${schoolId}/exports`, {
        entityType: "unknown_entity",
        formatCode: "csv",
      }),
      400,
      "R06: Unsupported entityType rejected with 400",
    );

    const csvExport = (
      await expectStatus(
        admissions.send(`/api/integrations/${schoolId}/exports`, {
          entityType: "students",
          formatCode: "csv",
        }),
        201,
        "R06: Request students CSV export",
      )
    ).data;
    assert(csvExport.fileObjectId, "R06: CSV export returns fileObjectId");
    assert.equal(csvExport.status, "completed", "R06: CSV export status === completed");

    const csvDownload = await admissions.request(`/api/files/${csvExport.fileObjectId}?schoolId=${schoolId}`);
    const csvBody = await csvDownload.text();
    assert.equal(csvDownload.status, 200, "R06: Download CSV export file returns 200");
    assert(
      csvDownload.headers.get("content-type")?.startsWith("text/csv"),
      `R06: Expected text/csv content-type, got ${csvDownload.headers.get("content-type")}`,
    );
    assert(
      csvBody.replace(/^\uFEFF/, "").startsWith("studentNumber,firstName,lastName,birthDate,email,phone"),
      "R06: CSV file contains expected header",
    );

    const jsonExport = (
      await expectStatus(
        hr.send(`/api/integrations/${schoolId}/exports`, {
          entityType: "staff",
          formatCode: "json",
        }),
        201,
        "R06: Request staff JSON export",
      )
    ).data;
    const jsonDownload = await hr.request(`/api/files/${jsonExport.fileObjectId}?schoolId=${schoolId}`);
    const jsonBody = await jsonDownload.text();
    assert.equal(jsonDownload.status, 200, "R06: Download JSON export file returns 200");
    assert(
      jsonDownload.headers.get("content-type")?.startsWith("application/json"),
      `R06: Expected application/json content-type, got ${jsonDownload.headers.get("content-type")}`,
    );
    const parsedStaff = JSON.parse(jsonBody);
    assert(Array.isArray(parsedStaff) && parsedStaff.length >= 1, "R06: Staff JSON export is a non-empty array");

    // Linked export file cannot be deleted
    await expectStatus(
      admissions.send(`/api/files/${csvExport.fileObjectId}?schoolId=${schoolId}`, {}, "DELETE"),
      409,
      "R06: Linked export FileObject cannot be deleted (409)",
    );

    results.R06 = {
      status: "PASS",
      invalidFormatHttpStatus: 400,
      invalidEntityHttpStatus: 400,
      csvDownloadStatus: 200,
      csvBytes: Buffer.byteLength(csvBody, "utf8"),
      jsonDownloadStatus: 200,
      jsonRows: parsedStaff.length,
      deleteLinkedFileStatus: 409,
    };

    // =========================================================================
    // 6. R07: Platform Owner & Organization Owner Tenancy Authorization
    // =========================================================================
    const poOverview = (
      await expectStatus(platformOwner.request("/api/tenancy/overview"), 200, "R07: platform_owner GET /api/tenancy/overview")
    ).data;
    assert(poOverview.totalOrgs >= 2, "R07: platform_owner sees all organizations");

    const newOrgRes = await expectStatus(
      platformOwner.send("/api/tenancy/organizations", {
        code: "PO-ORG-" + Date.now(),
        name: "مؤسسة اختبار مالك المنصة",
        countryCode: "JO",
        status: "active",
      }),
      200,
      "R07: platform_owner creates organization",
    );
    assert(newOrgRes.data.id, "R07: platform_owner created organization ID");

    const ooOverview = (
      await expectStatus(orgOwner.request("/api/tenancy/overview"), 200, "R07: organization_owner GET /api/tenancy/overview")
    ).data;
    assert.equal(ooOverview.totalOrgs, 1, "R07: organization_owner overview scoped to 1 organization");

    const ooOrgs = (
      await expectStatus(orgOwner.request("/api/tenancy/organizations"), 200, "R07: organization_owner GET /api/tenancy/organizations")
    ).data.records;
    assert.equal(ooOrgs.length, 1, "R07: organization_owner sees only own organization");
    assert.equal(String(ooOrgs[0].id || ooOrgs[0].organizationId).toLowerCase(), orgId.toLowerCase());

    // organization_owner cannot create a new organization (403)
    await expectStatus(
      orgOwner.send("/api/tenancy/organizations", {
        code: "FORBID-" + Date.now(),
        name: "مؤسسة غير مصرحة",
        countryCode: "JO",
        status: "active",
      }),
      403,
      "R07: organization_owner cannot create new organization (403)",
    );

    // organization_owner cannot update another organization (403)
    await expectStatus(
      orgOwner.send("/api/tenancy/organizations", {
        id: otherOrgId,
        code: "QA-OTHER-ORG",
        name: "محاولة تعديل مؤسسة أخرى",
        countryCode: "JO",
        status: "active",
      }),
      403,
      "R07: organization_owner cannot update another organization (403)",
    );

    // organization_owner cannot list another organization's schools (403)
    await expectStatus(
      orgOwner.request(`/api/tenancy/schools?organizationId=${otherOrgId}`),
      403,
      "R07: organization_owner cannot read another organization's schools (403)",
    );

    // school-only role (principal) cannot access tenancy endpoints (403)
    await expectStatus(
      principal.request("/api/tenancy/overview"),
      403,
      "R07: school principal gets 403 on /api/tenancy/overview",
    );

    results.R07 = {
      status: "PASS",
      platformOwnerOverviewStatus: 200,
      platformOwnerCreateOrgStatus: 200,
      orgOwnerScopedOverviewStatus: 200,
      orgOwnerCreateNewOrgStatus: 403,
      orgOwnerCrossOrgUpdateStatus: 403,
      orgOwnerCrossOrgSchoolsStatus: 403,
      principalTenancyStatus: 403,
    };

    // =========================================================================
    // 7. Expanded Domain Guards: Payroll Financial Guards, Behavior & Transport Family Scope
    // =========================================================================
    // 7a. Payroll guards on t2EmpId
    await expectStatus(
      principal.send(`/api/payroll/${schoolId}/contracts`, {
        employeeId: t2EmpId,
        contractNumber: "CNT-T2-" + Date.now(),
        contractType: "full_time",
        startDate: "2026-01-01",
        endDate: "2027-12-31",
        status: "active",
      }),
      201,
      "PayrollGuard: Create active contract for teacher2",
    );

    const usdComp = (
      await expectStatus(
        principal.send(`/api/payroll/${schoolId}/components`, {
          code: "QA_USD_" + Date.now(),
          name: "بدل عملة أجنبية",
          componentType: "earning",
        }),
        201,
        "PayrollGuard: Create earning component for currency test",
      )
    ).data;

    await expectStatus(
      principal.send(`/api/payroll/${schoolId}/employees/${t2EmpId}/components`, {
        employeeId: t2EmpId,
        salaryComponentId: usdComp.id,
        effectiveFrom: "2028-01-01",
        effectiveTo: "2028-01-31",
        amount: 500,
        currencyCode: "USD",
      }),
      201,
      "PayrollGuard: Assign USD component for 2028-01",
    );

    const currencyMismatchRun = (
      await expectStatus(
        principal.send(`/api/payroll/${schoolId}/runs`, {
          periodStart: "2028-01-01",
          periodEnd: "2028-01-31",
          runNo: 1,
          currencyCode: "JOD",
        }),
        201,
        "PayrollGuard: Create JOD run for 2028-01",
      )
    ).data;

    await expectStatus(
      principal.send(`/api/payroll/${schoolId}/runs/${currencyMismatchRun.id}/calculate`, {}),
      409,
      "PayrollGuard: Currency mismatch rejected with 409",
    );

    // Mid-period component change -> 409
    await expectStatus(
      principal.send(`/api/payroll/${schoolId}/employees/${t2EmpId}/components`, {
        employeeId: t2EmpId,
        salaryComponentId: usdComp.id,
        effectiveFrom: "2028-02-10",
        effectiveTo: "2028-02-28",
        amount: 500,
        currencyCode: "JOD",
      }),
      201,
      "PayrollGuard: Assign mid-period component for 2028-02",
    );

    const midPeriodRun = (
      await expectStatus(
        principal.send(`/api/payroll/${schoolId}/runs`, {
          periodStart: "2028-02-01",
          periodEnd: "2028-02-28",
          runNo: 1,
          currencyCode: "JOD",
        }),
        201,
        "PayrollGuard: Create run for 2028-02",
      )
    ).data;

    await expectStatus(
      principal.send(`/api/payroll/${schoolId}/runs/${midPeriodRun.id}/calculate`, {}),
      409,
      "PayrollGuard: Mid-period component change rejected with 409",
    );

    // Deductions > gross (net < 0) -> 409
    const dedComp = (
      await expectStatus(
        principal.send(`/api/payroll/${schoolId}/components`, {
          code: "QA_DED_" + Date.now(),
          name: "حسم جزائي",
          componentType: "deduction",
        }),
        201,
        "PayrollGuard: Create deduction component",
      )
    ).data;

    await expectStatus(
      principal.send(`/api/payroll/${schoolId}/employees/${t2EmpId}/components`, {
        employeeId: t2EmpId,
        salaryComponentId: dedComp.id,
        effectiveFrom: "2028-03-01",
        effectiveTo: "2028-03-31",
        amount: 900,
        currencyCode: "JOD",
      }),
      201,
      "PayrollGuard: Assign deduction exceeding earnings for 2028-03",
    );

    const negNetRun = (
      await expectStatus(
        principal.send(`/api/payroll/${schoolId}/runs`, {
          periodStart: "2028-03-01",
          periodEnd: "2028-03-31",
          runNo: 1,
          currencyCode: "JOD",
        }),
        201,
        "PayrollGuard: Create run for 2028-03",
      )
    ).data;

    await expectStatus(
      principal.send(`/api/payroll/${schoolId}/runs/${negNetRun.id}/calculate`, {}),
      409,
      "PayrollGuard: Negative net salary rejected with 409",
    );

    // 7b. Behavior options family & student scope
    const p1BehaviorOpts = (
      await expectStatus(parent1.request(`/api/behavior/${schoolId}/options`), 200, "BehaviorScope: parent1 options")
    ).data;
    assert.deepEqual(p1BehaviorOpts.classes, [], "BehaviorScope: parent1 classes empty");
    assert(
      p1BehaviorOpts.students.every((s) => String(s.id).toLowerCase() === s1StudentId.toLowerCase()),
      "BehaviorScope: parent1 sees only own linked child",
    );
    const s1BehaviorOpts = (
      await expectStatus(student1.request(`/api/behavior/${schoolId}/options`), 200, "BehaviorScope: student1 options")
    ).data;
    assert.deepEqual(s1BehaviorOpts.classes, [], "BehaviorScope: student1 classes empty");
    assert(
      s1BehaviorOpts.students.every((s) => String(s.id).toLowerCase() === s1StudentId.toLowerCase()),
      "BehaviorScope: student1 sees only own student record",
    );

    // 7c. Transport Enrollment CRUD + Stale Revision 409 + Two-Family Manifest Isolation
    await expectStatus(
      principal.send(`/api/transport/${schoolId}/routes/${routeId}/stops`, [
        { name: "محطة ١", sequenceNo: 1, plannedArrival: "07:00:00", latitude: 31.95, longitude: 35.91 },
        { name: "محطة ٢", sequenceNo: 2, plannedArrival: "07:15:00", latitude: 31.96, longitude: 35.92 },
      ]),
      200,
      "TransportScope: Save route stops",
    );
    const tpOpts = (
      await expectStatus(principal.request(`/api/transport/${schoolId}/options`), 200, "TransportScope: Get options")
    ).data;
    const rStops = tpOpts.stops.filter((st) => String(st.routeId).toLowerCase() === String(routeId).toLowerCase());
    assert.equal(rStops.length, 2, "TransportScope: 2 stops on route");
    const s1EnrRow = tpOpts.studentEnrollments.find((se) => String(se.studentId).toLowerCase() === s1StudentId.toLowerCase());
    assert(s1EnrRow, "TransportScope: s1 active enrollment found");

    const tpEnrSaved = (
      await expectStatus(
        principal.send(`/api/transport/${schoolId}/enrollments`, {
          studentEnrollmentId: s1EnrRow.id,
          routeId,
          pickupRouteStopId: rStops[0].id,
          dropoffRouteStopId: rStops[1].id,
          validFrom: "2026-09-01",
          status: "active",
        }),
        200,
        "TransportScope: Create transport enrollment",
      )
    ).data;
    assert(tpEnrSaved.id && tpEnrSaved.revision, "TransportScope: Enrollment returns id and revision");

    await expectStatus(
      principal.send(`/api/transport/${schoolId}/enrollments`, {
        id: tpEnrSaved.id,
        studentEnrollmentId: s1EnrRow.id,
        routeId,
        pickupRouteStopId: rStops[0].id,
        dropoffRouteStopId: rStops[1].id,
        validFrom: "2026-09-01",
        status: "paused",
        revision: null,
      }),
      409,
      "TransportScope: Missing transport enrollment revision rejected with 409",
    );

    await expectStatus(
      principal.send(`/api/transport/${schoolId}/enrollments`, {
        id: tpEnrSaved.id,
        studentEnrollmentId: s1EnrRow.id,
        routeId,
        pickupRouteStopId: rStops[0].id,
        dropoffRouteStopId: rStops[1].id,
        validFrom: "2026-09-01",
        status: "paused",
        revision: "AAAAAAAAB9E=",
      }),
      409,
      "TransportScope: Stale transport enrollment revision rejected with 409",
    );

    // Parse errors must be explicit and must never silently discard columns/rows.
    for (const content of [
      'studentNumber,StudentNumber\nS1,S2',
      'studentNumber,givenName\nS1,Ali,extra',
      'studentNumber,givenName\nS1,"unfinished',
      '[{"studentNumber":"S1"},42]'
    ]) {
      await expectStatus(admissions.send(`/api/integrations/${schoolId}/imports/preview`, {
        sourceSystem: "awn", entityType: "students", fileName: "malformed.csv", content
      }), 400, "Malformed import payload is rejected without losing data");
    }
    const importAttempt = { sourceSystem: "csv", entityType: "students", fileName: "denied.csv", content: "studentNumber,givenName,familyName\nDENIED-1,Denied,Row" };
    await expectStatus(principal.send(`/api/integrations/${schoolId}/imports/preview`, importAttempt), 403, "Principal cannot import");
    await expectStatus(hr.send(`/api/integrations/${schoolId}/imports/preview`, importAttempt), 403, "HR cannot import students");
    await expectStatus(admissions.send(`/api/integrations/${schoolId}/imports/preview`, { ...importAttempt, entityType: "employees" }), 403, "Admissions cannot import staff");
    await expectStatus(setup.request(`/api/integrations/${schoolId}/exports`), 403, "School setup cannot read exports");
    await expectStatus(setup.request(`/api/files/${csvExport.fileObjectId}?schoolId=${schoolId}`), 404, "School setup cannot download exports");
    await expectStatus(hr.request(`/api/files/${csvExport.fileObjectId}?schoolId=${schoolId}`), 404, "HR cannot download student export");
    await expectStatus(admissions.request(`/api/files/${jsonExport.fileObjectId}?schoolId=${schoolId}`), 404, "Admissions cannot download staff export");
    await expectStatus(admissions.request(`/api/files/${csvExport.fileObjectId}?schoolId=${schoolId}`), 200, "Admissions can download student export");
    await expectStatus(hr.request(`/api/files/${jsonExport.fileObjectId}?schoolId=${schoolId}`), 200, "HR can download staff export");
    await expectStatus(principal.request(`/api/integrations/${schoolId}/capabilities`), 403, "Principal cannot open department data transfer");
    await expectStatus(principal.send(`/api/integrations/${schoolId}/exports`, {entityType:"students",formatCode:"csv"}), 403, "Principal cannot create a student export");
    await expectStatus(principal.request(`/api/files/${csvExport.fileObjectId}?schoolId=${schoolId}`), 404, "Principal cannot download a student export");
    for (const [actor,kind] of [[admissions,"students"],[hr,"employees"]]) {
      const caps=(await expectStatus(actor.request(`/api/integrations/${schoolId}/capabilities`),200,"Department capabilities")).data;
      assert.deepEqual(caps.entities.map(e=>e.code),[kind]); assert(caps.entities[0].canImport);
      const jobs=(await expectStatus(actor.request(`/api/integrations/${schoolId}/exports`),200,"Department export list")).data;
      assert(jobs.records.every(j=>kind==="students"?j.entityType.includes("student"):!j.entityType.includes("student")));
    }
    // Export ownership must never bypass the current department permission.
    assert(/^[a-f0-9-]{36}$/i.test(csvExport.fileObjectId));
    qaRunner.runSql(`UPDATE core.FileObject SET UploadedByUserId=(SELECT UserId FROM security.UserAccount WHERE Username='qa.dept.hr_officer') WHERE FileObjectId='${csvExport.fileObjectId}';`);
    await expectStatus(hr.request(`/api/files/${csvExport.fileObjectId}?schoolId=${schoolId}`),404,"Original uploader cannot bypass department scope");
    const employmentSuffix=Date.now();
    const staffPreview=(await expectStatus(hr.send(`/api/integrations/${schoolId}/imports/preview`,{
      sourceSystem:"csv",entityType:"employees",fileName:"staff.csv",content:`employeeNumber,givenName,familyName,hireDate,status,terminationDate\nHR-${employmentSuffix},HR,Imported,2026-01-01,active,\nTERM-${employmentSuffix},HR,Ended,2026-01-01,terminated,2026-02-01\nBAD1-${employmentSuffix},HR,MissingEnd,2026-01-01,terminated,\nBAD2-${employmentSuffix},HR,WrongDates,2026-02-01,terminated,2026-01-01`
    }),201,"HR previews staff import")).data;
    await expectStatus(admissions.send(`/api/integrations/${schoolId}/imports/${staffPreview.id}/commit`,{revision:staffPreview.revision}),403,"Admissions cannot commit staff import");
    const staffCommit=(await expectStatus(hr.send(`/api/integrations/${schoolId}/imports/${staffPreview.id}/commit`,{revision:staffPreview.revision}),200,"HR commits staff import")).data;
    assert.equal(staffPreview.validRowsCount,2);assert.equal(staffPreview.rejectedRows,2);
    assert(staffPreview.errors.every(e=>e.errorCode==="INVALID_EMPLOYMENT_DATES"));
    assert.equal(staffCommit.importedRows,2);assert.equal(staffCommit.status,"completed_with_errors");
    const staffRoundTrip=(await expectStatus(hr.send(`/api/integrations/${schoolId}/exports`,{entityType:"employees",formatCode:"json"}),201,"Export imported employment dates")).data;
    const staffRoundTripRows=await (await hr.request(`/api/files/${staffRoundTrip.fileObjectId}?schoolId=${schoolId}`)).json();
    const ended=staffRoundTripRows.find(e=>e.employeeCode===`TERM-${employmentSuffix}`);
    assert.equal(ended.status,"terminated");assert(ended.terminationDate.startsWith("2026-02-01"));
    const longNamePreview = (await expectStatus(admissions.send(`/api/integrations/${schoolId}/imports/preview`, {
      sourceSystem: "awn", entityType: "students", fileName: "long-name.json",
      content: JSON.stringify([{studentNumber: "LONG-" + Date.now(), givenName: "A".repeat(101), familyName: "Family"}])
    }), 201, "Overlong profile field produces row-level preview error")).data;
    assert.equal(longNamePreview.status, "failed");
    assert.equal(longNamePreview.errors[0].errorCode, "VALUE_TOO_LONG");

    // 7d. WF23 Import Preview / Row Errors / Commit Workflow
    const impCode = "ST-IMP-" + Date.now();
    const impPreview = (
      await expectStatus(
        admissions.send(`/api/integrations/${schoolId}/imports/preview`, {
          sourceSystem: "openemis",
          entityType: "students",
          fileName: "students_batch_wf23.csv",
          content: [
            "studentNumber,givenName,familyName,dateOfBirth,email",
            `${impCode},زيد,الحارثي,2012-04-10,zaid@example.edu`,
            ",بدون,رقم,2012-05-10,missing@example.edu",
          ].join("\n"),
        }),
        201,
        "WF23: Preview import job with valid and invalid rows",
      )
    ).data;
    assert.equal(impPreview.status, "ready", "WF23: Import preview status === ready");
    assert.equal(impPreview.totalRows, 2, "WF23: totalRows === 2");
    assert.equal(impPreview.validRowsCount, 1, "WF23: validRowsCount === 1");
    assert.equal(impPreview.rejectedRows, 1, "WF23: rejectedRows === 1");
    assert(impPreview.revision, "WF23: Import preview returns revision");

    const impErrors = (
      await expectStatus(
        admissions.request(`/api/integrations/${schoolId}/imports/${impPreview.id}/errors`),
        200,
        "WF23: Fetch row errors for previewed import job",
      )
    ).data.errors;
    assert.equal(impErrors.length, 1, "WF23: 1 row error stored in ImportRowError");
    assert.equal(impErrors[0].rowNumber, 2, "WF23: Error recorded on row 2");

    await expectStatus(
      admissions.send(`/api/integrations/${schoolId}/imports/${impPreview.id}/commit`, {
        revision: null,
      }),
      409,
      "WF23: Commit import with missing revision rejected with 409",
    );

    const impCommitted = (
      await expectStatus(
        admissions.send(`/api/integrations/${schoolId}/imports/${impPreview.id}/commit`, {
          revision: impPreview.revision,
        }),
        200,
        "WF23: Commit import with valid revision",
      )
    ).data;
    await expectStatus(hr.send(`/api/integrations/${schoolId}/imports/${impPreview.id}/commit`, { revision: impPreview.revision }), 403, "HR cannot commit student import");
    const hrErrors=(await expectStatus(hr.request(`/api/integrations/${schoolId}/imports/${impPreview.id}/errors`),200,"HR gets no student row errors")).data;
    assert.deepEqual(hrErrors.errors,[]);
    const hrImports=(await expectStatus(hr.request(`/api/integrations/${schoolId}/imports`),200,"HR import list filtered")).data;
    assert(hrImports.records.every(j=>j.entityType==="employees"));
    assert.equal(impCommitted.status, "completed_with_errors", "WF23: Committed import status === completed_with_errors");
    assert.equal(impCommitted.importedRows, 1, "WF23: importedRows === 1");
    assert.equal(impCommitted.rejectedRows, 1, "WF23: rejectedRows === 1");

    results.DepartmentIsolation = { status: "PASS", principalReadOnly: true, admissionsStudentsOnly: true, hrEmployeesOnly: true, setupDenied: true, directDownloadsScoped: true, jobListsScoped: true };
    results.ImportWorkflow = {
      status: "PASS",
      malformedPayloadsRejected: 4,
      oversizedFieldRowError: true,
      validRowsImported: impCommitted.importedRows,
      invalidRowsReported: impCommitted.rejectedRows,
      completionState: impCommitted.status
    };

    const tpRunCreated = (
      await expectStatus(
        principal.send(`/api/transport/${schoolId}/runs`, {
          routeId,
          runDate: "2026-10-26",
          direction: "morning",
          vehicleId,
          driverEmployeeId: t1EmpId,
        }),
        201,
        "TransportScope: Create transport run",
      )
    ).data;

    const p1Rides = (
      await expectStatus(parent1.request(`/api/transport/${schoolId}/runs/${tpRunCreated.id}/rides`), 200, "TransportScope: parent1 rides")
    ).data.records;
    assert.equal(p1Rides.length, 1, "TransportScope: parent1 sees own child ride");
    assert.equal(String(p1Rides[0].studentId).toLowerCase(), s1StudentId.toLowerCase());

    const p2Rides = (
      await expectStatus(parent2.request(`/api/transport/${schoolId}/runs/${tpRunCreated.id}/rides`), 200, "TransportScope: parent2 rides")
    ).data.records;
    assert.equal(p2Rides.length, 0, "TransportScope: parent2 sees 0 rides for parent1's child");

    results.DomainGuards = {
      status: "PASS",
      payrollCurrencyMismatchStatus: 409,
      payrollMidPeriodChangeStatus: 409,
      payrollNegativeNetStatus: 409,
      behaviorOptionsFamilyScoped: true,
      transportEnrollmentStaleRevisionStatus: 409,
      transportManifestFamilyIsolated: true,
    };

    const artifactPath = path.join(reportRoot, "artifacts/http-r03-r09-verification.json");
    const summary = {
      verifiedAt: new Date().toISOString(),
      database: dbName,
      result: "PASS",
      results,
    };
    fs.writeFileSync(artifactPath, JSON.stringify(summary, null, 2), "utf8");
    console.log("PASS HTTP R03-R09 E2E verification:", JSON.stringify(summary, null, 2));
  } finally {
    if (hostProc && !hostProc.killed) {
      hostProc.kill();
    }
    qaRunner.cleanup();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
