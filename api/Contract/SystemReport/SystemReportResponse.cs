namespace api.Contract.SystemReport;

public sealed class SystemReportResponse
{
    public SystemReportFiltersDto Filters { get; set; } = new();
    public SystemReportFilterOptionsDto FilterOptions { get; set; } = new();
    public SystemReportSummaryDto Summary { get; set; } = new();
    public List<BranchReportRowDto> ByBranch { get; set; } = [];
    public List<ServiceReportRowDto> ByService { get; set; } = [];
    public List<TimeSeriesReportRowDto> ByTime { get; set; } = [];
    public SystemReportStatusBreakdownDto ByStatus { get; set; } = new();
    public SystemReportUsersAndRolesDto UsersAndRoles { get; set; } = new();
    public SystemReportAuditAndErrorsDto AuditAndErrors { get; set; } = new();
    public DateTime GeneratedAt { get; set; } = DateTime.UtcNow;
}

public sealed class SystemReportFiltersDto
{
    public string From { get; set; } = string.Empty;
    public string To { get; set; } = string.Empty;
    public string? HospitalUuid { get; set; }
    public string? MedicalServiceUuid { get; set; }
    public string? AppointmentStatus { get; set; }
    public string? PrescriptionStatus { get; set; }
    public string GroupBy { get; set; } = "day";
    public string Search { get; set; } = string.Empty;
}

public sealed class SystemReportFilterOptionsDto
{
    public List<FilterOptionDto> Hospitals { get; set; } = [];
    public List<FilterOptionDto> MedicalServices { get; set; } = [];
}

public sealed class FilterOptionDto
{
    public string Uuid { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
}

public sealed class SystemReportSummaryDto
{
    // Revenue
    public long TotalRevenue { get; set; }
    public long AppointmentRevenue { get; set; }
    public long PrescriptionRevenue { get; set; }
    public long UnpaidAmount { get; set; }
    public long ExpectedAppointmentTotal { get; set; }
    public int PaidAppointmentsCount { get; set; }
    public int UnpaidAppointmentsCount { get; set; }

    // Patients
    public int TotalPatients { get; set; }
    public int NewPatientsInPeriod { get; set; }
    public int ActivePatientsInPeriod { get; set; }

    // Appointments
    public int TotalAppointments { get; set; }
    public int PendingAppointments { get; set; }
    public int ApprovedAppointments { get; set; }
    public int CheckedInAppointments { get; set; }
    public int InProgressAppointments { get; set; }
    public int DoneAppointments { get; set; }
    public int CancelledAppointments { get; set; }
    public int UnconfirmedAppointments { get; set; }
    public double CompletionRate { get; set; }
    public double CancellationRate { get; set; }

    // Warehouse
    public int TotalInventoryItems { get; set; }
    public long TotalInventoryQuantity { get; set; }
    public long TotalInventoryValue { get; set; }
    public int LowStockCount { get; set; }
    public int OutOfStockCount { get; set; }
    public int ImportTicketsCount { get; set; }
    public long ConfirmedImportValue { get; set; }
    public int ExportTicketsCount { get; set; }
    public long ConfirmedExportValue { get; set; }
    public int PendingTicketsCount { get; set; }
    public int ActiveProvidersCount { get; set; }
}

public sealed class BranchReportRowDto
{
    public string HospitalUuid { get; set; } = string.Empty;
    public string HospitalName { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public int AppointmentCount { get; set; }
    public int DoneCount { get; set; }
    public int CancelledCount { get; set; }
    public int PatientCount { get; set; }
    public long AppointmentRevenue { get; set; }
    public long PrescriptionRevenue { get; set; }
    public long TotalRevenue { get; set; }
    public int InventorySkuCount { get; set; }
    public long InventoryValue { get; set; }
    public int LowOrOutStockCount { get; set; }
    public int StaffCount { get; set; }
}

public sealed class ServiceReportRowDto
{
    public string MedicalServiceUuid { get; set; } = string.Empty;
    public string ServiceName { get; set; } = string.Empty;
    public int UnitPrice { get; set; }
    public int UsageCount { get; set; }
    public int CompletedCount { get; set; }
    public int InProgressCount { get; set; }
    public long TotalRevenue { get; set; }
    public int HospitalCount { get; set; }
    public string Status { get; set; } = string.Empty;
}

public sealed class TimeSeriesReportRowDto
{
    public string PeriodKey { get; set; } = string.Empty;
    public string PeriodLabel { get; set; } = string.Empty;
    public int AppointmentCount { get; set; }
    public int DoneCount { get; set; }
    public int CancelledCount { get; set; }
    public int NewPatientsCount { get; set; }
    public long AppointmentRevenue { get; set; }
    public long PrescriptionRevenue { get; set; }
    public long TotalRevenue { get; set; }
    public long ImportValue { get; set; }
    public long ExportValue { get; set; }
}

public sealed class SystemReportStatusBreakdownDto
{
    public List<StatusCountRowDto> Appointments { get; set; } = [];
    public List<StatusCountRowDto> Prescriptions { get; set; } = [];
    public List<StatusCountRowDto> ImportTickets { get; set; } = [];
    public List<StatusCountRowDto> ExportTickets { get; set; } = [];
}

public sealed class StatusCountRowDto
{
    public string Status { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public int Count { get; set; }
    public long Amount { get; set; }
    public double Percentage { get; set; }
}

public sealed class SystemReportUsersAndRolesDto
{
    public int TotalAccounts { get; set; }
    public int ActiveAccounts { get; set; }
    public int InactiveAccounts { get; set; }
    public int DeletedAccounts { get; set; }
    public int PatientAccounts { get; set; }
    public int InternalAccounts { get; set; }
    public int TotalRoles { get; set; }
    public int ActiveRoles { get; set; }
    public int TotalPermissions { get; set; }
    public int TotalRolePermissionAssignments { get; set; }
    public List<RoleReportRowDto> RoleBreakdown { get; set; } = [];
    public List<SystemActivityLogDto> RecentActivities { get; set; } = [];
}

public sealed class RoleReportRowDto
{
    public string RoleUuid { get; set; } = string.Empty;
    public string RoleName { get; set; } = string.Empty;
    public string Scope { get; set; } = string.Empty;
    public bool IsDoctor { get; set; }
    public string Status { get; set; } = string.Empty;
    public int AccountCount { get; set; }
    public int PermissionCount { get; set; }
    public int ActionCount { get; set; }
    public string PermissionsSummary { get; set; } = string.Empty;
}

public sealed class SystemActivityLogDto
{
    public DateTime Timestamp { get; set; }
    public string Category { get; set; } = string.Empty;
    public string Action { get; set; } = string.Empty;
    public string Subject { get; set; } = string.Empty;
    public string HospitalName { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string Detail { get; set; } = string.Empty;
}

public sealed class SystemReportAuditAndErrorsDto
{
    public int TotalAuditLogs { get; set; }
    public int ApiErrorsCount { get; set; }
    public int PaymentErrorsCount { get; set; }
    public int SyncErrorsCount { get; set; }
    public List<SystemAuditErrorItemDto> Logs { get; set; } = [];
}

public sealed class SystemAuditErrorItemDto
{
    public string Id { get; set; } = string.Empty;
    public DateTime Timestamp { get; set; }
    public string Category { get; set; } = string.Empty; // Audit | ApiError | PaymentError | SyncError
    public string Severity { get; set; } = "info"; // info | warning | error
    public string Method { get; set; } = string.Empty;
    public string Path { get; set; } = string.Empty;
    public int StatusCode { get; set; }
    public long DurationMs { get; set; }
    public string Actor { get; set; } = string.Empty;
    public string HospitalName { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public string Source { get; set; } = string.Empty; // Runtime | DatabaseCheck
}

