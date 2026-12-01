using api.Model.Enum;

namespace api.Contract.Hospital;

public sealed class UpdateBranchAppointmentRequest
{
    public string? PatientName { get; init; }

    public string? PatientPhone { get; init; }

    public Gender? Gender { get; init; }

    public DateTime? PatientBirthdate { get; init; }

    public string? MedicalCode { get; init; }

    public string? Note { get; init; }

    public DateTime? AppointmentDate { get; init; }

    public Guid? RoomUuid { get; init; }
}
