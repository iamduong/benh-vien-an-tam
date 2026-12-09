namespace api.Contract.SystemOverview;

public sealed record SystemOverviewResponse(
    int BranchCount,
    int AccountCount,
    int DoctorCount,
    int PatientCount,
    int AppointmentCount,
    int MedicineCount,
    int DepartmentCount,
    int RoomCount,
    int MedicalServiceCount,
    long InventoryQuantity,
    long InventoryValue,
    long AppointmentRevenue,
    long PrescriptionRevenue,
    int PaymentCount,
    int ImportCount,
    int ExportCount,
    IReadOnlyList<SystemOverviewBranch> Branches)
{
    public long Revenue => AppointmentRevenue + PrescriptionRevenue;
    public int TransactionCount => PaymentCount + ImportCount + ExportCount;
}

public sealed record SystemOverviewBranch(
    Guid Uuid,
    string Name,
    int AccountCount,
    int DoctorCount,
    int PatientCount,
    int AppointmentCount,
    int MedicineCount,
    int DepartmentCount,
    int RoomCount,
    int MedicalServiceCount,
    long InventoryQuantity,
    long InventoryValue,
    long Revenue,
    int TransactionCount);
