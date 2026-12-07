using System.Security.Claims;
using api.Contract;
using api.Lib;
using api.Service;
using Microsoft.EntityFrameworkCore;

namespace api.Middleware;

public class ExceptionHandler
{
    private readonly RequestDelegate _next;
    private readonly ILogger<ExceptionHandler> _logger;
    private readonly SystemTelemetryService _telemetry;

    public ExceptionHandler(
        RequestDelegate next,
        ILogger<ExceptionHandler> logger,
        SystemTelemetryService telemetry)
    {
        _next = next;
        _logger = logger;
        _telemetry = telemetry;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await _next(context);
        }
        catch (Exception ex)
        {
            await HandleExceptionAsync(context, ex);
        }
    }

    private async Task HandleExceptionAsync(
        HttpContext context,
        Exception exception)
    {
        context.Response.ContentType = "application/json";

        int statusCode;
        string message;
        object errors;

        if (exception is AppException appException)
        {
            statusCode = appException.StatusCode;
            message = appException.Message;
            errors = appException.Errors;
        }
        else
        {
            statusCode = 500;
            message = "An unexpected error occurred";
            errors = exception.Message;
            _logger.LogError(exception, "Unhandled exception at {Path}", context.Request.Path);
        }

        var path = context.Request.Path.Value ?? string.Empty;
        var isPaymentPath = path.StartsWith("/api/payment", StringComparison.OrdinalIgnoreCase) ||
                            path.StartsWith("/api/ipn", StringComparison.OrdinalIgnoreCase);
        var category = exception is DbUpdateException
            ? "SyncError"
            : isPaymentPath
                ? "PaymentError"
                : "ApiError";

        context.Items["TelemetryRecorded"] = true;
        _telemetry.Record(new SystemTelemetryEntry(
            Id: Guid.NewGuid().ToString("N")[..12],
            Timestamp: DateTime.UtcNow,
            Category: category,
            Severity: statusCode >= 500 ? "error" : "warning",
            Method: context.Request.Method,
            Path: path,
            StatusCode: statusCode,
            DurationMs: 0,
            ActorUuid: context.User.GetAccountUuid()?.ToString() ?? "anonymous",
            ActorRole: context.User.FindFirstValue("role") ?? "guest",
            HospitalUuid: context.User.GetHospitalUuid(),
            Message: $"{message}{(exception is not AppException ? $" ({exception.GetType().Name})" : string.Empty)}",
            Source: "Runtime"
        ));

        context.Response.StatusCode = statusCode;

        var response = new
        {
            Success = false,
            StatusCode = statusCode,
            Message = message,
            Errors = errors,
            Data = (object?)null,
        };

        await context.Response.WriteAsJsonAsync(response);
    }
}