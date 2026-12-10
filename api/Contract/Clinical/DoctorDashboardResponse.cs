namespace api.Contract.Clinical;

public sealed class DoctorDashboardResponse
{
    public DoctorDashboardProfileDto Doctor { get; set; } = new();
    public DoctorDashboardPeriodDto Period { get; set; } = new();
    public DoctorDashboardCaseCountsDto CaseCounts { get; set; } = new();
    public DoctorDashboardStatisticsDto Statistics { get; set; } = new();
    public List<DoctorUpcomingCaseDto> UpcomingCases { get; set; } = [];
    public List<DoctorCaseAlertDto> Alerts { get; set; } = [];
    public List<DoctorScheduleRowDto> Schedule { get; set; } = [];
    public List<DoctorShiftItemDto> TodayShifts { get; set; } = [];
}

public sealed class DoctorDashboardProfileDto
{
    public string Uuid { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Specialty { get; set; } = string.Empty;
    public string DepartmentDisplay { get; set; } = string.Empty;
    public string HospitalName { get; set; } = string.Empty;
    public string Workplace { get; set; } = string.Empty;
}

public sealed class DoctorDashboardPeriodDto
{
    public string From { get; set; } = string.Empty;
    public string To { get; set; } = string.Empty;
}

public sealed class DoctorDashboardCaseCountsDto
{
    public int Total { get; set; }
    public int Waiting { get; set; }
    public int PendingCount { get; set; }
    public int ApprovedCount { get; set; }
    public int CheckedInCount { get; set; }
    public int UnconfirmedCount { get; set; }
    public int InProgress { get; set; }
    public int Done { get; set; }
    public int Cancelled { get; set; }
}

public sealed class DoctorDashboardStatisticsDto
{
    public int PatientsReceived { get; set; }
    public int TotalReceivedCases { get; set; }
    public int PrescriptionsIssued { get; set; }
    public int UnpaidPrescriptions { get; set; }
    public int PaidPrescriptions { get; set; }
    public int CancelledPrescriptions { get; set; }
    public int ServicesOrdered { get; set; }
    public int CompletedServices { get; set; }
    public int InProgressServices { get; set; }
}

public sealed class DoctorUpcomingCaseDto
{
    public string Uuid { get; set; } = string.Empty;
    public string PatientName { get; set; } = string.Empty;
    public string MedicalCode { get; set; } = string.Empty;
    public string PatientPhone { get; set; } = string.Empty;
    public DateTime AppointmentAt { get; set; }
    public string RoomName { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string Note { get; set; } = string.Empty;
    public int MinutesUntilStart { get; set; }
}

public sealed class DoctorCaseAlertDto
{
    public string AppointmentUuid { get; set; } = string.Empty;
    public string PatientName { get; set; } = string.Empty;
    public string MedicalCode { get; set; } = string.Empty;
    public DateTime AppointmentAt { get; set; }
    public string RoomName { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string AlertType { get; set; } = string.Empty; // Delayed | MissingInfo | Both
    public string Severity { get; set; } = "medium"; // high | medium
    public int DelayMinutes { get; set; }
    public List<string> MissingFields { get; set; } = [];
    public string Message { get; set; } = string.Empty;
}

public sealed class DoctorScheduleRowDto
{
    public string Uuid { get; set; } = string.Empty;
    public string PatientName { get; set; } = string.Empty;
    public string MedicalCode { get; set; } = string.Empty;
    public string PatientPhone { get; set; } = string.Empty;
    public string Gender { get; set; } = string.Empty;
    public DateTime AppointmentAt { get; set; }
    public string RoomName { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string Note { get; set; } = string.Empty;
    public string DoctorNote { get; set; } = string.Empty;
    public int ServicesCount { get; set; }
    public bool HasPrescription { get; set; }
    public string AlertType { get; set; } = string.Empty;
}

public sealed class DoctorShiftItemDto
{
    public string RoomName { get; set; } = string.Empty;
    public int DayOfWeek { get; set; }
    public string StartTime { get; set; } = string.Empty;
    public string EndTime { get; set; } = string.Empty;
}

