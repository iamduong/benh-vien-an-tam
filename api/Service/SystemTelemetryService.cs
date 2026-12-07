using System.Collections.Concurrent;
using System.Text.Json;

namespace api.Service;

public sealed record SystemTelemetryEntry(
    string Id,
    DateTime Timestamp,
    string Category, // Audit | ApiError | PaymentError | SyncError
    string Severity, // info | warning | error
    string Method,
    string Path,
    int StatusCode,
    long DurationMs,
    string ActorUuid,
    string ActorRole,
    Guid? HospitalUuid,
    string Message,
    string Source
);

public sealed class SystemTelemetryService
{
    private const int MaxEntries = 1000;
    private readonly ConcurrentQueue<SystemTelemetryEntry> _entries = new();
    private readonly object _fileLock = new();
    private readonly string _logFilePath;

    public SystemTelemetryService()
    {
        _logFilePath = Path.Combine(Path.GetTempPath(), "benh-vien-an-tam-system-telemetry.jsonl");
        LoadExisting();
    }

    public void Record(SystemTelemetryEntry entry)
    {
        _entries.Enqueue(entry);
        while (_entries.Count > MaxEntries)
        {
            _entries.TryDequeue(out _);
        }

        try
        {
            var line = JsonSerializer.Serialize(entry);
            lock (_fileLock)
            {
                File.AppendAllText(_logFilePath, line + Environment.NewLine);
            }
        }
        catch
        {
            // Keep runtime telemetry resilient if temp storage is unavailable.
        }
    }

    public IReadOnlyList<SystemTelemetryEntry> GetEntries(DateTime? fromUtc = null, DateTime? toUtc = null)
    {
        IEnumerable<SystemTelemetryEntry> query = _entries.ToArray();
        if (fromUtc.HasValue)
        {
            query = query.Where(e => e.Timestamp >= fromUtc.Value);
        }

        if (toUtc.HasValue)
        {
            query = query.Where(e => e.Timestamp < toUtc.Value);
        }

        return query
            .OrderByDescending(e => e.Timestamp)
            .ToList();
    }

    private void LoadExisting()
    {
        try
        {
            if (!File.Exists(_logFilePath)) return;
            var lines = File.ReadLines(_logFilePath).TakeLast(MaxEntries);
            foreach (var line in lines)
            {
                if (string.IsNullOrWhiteSpace(line)) continue;
                var entry = JsonSerializer.Deserialize<SystemTelemetryEntry>(line);
                if (entry is not null)
                {
                    _entries.Enqueue(entry);
                }
            }
        }
        catch
        {
            // Ignore malformed persisted telemetry lines.
        }
    }
}

