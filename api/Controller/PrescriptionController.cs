using System.Security.Claims;
using api.Contract;
using api.Contract.Prescription;
using api.Service;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace api.Controller;

[ApiController]
[Route("api/v1/prescriptions")]
[Authorize]
public class PrescriptionsController : ControllerBase
{
    private readonly PrescriptionService _prescriptionService;

    public PrescriptionsController(PrescriptionService prescriptionService)
    {
        _prescriptionService = prescriptionService;
    }

    private async Task<Guid?> GetDoctorUuidAsync(CancellationToken cancellationToken)
    {
        var doctorClaim = User.FindFirst("doctorUuid")?.Value;
        if (Guid.TryParse(doctorClaim, out var explicitDoctorUuid))
        {
            return explicitDoctorUuid;
        }

        var accountClaim = User.FindFirst("uuid")?.Value ?? User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(accountClaim, out var accountUuid))
        {
            return null;
        }

        return await _prescriptionService.ResolveDoctorProfileUuidAsync(accountUuid, cancellationToken);
    }

    [HttpGet("metrics")]
    public async Task<IActionResult> GetMetrics([FromQuery] DateTime? date, CancellationToken cancellationToken)
    {
        var doctorUuid = await GetDoctorUuidAsync(cancellationToken);
        if (!doctorUuid.HasValue)
        {
            return ApiResponse<PrescriptionMetricsResponse>.Unauthorized("Không tìm thấy hồ sơ bác sĩ hợp lệ.");
        }

        var metrics = await _prescriptionService.GetMetricsAsync(doctorUuid.Value, date, cancellationToken);
        return ApiResponse<PrescriptionMetricsResponse>.RequestSuccess(metrics, "Lấy thống kê đơn thuốc thành công.");
    }

    [HttpGet]
    public async Task<IActionResult> GetList([FromQuery] PrescriptionQuery query, CancellationToken cancellationToken)
    {
        if (query.FromDate.HasValue && query.ToDate.HasValue && query.FromDate.Value > query.ToDate.Value)
        {
            return ApiResponse<PagedResponse<PrescriptionListResponse>>.BadRequest(
                null,
                "Từ ngày không được lớn hơn đến ngày.");
        }

        var doctorUuid = await GetDoctorUuidAsync(cancellationToken);
        if (!doctorUuid.HasValue)
        {
            return ApiResponse<PagedResponse<PrescriptionListResponse>>.Unauthorized("Không tìm thấy hồ sơ bác sĩ hợp lệ.");
        }

        var result = await _prescriptionService.GetListAsync(doctorUuid.Value, query, cancellationToken);
        return ApiResponse<PagedResponse<PrescriptionListResponse>>.RequestSuccess(result, "Lấy danh sách đơn thuốc thành công.");
    }

    [HttpGet("{uuid:guid}")]
    public async Task<IActionResult> GetDetail(Guid uuid, CancellationToken cancellationToken)
    {
        var detail = await _prescriptionService.GetDetailAsync(uuid, cancellationToken);
        if (detail == null)
        {
            return ApiResponse<PrescriptionDetailResponse>.NotFound("Không tìm thấy đơn thuốc.");
        }
        return ApiResponse<PrescriptionDetailResponse>.RequestSuccess(detail, "Lấy chi tiết đơn thuốc thành công.");
    }

    [HttpPost("{uuid:guid}/cancel")]
    public async Task<IActionResult> CancelPrescription(Guid uuid, [FromBody] CancelPrescriptionRequest request, CancellationToken cancellationToken)
    {
        var doctorUuid = await GetDoctorUuidAsync(cancellationToken);
        if (!doctorUuid.HasValue)
        {
            return ApiResponse<bool>.Unauthorized("Không tìm thấy hồ sơ bác sĩ hợp lệ.");
        }

        var isSuccess = await _prescriptionService.CancelAsync(uuid, doctorUuid.Value, request, cancellationToken);

        if (!isSuccess)
        {
            return ApiResponse<bool>.BadRequest(null, "Không thể hủy đơn thuốc. Đơn không tồn tại hoặc đã được thanh toán/hủy trước đó.");
        }

        return ApiResponse<bool>.RequestSuccess(true, "Đã hủy đơn thuốc thành công.");
    }
}
