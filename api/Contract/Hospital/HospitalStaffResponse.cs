using api.Model.Enum;

namespace api.Contract.Hospital;

public sealed class HospitalStaffResponse
{
    public Guid AccountUuid { get; init; }
    public Guid? DoctorUuid { get; init; }
    public string? Avatar { get; init; }
    public string DisplayName { get; init; } = string.Empty;
    public bool HasStaffNameProfile { get; init; }
    public string? Email { get; init; }
    public string? Gender { get; init; }
    public DateOnly? Birthdate { get; init; }
    public string Phone { get; init; } = string.Empty;
    public Guid RoleUuid { get; init; }
    public string RoleName { get; init; } = string.Empty;
    public Guid? DepartmentUuid { get; init; }
    public string? DepartmentName { get; init; }
    public string? Specialty { get; init; }
    public string? Slug { get; init; }
    public string? Introduction { get; init; }
    public string? Expertise { get; init; }
    public string? Workplace { get; init; }
    public bool IsFeatured { get; init; }
    public string? MedicalCode { get; init; }
    public BaseStatus Status { get; init; }
    public DateTime CreatedAt { get; init; }
    public DateTime UpdatedAt { get; init; }
}
