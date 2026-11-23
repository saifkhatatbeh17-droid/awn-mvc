using System.Data.Common;
using System.Diagnostics;

// Test-only .NET startup hook, never referenced by the application. It runs every SQL connection of an
// isolated QA host as a loginless member of awn_backend, so least privilege can be proven without creating a login.
internal class StartupHook
{
    public static void Initialize() => DiagnosticListener.AllListeners.Subscribe(new Listeners());

    private sealed class Listeners : IObserver<DiagnosticListener>
    {
        public void OnNext(DiagnosticListener listener)
        {
            if (listener.Name == "SqlClientDiagnosticListener")
                listener.Subscribe(new Events());
        }
        public void OnError(Exception error) { }
        public void OnCompleted() { }
    }

    private sealed class Events : IObserver<KeyValuePair<string, object?>>
    {
        public void OnNext(KeyValuePair<string, object?> item)
        {
            if (item.Key != "Microsoft.Data.SqlClient.WriteConnectionOpenAfter")
                return;
            if (item.Value?.GetType().GetProperty("Connection")?.GetValue(item.Value) is not DbConnection connection)
                throw new InvalidOperationException("QA impersonation could not read the opened connection.");
            if (!connection.Database.StartsWith("Awn_AcademicQA_", StringComparison.Ordinal))
                throw new InvalidOperationException("QA impersonation is restricted to isolated databases.");
            using var command = connection.CreateCommand();
            command.CommandText = "EXECUTE AS USER = 'qa_backend';";
            command.ExecuteNonQuery();
            var marker = Environment.GetEnvironmentVariable("AWN_QA_IMPERSONATION_MARKER");
            if (marker is not null && !File.Exists(marker))
            {
                try { File.WriteAllText(marker, "active"); }
                catch (IOException) { }
            }
        }
        public void OnError(Exception error) { }
        public void OnCompleted() { }
    }
}
