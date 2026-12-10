using api.Lib.Type;

namespace api.Contract.Hospital;

public sealed class PaymentTransactionLogResponse
{
    public Guid Uuid { get; init; }
    public Guid? AppointmentUuid { get; init; }
    public Guid? PrescriptionUuid { get; init; }
    public string PatientName { get; init; } = string.Empty;
    public string HospitalName { get; init; } = string.Empty;
    public string Method { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public int Amount { get; init; }
    public string Code { get; init; } = string.Empty;
    public string? ReferenceCode { get; init; }
    public DateTime CreatedAt { get; init; }
    public DateTime? PaidAt { get; init; }
}

public sealed class PaymentTransactionStatsResponse
{
    public int TotalCount { get; init; }
    public int PaidCount { get; init; }
    public int PendingCount { get; init; }
    public int FailedCount { get; init; }
    public long TotalAmount { get; init; }
    public long PaidAmount { get; init; }
    public long PendingAmount { get; init; }
    public long CashAmount { get; init; }
    public long TransferAmount { get; init; }
}

public class PaymentAppointmentSummary
{
    public Guid Uuid { get; init; }
    public string PatientName { get; init; } = string.Empty;
    public string MedicalCode { get; init; } = string.Empty;
    public string? DoctorName { get; init; }
    public string RoomName { get; init; } = string.Empty;
    public DateTime AppointmentDate { get; init; }
    public string Status { get; init; } = string.Empty;
    public bool HasInsurance { get; init; }
    public int? BenefitLevel { get; init; }
    public decimal BenefitRate { get; init; }
    public int ServiceTotal { get; init; }
    public int PaidAmount { get; init; }
    public int PaymentAmount { get; init; }
    public int RoundedPaymentAmount { get; init; }
    public bool HasPrescription { get; init; }
    public int ServiceCount { get; init; }
    public int PrescriptionMedicineCount { get; init; }
    public string ServicePaymentStatus { get; init; } = "Unpaid";
    public string PrescriptionStatus { get; init; } = "None";
    public bool IsPaid { get; init; }
    public string PaymentStatus { get; init; } = "Unpaid";
}

public sealed class PaymentAppointmentDetail : PaymentAppointmentSummary
{
    public string RawMedicalCode { get; init; } = string.Empty;
    public IdentityInsurance? Insurance { get; init; }
    public string Note { get; init; } = string.Empty;
    public string DoctorNote { get; init; } = string.Empty;
    public List<PaymentServiceLine> Services { get; init; } = [];
    public PaymentPrescriptionDetail? Prescription { get; init; }
    public int ServiceInsuranceAmount { get; init; }
    public int ServicePatientAmount { get; init; }
}

public sealed class PaymentServiceLine
{
    public Guid Uuid { get; init; }
    public string Name { get; init; } = string.Empty;
    public string Description { get; init; } = string.Empty;
    public int Price { get; init; }
    public bool IsInsured { get; init; }
    public decimal ServiceMaxRate { get; init; }
    public decimal AppliedRate { get; init; }
    public int InsuranceAmount { get; init; }
    public int PatientAmount { get; init; }
    public string Status { get; init; } = string.Empty;
}

public sealed class PaymentPrescriptionDetail
{
    public Guid Uuid { get; init; }
    public string Status { get; init; } = string.Empty;
    public string Note { get; init; } = string.Empty;
    public List<PaymentMedicineLine> Medicines { get; init; } = [];
    public int GrossTotal { get; init; }
    public bool InsuranceCalculationPending { get; init; } = true;
}

public sealed class PaymentMedicineLine
{
    public Guid Uuid { get; init; }
    public string Name { get; init; } = string.Empty;
    public string Unit { get; init; } = string.Empty;
    public int Quantity { get; init; }
    public int QuantityPerDose { get; init; }
    public int DosesPerDay { get; init; }
    public int Duration { get; init; }
    public int Price { get; init; }
    public int GrossAmount { get; init; }
    public bool IsExternal { get; init; }
    public bool IsInsured { get; init; }
    public decimal MedicineMaxRate { get; init; }
    public string Note { get; init; } = string.Empty;
}
