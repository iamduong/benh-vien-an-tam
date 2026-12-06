using api.Model.Enum;

namespace api.Contract.Prescription;

public class PagedResponse<T>
{
    public IEnumerable<T> Items { get; set; } = new List<T>();
    public int TotalItems { get; set; }
    public int Page { get; set; }
    public int PageSize { get; set; }
    public int TotalPages => PageSize > 0 ? (int)Math.Ceiling((double)TotalItems / PageSize) : 1;
}

public class PrescriptionQuery
{
    public string? Search { get; set; }
    public DateOnly? FromDate { get; set; }
    public DateOnly? ToDate { get; set; }
    public PrescriptionStatus? Status { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 10;
}

public class PrescriptionMetricsResponse
{
    public int MonthlyCount { get; set; }
    public int MonthlyDiffFromLastMonth { get; set; }
    public int UnpaidCount { get; set; }
    public int PaidCount { get; set; }
    public int CancelledCount { get; set; }
}

public class PrescriptionListResponse
{
    public Guid Uuid { get; set; }
    public string RxCode { get; set; } = null!;
    public string PatientName { get; set; } = null!;
    public string PatientMedicalCode { get; set; } = null!;
    public string? InsuranceCode { get; set; }
    public string Note { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public int MedicineCount { get; set; }
    public int TotalQuantity { get; set; }
    public int TotalAmount { get; set; }
    public string Status { get; set; } = null!;
}

public class PrescriptionDetailResponse
{
    public Guid Uuid { get; set; }
    public string RxCode { get; set; } = null!;
    public DateTime CreatedAt { get; set; }
    public string Status { get; set; } = null!;
    public string Note { get; set; } = null!;

    public PatientInfo Patient { get; set; } = null!;
    public PrescriptionAppointmentInfoResponse? Appointment { get; set; }
    public List<PrescriptionDetailItemResponse> Details { get; set; } = new();
}

public class PrescriptionAppointmentInfoResponse
{
    public Guid Uuid { get; set; }
    public string? Code { get; set; }
    public string? Type { get; set; }
    public string? Time { get; set; }
    public string? RoomName { get; set; }
    public string DoctorNote { get; set; } = string.Empty;
}

public class PatientInfo
{
    public Guid Uuid { get; set; }
    public string PatientCode { get; set; } = string.Empty;
    public string MedicalCode { get; set; } = null!;
    public string? InsuranceCode { get; set; }
    public string Name { get; set; } = null!;
    public string Gender { get; set; } = null!;
    public string Birthdate { get; set; } = null!; // Trả về dạng chuỗi định dạng sẵn
    public string Email { get; set; } = null!;
}

public class PrescriptionDetailItemResponse
{
    public Guid MedicineUuid { get; set; }
    public string MedicineName { get; set; } = null!;
    public string Unit { get; set; } = null!;
    public int Quantity { get; set; }
    public int QuantityPerDose { get; set; }
    public int DosesPerDay { get; set; }
    public int Duration { get; set; }
    public int Price { get; set; }
    public bool IsExternal { get; set; }
    public bool IsInsured { get; set; }
    public float InsuranceCap { get; set; }
    public string Note { get; set; } = null!;
}

public class CancelPrescriptionRequest
{
    public string Reason { get; set; } = null!;
}
