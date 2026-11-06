namespace awn_mvc.Timetables;

public sealed class TimetableProblem(int status, string message, object? conflicts = null) : Exception(message)
{
    public int Status { get; } = status;
    public object? Conflicts { get; } = conflicts;
}
