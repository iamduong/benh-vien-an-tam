namespace api.Contract.BranchOperations;

public sealed record BranchWarning(string Type, string Severity, string Message);
public sealed record BranchServiceUsage(string Name, int UsageCount, long Revenue);
public sealed record BranchDoctorPerformance(string Name, int TotalAppointments, int CompletedAppointments, long Revenue, double CompletionRate);
public sealed record BranchRoomStatusSummary(int Available, int Occupied, int Maintenance, int Disabled);
public sealed record BranchInventorySummary(int MedicineCount, int LowStockCount, int OutOfStockCount, long InventoryValue);

public sealed record BranchOverviewResponse(
    Guid HospitalUuid,
    string HospitalName,
    int TotalAppointments,
    int PatientCount,
    int CompletedAppointments,
    int CancelledAppointments,
    int CheckedInAppointments,
    long Revenue,
    IReadOnlyList<BranchServiceUsage> TopServices,
    IReadOnlyList<BranchDoctorPerformance> DoctorPerformance,
    BranchRoomStatusSummary Rooms,
    int ActiveStaffCount,
    int DoctorCount,
    BranchInventorySummary Inventory,
    IReadOnlyList<BranchWarning> Warnings);

public sealed record BranchRevenuePoint(string Period, long AppointmentRevenue, long PrescriptionRevenue, long TotalRevenue);
public sealed record BranchStatusCount(string Status, int Count);
public sealed record BranchPaymentSource(string Source, int Count, long Revenue);
public sealed record BranchPatientReport(int NewPatients, int ReturningPatients, int VisitCount, int UniquePatients);
public sealed record BranchStaffReport(int ActiveStaffCount, int DoctorCount, int WorkingAccountsCount);

public sealed record BranchReportResponse(
    DateOnly From,
    DateOnly To,
    long AppointmentRevenue,
    long PrescriptionRevenue,
    long TotalRevenue,
    IReadOnlyList<BranchRevenuePoint> DailyRevenue,
    IReadOnlyList<BranchRevenuePoint> MonthlyRevenue,
    IReadOnlyList<BranchServiceUsage> ServiceRevenue,
    IReadOnlyList<BranchDoctorPerformance> DoctorPerformance,
    IReadOnlyList<BranchPaymentSource> PaymentSources,
    IReadOnlyList<BranchStatusCount> AppointmentStatuses,
    BranchPatientReport Patients,
    BranchStaffReport Staff,
    BranchRoomStatusSummary Rooms,
    BranchInventorySummary Inventory);
