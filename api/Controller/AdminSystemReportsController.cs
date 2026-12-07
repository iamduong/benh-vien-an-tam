using api.Contract;
using api.Contract.SystemReport;
using api.Lib;
using api.Model.Enum;
using api.Service;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace api.Controller;

[ApiController]
[Route("api/admin/system-reports")]
[Authorize]
public sealed class AdminSystemReportsController(SystemReportService systemReportService) : ControllerBase
{
    [HttpGet]
    [RequirePermission("Báo cáo hệ thống:read")]
    public async Task<IActionResult> GetSystemReport(
        [FromQuery] DateOnly? from = null,
        [FromQuery] DateOnly? to = null,
        [FromQuery] Guid? hospitalUuid = null,
        [FromQuery] Guid? medicalServiceUuid = null,
        [FromQuery] AppointmentStatus? appointmentStatus = null,
        [FromQuery] PrescriptionStatus? prescriptionStatus = null,
        [FromQuery] string? groupBy = "day",
        [FromQuery] string? q = null,
        CancellationToken cancellationToken = default)
    {
        if (from.HasValue && to.HasValue && from.Value > to.Value)
        {
            return ApiResponse<object>.BadRequest(
                null,
                "Ngày bắt đầu không được sau ngày kết thúc.");
        }

        var result = await systemReportService.GetSystemReportAsync(
            from,
            to,
            hospitalUuid,
            medicalServiceUuid,
            appointmentStatus,
            prescriptionStatus,
            groupBy,
            q,
            cancellationToken);

        return ApiResponse<SystemReportResponse>.RequestSuccess(
            result,
            "Lấy báo cáo tổng hợp hệ thống thành công.");
    }
}

