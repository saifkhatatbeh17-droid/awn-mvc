# عون | Awn School Operating System

School management application built with **ASP.NET Core MVC (.NET 10), C#, SQL Server, and JavaScript**. The application uses `Microsoft.Data.SqlClient` and parameterized SQL directly; it does not use Entity Framework.

## Project structure

- `awn-mvc/` — application, controllers, services, Razor views, and frontend assets.
- `database/migrations/` — SQL schema and incremental migrations 001–039.
- `database/scripts/INSTALL-AWN.sql` — complete installer for a new, empty database.
- `database/docs/erd/AWN-ERD.html` — offline interactive schema diagram.
- `database/docs/` — schema documentation and data dictionaries.
- `scripts/` — database, account setup, and verification utilities.
- `tests/` — automated checks and integration test workflows.
- `docs/` — workflow documentation, implementation notes, and acceptance scope.

## Local setup

Requirements: .NET 10 SDK, SQL Server, and Node.js for verification tools.

1. Open `awn-mvc.slnx` in Visual Studio, or use the commands below.
2. Follow [`database/README-AR.md`](database/README-AR.md) to create or upgrade the database. The full installer is intended only for an empty database; use the migration workflow for an existing database.
3. Set `ConnectionStrings:Awn` using local User Secrets or the `ConnectionStrings__Awn` environment variable. Keep deployment credentials out of source control.
4. Restore and start the application:

```powershell
dotnet restore awn-mvc.slnx
dotnet build awn-mvc.slnx
dotnet run --project awn-mvc/awn-mvc.csproj --launch-profile "Awn SQL"
```

The local SQL launch profile uses `http://localhost:5065`. Account initialization and private file storage are described in the project documentation. The repository includes frontend demo fixtures; these are separate from SQL-backed accounts.

## SQL and schema diagram

Open any `.sql` file on GitHub to inspect its SQL source. The main database files are:

- [Full database installer](database/scripts/INSTALL-AWN.sql)
- [Incremental SQL migrations](database/migrations)
- [Interactive ERD file](database/docs/erd/AWN-ERD.html) — download and open locally in a browser.
- [ERD Mermaid source](database/docs/erd/AWN-ERD.mmd)
- [Database dictionary](database/docs/AS-BUILT-DICTIONARY-AR.md)

## Verification

```powershell
npm ci
npm test
node tests/operations/verify-teacher-preparation.cjs
node tests/operations/verify-term-preparation.cjs
node tests/dashboard/verify-teacher-home.cjs
node tests/dashboard/verify-teacher-sidebar.cjs
```

Integration workflows require SQL Server and explicitly configured disposable QA data. Review each workflow's instructions before running it. Implementation and acceptance reports describe the scope of completed checks; they are not a production deployment approval.

## Local files excluded from Git

Dependencies, build output, private credentials, database engine files and backups, uploaded artifacts, and generated QA results are excluded by `.gitignore`. Database backups and real student or employee records are not part of this repository.

See [Arabic project documentation](README-AR.md) for additional context.
