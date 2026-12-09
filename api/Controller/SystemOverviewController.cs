using System.Security.Claims;
using api.Contract;
using api.Contract.SystemOverview;
using api.Service;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace api.Controller;

[ApiController]
[Authorize]
[Route("api/admin/system-overview")]
public sealed class SystemOverviewController(SystemOverviewService service) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue("uuid"), out var accountUuid))
        {
            return ApiResponse<SystemOverviewResponse>.Unauthorized("Phiên đăng nhập không hợp lệ.");
        }

        if (!await service.CanReadAsync(accountUuid, cancellationToken))
        {
            return ApiResponse<SystemOverviewResponse>.Forbidden("Bạn không có quyền xem tổng quan hệ thống.");
        }

        var overview = await service.GetAsync(cancellationToken);
        return ApiResponse<SystemOverviewResponse>.RequestSuccess(overview, "Lấy tổng quan hệ thống thành công.");
    }
}
