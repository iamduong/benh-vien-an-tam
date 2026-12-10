using System.Diagnostics;
using System.Security.Claims;
using api.Lib;
using api.Service;

namespace api.Middleware;

public sealed class SystemTelemetryMiddleware(
    RequestDelegate next,
    SystemTelemetryService telemetry)
{
    private static readonly HashSet<string> MutatingMethods = new(StringComparer.OrdinalIgnoreCase)
    {
        HttpMethods.Post,
        HttpMethods.Put,
        HttpMethods.Patch,
        HttpMethods.Delete
    };

    public async Task InvokeAsync(HttpContext context)
    {
        var path = context.Request.Path.Value ?? string.Empty;
        if (!path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase) ||
            path.Equals("/api/check-health", StringComparison.OrdinalIgnoreCase))
        {
            await next(context);
            return;
        }

        var stopwatch = Stopwatch.StartNew();
        await next(context);
        stopwatch.Stop();

        var statusCode = context.Response.StatusCode;
        var method = context.Request.Method;
        var isPaymentPath = path.StartsWith("/api/payment", StringComparison.OrdinalIgnoreCase) ||
                            path.StartsWith("/api/ipn", StringComparison.OrdinalIgnoreCase);

        if (statusCode < 400 && !MutatingMethods.Contains(method))
        {
            return;
        }

        // Skip recording if ExceptionHandler already logged this request
        if (context.Items.ContainsKey("TelemetryRecorded"))
        {
            return;
        }

        var category = statusCode >= 400
            ? (isPaymentPath ? "PaymentError" : "ApiError")
            : "Audit";

        var severity = statusCode >= 500
            ? "error"
            : statusCode >= 400
                ? "warning"
                : "info";

        var actorUuid = context.User.GetAccountUuid()?.ToString() ?? "anonymous";
        var actorRole = context.User.FindFirstValue("role") ?? "guest";
        var hospitalUuid = context.User.GetHospitalUuid();

        var message = category switch
        {
            "PaymentError" => $"Lỗi thanh toán / IPN ({statusCode}) tại {method} {path}",
            "ApiError" => $"Phản hồi lỗi API ({statusCode}) tại {method} {path}",
            _ => $"Thao tác thành công ({statusCode}) tại {method} {path}"
        };

        telemetry.Record(new SystemTelemetryEntry(
            Id: Guid.NewGuid().ToString("N")[..12],
            Timestamp: DateTime.UtcNow,
            Category: category,
            Severity: severity,
            Method: method,
            Path: path,
            StatusCode: statusCode,
            DurationMs: stopwatch.ElapsedMilliseconds,
            ActorUuid: actorUuid,
            ActorRole: actorRole,
            HospitalUuid: hospitalUuid,
            Message: message,
            Source: "Runtime"
        ));
    }
}

