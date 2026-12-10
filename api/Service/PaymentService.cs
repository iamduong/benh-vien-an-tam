using api.Contract;
using api.Contract.Hospital;
using api.Lib;
using api.Lib.Type;
using api.Model.Enum;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

namespace api.Service;

[NonController]
public sealed class PaymentService(DBContext dbContext, Sepay sepay)
{
    public async Task<IActionResult> GetTransactions(
        ClaimsPrincipal user,
        string? search,
        PaymentTransactionStatus? status,
        PaymentMethod? method,
        DateOnly? from,
        DateOnly? to,
        string? type,
        CancellationToken cancellationToken)
    {
        if (!await dbContext.HasSystemPermission(
                user,
                PermissionAction.Read,
                cancellationToken,
                "nhat-ky-thanh-toan"))
            return new ForbidResult();

        var query =
            from transaction in dbContext.PaymentTransactions.AsNoTracking()
            join appointment in dbContext.Appointments.AsNoTracking()
                on transaction.AppointmentUuid equals (Guid?)appointment.Uuid into appointments
            from appointment in appointments.DefaultIfEmpty()
            join hospital in dbContext.Hospitals.AsNoTracking()
                on appointment.HospitalUuid equals (Guid?)hospital.Uuid into hospitals
            from hospital in hospitals.DefaultIfEmpty()
            select new { transaction, appointment, hospital };

        if (status.HasValue)
            query = query.Where(item => item.transaction.Status == status.Value);
        if (method.HasValue)
            query = query.Where(item => item.transaction.Method == method.Value);
        if (from.HasValue)
        {
            var fromUtc = from.Value.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            query = query.Where(item => item.transaction.CreatedAt >= fromUtc);
        }
        if (to.HasValue)
        {
            var toUtc = to.Value.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            query = query.Where(item => item.transaction.CreatedAt < toUtc);
        }
        if (string.Equals(type, "Appointment", StringComparison.OrdinalIgnoreCase))
            query = query.Where(item => item.transaction.AppointmentUuid.HasValue);
        if (string.Equals(type, "Prescription", StringComparison.OrdinalIgnoreCase))
            query = query.Where(item => item.transaction.PrescriptionUuid.HasValue);

        if (!string.IsNullOrWhiteSpace(search))
        {
            var keyword = search.Trim();
            query = query.Where(item =>
                item.transaction.Code.Contains(keyword) ||
                (item.transaction.ReferenceCode != null && item.transaction.ReferenceCode.Contains(keyword)) ||
                (item.appointment != null && item.appointment.PatientName.Contains(keyword)));
        }

        var transactions = await query
            .OrderByDescending(item => item.transaction.CreatedAt)
            .Take(500)
            .Select(item => new PaymentTransactionLogResponse
            {
                Uuid = item.transaction.Uuid,
                AppointmentUuid = item.transaction.AppointmentUuid,
                PrescriptionUuid = item.transaction.PrescriptionUuid,
                PatientName = item.appointment == null ? string.Empty : item.appointment.PatientName,
                HospitalName = item.hospital == null ? string.Empty : item.hospital.Name,
                Method = item.transaction.Method.ToString(),
                Status = item.transaction.Status.ToString(),
                Amount = item.transaction.Amount,
                Code = item.transaction.Code,
                ReferenceCode = item.transaction.ReferenceCode,
                CreatedAt = item.transaction.CreatedAt,
                PaidAt = item.transaction.PaidAt
            })
            .ToListAsync(cancellationToken);

        return new OkObjectResult(new
        {
            message = "Đã tải nhật ký thanh toán.",
            data = new
            {
                items = transactions,
                stats = new PaymentTransactionStatsResponse
                {
                    TotalCount = transactions.Count,
                    PaidCount = transactions.Count(item => item.Status == PaymentTransactionStatus.Paid.ToString()),
                    PendingCount = transactions.Count(item => item.Status == PaymentTransactionStatus.Pending.ToString()),
                    FailedCount = transactions.Count(item => item.Status == PaymentTransactionStatus.Failed.ToString()),
                    TotalAmount = transactions.Sum(item => (long)item.Amount),
                    PaidAmount = transactions.Where(item => item.Status == PaymentTransactionStatus.Paid.ToString()).Sum(item => (long)item.Amount),
                    PendingAmount = transactions.Where(item => item.Status == PaymentTransactionStatus.Pending.ToString()).Sum(item => (long)item.Amount),
                    CashAmount = transactions.Where(item => item.Method == PaymentMethod.Cash.ToString()).Sum(item => (long)item.Amount),
                    TransferAmount = transactions.Where(item => item.Method == PaymentMethod.Transfer.ToString()).Sum(item => (long)item.Amount)
                }
            }
        });
    }

    public async Task<IActionResult> GetStatus(
        Guid orderId,
        CancellationToken cancellationToken)
    {
        var transaction = await dbContext.PaymentTransactions
            .AsNoTracking()
            .SingleOrDefaultAsync(item => item.Uuid == orderId, cancellationToken);

        if (transaction is null)
            return new NotFoundObjectResult(new { message = "Không tìm thấy giao dịch." });

        return new OkObjectResult(new
        {
            message = "Đã kiểm tra trạng thái giao dịch.",
            data = new
            {
                status = transaction.Status.ToString(),
                isPaid = transaction.Status == PaymentTransactionStatus.Paid,
                referenceCode = transaction.ReferenceCode
            }
        });
    }

    public async Task<IActionResult> CheckEndpoint(
        SepayType.CheckEndpoint param,
        CancellationToken cancellationToken)
    {
        if (!sepay.CheckSignature(param))
        {
            var response = new SepayType.ResultEndpoint
            {
                IsValid = false,
                ErrorMessage = "Chữ ký không hợp lệ, vui lòng kiểm tra lại."
            };

            return ApiResponse<SepayType.ResultEndpoint>.BadRequest(response);
        }

        var transaction = await dbContext.PaymentTransactions.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Uuid == param.OrderId, cancellationToken);
        var code = param.OrderInfo.StartsWith("SEVQR", StringComparison.OrdinalIgnoreCase)
            ? param.OrderInfo[5..]
            : param.OrderInfo;

        if (transaction is null ||
            transaction.Amount != param.Amount ||
            !string.Equals(transaction.Code, code, StringComparison.OrdinalIgnoreCase))
        {
            return ApiResponse<SepayType.ResultEndpoint>.BadRequest(new SepayType.ResultEndpoint
            {
                IsValid = false,
                ErrorMessage = "Thông tin giao dịch không khớp."
            });
        }

        var payUrl = sepay.CreatePayUrl(param.Amount, param.OrderInfo);
        var result = new SepayType.ResultEndpoint
        {
            IsValid = true,
            OrderUuid = param.OrderId,
            Type = transaction.AppointmentUuid.HasValue ? "appointment" : "prescription",
            Amount = param.Amount,
            Content = param.OrderInfo,
            PayUrl = payUrl
        };

        return ApiResponse<SepayType.ResultEndpoint>.RequestSuccess(
            result,
            "Thông tin thanh toán hợp lệ.");
    }
}
