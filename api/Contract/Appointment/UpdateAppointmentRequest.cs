using api.Model.Enum;
using System.ComponentModel.DataAnnotations;

namespace api.Contract.Appointment;

public sealed class UpdateAppointmentRequest
{
    [Required, StringLength(100, MinimumLength = 2)]
    public string PatientName { get; init; } = string.Empty;

    [Required, RegularExpression(@"^(?:\+84|0)(?:3|5|7|8|9)\d{8}$")]
    public string PatientPhone { get; init; } = string.Empty;

    public DateTime? PatientBirthdate { get; init; }

    public Gender Gender { get; init; }

    [Required, StringLength(4096, MinimumLength = 1)]
    public string MedicalCode { get; init; } = string.Empty;

    [StringLength(500)]
    public string Note { get; init; } = string.Empty;

    public DateTime AppointmentDate { get; init; }

    public Guid? TimeSlot { get; init; }

    public Guid? PatientUuid { get; init; }

    public Guid? DoctorUuid { get; init; }

    public Guid? RoomUuid { get; init; }

    public int? TotalPrice { get; init; }
}
