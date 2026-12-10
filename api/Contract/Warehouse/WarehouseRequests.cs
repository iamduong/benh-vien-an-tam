using System.ComponentModel.DataAnnotations;
using api.Model.Enum;

namespace api.Contract.Warehouse;

public sealed class ProviderRequest
{
    [Required, StringLength(200, MinimumLength = 2)] public string Name { get; init; } = string.Empty;
    [Required, StringLength(500, MinimumLength = 5)] public string Address { get; init; } = string.Empty;
    [Required, RegularExpression(@"^\d{10,16}$", ErrorMessage = "Số điện thoại phải gồm từ 10 đến 16 chữ số.")] public string Hotline { get; init; } = string.Empty;
    public ProviderStatus Status { get; init; } = ProviderStatus.Active;
}

public sealed class StockTicketDetailRequest
{
    public Guid MedicineUuid { get; init; }
    [Range(1, int.MaxValue)] public int Quantity { get; init; }
    [Range(0, int.MaxValue)] public int Price { get; init; }
}

public sealed class CreateImportTicketRequest
{
    public Guid ProviderUuid { get; init; }
    [StringLength(1000)] public string Note { get; init; } = string.Empty;
    [MinLength(1)] public IReadOnlyList<StockTicketDetailRequest> Details { get; init; } = [];
}

public sealed class CreateExportTicketRequest
{
    [StringLength(1000)] public string Note { get; init; } = string.Empty;
    [MinLength(1)] public IReadOnlyList<StockTicketDetailRequest> Details { get; init; } = [];
}

public enum WarehouseReportTicketType
{
    Import,
    Export
}

public enum WarehouseReportTicketStatus
{
    Pending,
    Confirmed,
    Cancelled,
    Rejected
}

public enum WarehouseReportExportFormat
{
    Xlsx,
    Pdf
}

public class WarehouseStockReportQuery : IValidatableObject
{
    [Required] public DateOnly? From { get; init; }
    [Required] public DateOnly? To { get; init; }

    public Guid? MedicineUuid { get; init; }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (From > To)
        {
            yield return new ValidationResult(
                "Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.", [nameof(From), nameof(To)]);
        }
    }
}

public sealed class WarehouseMovementReportQuery : WarehouseStockReportQuery
{
    public Guid? ProviderUuid { get; init; }
    public WarehouseReportTicketStatus? Status { get; init; }
    public WarehouseReportTicketType? Type { get; init; }
}
