using api.Contract.BranchOperations;
using api.Contract;
using api.Lib;
using api.Service;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace api.Controller;

[ApiController]
[Authorize]
[Route("api/admin/branch-operations")]
public sealed class BranchOperationsController(BranchOperationsService service) : ControllerBase
{
    [HttpGet("overview")]
    public async Task<IActionResult> Overview(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirst("uuid")?.Value, out var accountUuid))
            return ApiResponse<BranchOverviewResponse>.Unauthorized("Phiên đăng nhập không hợp lệ.");
        var hospitalUuid = User.GetHospitalUuid();
        if (!hospitalUuid.HasValue)
            return ApiResponse<BranchOverviewResponse>.Forbidden("Tài khoản không thuộc chi nhánh nào.");
        if (!await service.CanReadAsync(accountUuid, hospitalUuid.Value, "tong-quan-chi-nhanh", cancellationToken))
            return ApiResponse<BranchOverviewResponse>.Forbidden("Bạn không có quyền xem tổng quan chi nhánh.");

        var result = await service.GetOverviewAsync(hospitalUuid.Value, cancellationToken);
        return result is null
            ? ApiResponse<BranchOverviewResponse>.NotFound("Không tìm thấy chi nhánh.")
            : ApiResponse<BranchOverviewResponse>.RequestSuccess(result, "Lấy tổng quan chi nhánh thành công.");
    }

    [HttpGet("reports")]
    public async Task<IActionResult> Reports(
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirst("uuid")?.Value, out var accountUuid))
            return ApiResponse<BranchReportResponse>.Unauthorized("Phiên đăng nhập không hợp lệ.");
        var hospitalUuid = User.GetHospitalUuid();
        if (!hospitalUuid.HasValue)
            return ApiResponse<BranchReportResponse>.Forbidden("Tài khoản không thuộc chi nhánh nào.");
        if (!await service.CanReadAsync(accountUuid, hospitalUuid.Value, "bao-cao-chi-nhanh", cancellationToken))
            return ApiResponse<BranchReportResponse>.Forbidden("Bạn không có quyền xem báo cáo chi nhánh.");

        var today = DateOnly.FromDateTime(DateTime.UtcNow.AddHours(7));
        var fromDate = from ?? new DateOnly(today.Year, today.Month, 1);
        var toDate = to ?? today;
        var result = await service.GetReportAsync(hospitalUuid.Value, fromDate, toDate, cancellationToken);
        return result is null
            ? ApiResponse<BranchReportResponse>.BadRequest(message: "Khoảng thời gian báo cáo không hợp lệ.")
            : ApiResponse<BranchReportResponse>.RequestSuccess(result, "Lấy báo cáo chi nhánh thành công.");
    }
}
