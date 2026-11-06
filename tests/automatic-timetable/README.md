Automatic teaching allocation checks
===================================

Run the deterministic planner checks with:

    dotnet run --project tests/automatic-timetable/AutomaticTimetable.Tests.csproj

Run the principal interface checks with:

    node tests/timetable/principal-teaching-ui.cjs

The SQL integration executable is intentionally restricted to a disposable restored
QA clone named `Awn_AutoScheduleQA_yyyyMMddHHmmss_abcdef`. Set `AutoTimetableQA` to
its connection string, then run:

    dotnet run --project tests/automatic-timetable/integration/AutomaticTimetable.Integration.csproj

The clone must contain the existing active school/principal/teacher timetable
fixtures and migrations through 047. This test changes quotas and inserts lessons
in the clone. It injects a failure on the second insertion, checks that the entire
transaction rolls back, then checks successful apply, stale token and replay
rejection, school scope, and the actual teacher-week response. Never use an
application database for this executable. Discard the isolated clone afterward.
