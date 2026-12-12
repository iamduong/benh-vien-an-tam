using System.ComponentModel.DataAnnotations;
using api.Model.Enum;

namespace api.Model;

public sealed class PaymentTransaction
{
    [Key]
    public Guid Uuid { get; set; }
    public Guid? AppointmentUuid { get; set; }
    public Guid? PrescriptionUuid { get; set; }
    public PaymentMethod Method { get; set; }
    public PaymentTransactionPurpose Purpose { get; set; } = PaymentTransactionPurpose.Service;
    public PaymentTransactionStatus Status { get; set; } = PaymentTransactionStatus.Pending;
    public int Amount { get; set; }
    public string Code { get; set; } = string.Empty;
    public string? ReferenceCode { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? PaidAt { get; set; }
}
