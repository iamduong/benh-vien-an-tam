using System.ComponentModel.DataAnnotations;

namespace api.Contract.Reception;

public sealed class ReceptionAppointmentResponse
{
    public Guid Uuid { get; init; }
    public string Code { get; init; } = string.Empty;
    public string PatientName { get; init; } = string.Empty;
    public string MedicalCode { get; init; } = string.Empty;
    public string Phone { get; init; } = string.Empty;
    public string Gender { get; init; } = string.Empty;
    public DateTime AppointmentDate { get; init; }
    public string Status { get; init; } = string.Empty;
    public Guid? DoctorUuid { get; init; }
    public string? DoctorName { get; init; }
    public Guid? RoomUuid { get; init; }
    public string? RoomName { get; init; }
    public string Note { get; init; } = string.Empty;
}

public sealed class ReceptionRoomOptionResponse
{
    public Guid Uuid { get; init; }
    public string Name { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public int WaitingCount { get; init; }
    public int SlotLoadCount { get; init; }
    public bool IsDoctorScheduled { get; init; }
    public List<string> ScheduledDoctorNames { get; init; } = [];
    public List<ReceptionScheduledDoctorResponse> ScheduledDoctors { get; init; } = [];
    public bool IsRecommended { get; init; }
    public bool CanSelect { get; init; }
    public string? UnavailableReason { get; init; }
}

public sealed class ReceptionScheduledDoctorResponse
{
    public Guid Uuid { get; init; }
    public string Name { get; init; } = string.Empty;
}

public sealed class ReceptionRoutingResponse
{
    public ReceptionAppointmentResponse Appointment { get; init; } = new();
    public List<ReceptionRoomOptionResponse> Rooms { get; init; } = [];
    public Guid? RecommendedRoomUuid { get; init; }
    public string Recommendation { get; init; } = string.Empty;
}

public sealed class ReceptionCheckInRequest
{
    [Required]
    public Guid RoomUuid { get; init; }
}

public sealed class ReceptionOverviewSummaryResponse
{
    public int TotalAppointments { get; init; }
    public int PendingCount { get; init; }
    public int UnconfirmedCount { get; init; }
    public int ApprovedCount { get; init; }
    public int CheckedInCount { get; init; }
    public int InProgressCount { get; init; }
    public int DoneCount { get; init; }
    public int CancelledCount { get; init; }
    public int WalkInCount { get; init; }
    public int LongWaitCount { get; init; }
}

public sealed class ReceptionOverviewAppointmentResponse
{
    public Guid Uuid { get; init; }
    public string Code { get; init; } = string.Empty;
    public string PatientName { get; init; } = string.Empty;
    public string MedicalCode { get; init; } = string.Empty;
    public string Phone { get; init; } = string.Empty;
    public string Gender { get; init; } = string.Empty;
    public DateTime AppointmentDate { get; init; }
    public string TimeSlotLabel { get; init; } = string.Empty;
    public string Type { get; init; } = string.Empty;
    public string TargetName { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public Guid? DoctorUuid { get; init; }
    public string? DoctorName { get; init; }
    public Guid? RoomUuid { get; init; }
    public string? RoomName { get; init; }
    public string Note { get; init; } = string.Empty;
    public bool IsWalkIn { get; init; }
    public int WaitMinutes { get; init; }
    public bool IsLongWait { get; init; }
    public DateTime CreatedAt { get; init; }
    public DateTime UpdatedAt { get; init; }
}

public sealed class ReceptionRoomDoctorResponse
{
    public Guid DoctorUuid { get; init; }
    public string DoctorName { get; init; } = string.Empty;
    public string Specialty { get; init; } = string.Empty;
    public string ShiftLabel { get; init; } = string.Empty;
    public bool IsOnDutyNow { get; init; }
}

public sealed class ReceptionRoomStatusResponse
{
    public Guid Uuid { get; init; }
    public string Name { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public int WaitingCount { get; init; }
    public int InProgressCount { get; init; }
    public int DoneCount { get; init; }
    public bool IsOverloaded { get; init; }
    public string LoadStatus { get; init; } = "Normal";
    public List<ReceptionRoomDoctorResponse> ScheduledDoctors { get; init; } = [];
}

public sealed class ReceptionWorkingDoctorResponse
{
    public Guid DoctorUuid { get; init; }
    public string DoctorName { get; init; } = string.Empty;
    public string Specialty { get; init; } = string.Empty;
    public string DepartmentDisplay { get; init; } = string.Empty;
    public List<string> ShiftLabels { get; init; } = [];
    public Guid? CurrentRoomUuid { get; init; }
    public string? CurrentRoomName { get; init; }
    public bool IsOnDutyNow { get; init; }
    public int WaitingCount { get; init; }
    public int InProgressCount { get; init; }
    public int DoneCount { get; init; }
    public int TotalTodayCount { get; init; }
    public string WorkState { get; init; } = "Scheduled";
}

public sealed class ReceptionWarningResponse
{
    public string Type { get; init; } = string.Empty;
    public string Severity { get; init; } = "medium";
    public string Title { get; init; } = string.Empty;
    public string Message { get; init; } = string.Empty;
    public int Count { get; init; }
    public string? TargetTab { get; init; }
}

public sealed class ReceptionOverviewResponse
{
    public Guid HospitalUuid { get; init; }
    public string HospitalName { get; init; } = string.Empty;
    public string Date { get; init; } = string.Empty;
    public bool IsToday { get; init; }
    public string CurrentShiftLabel { get; init; } = string.Empty;
    public int LongWaitThresholdMinutes { get; init; }
    public int RoomOverloadWaitingThreshold { get; init; }
    public DateTime GeneratedAt { get; init; }
    public ReceptionOverviewSummaryResponse Summary { get; init; } = new();
    public List<ReceptionOverviewAppointmentResponse> Appointments { get; init; } = [];
    public List<ReceptionRoomStatusResponse> Rooms { get; init; } = [];
    public List<ReceptionWorkingDoctorResponse> WorkingDoctors { get; init; } = [];
    public List<ReceptionWarningResponse> Warnings { get; init; } = [];
}
