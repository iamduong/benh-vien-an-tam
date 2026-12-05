using System.ComponentModel.DataAnnotations;
using api.Model.Enum;

namespace api.Contract.Hospital;

public class UpdateHospitalStaffRequest
{
    [Required, RegularExpression(@"^(?:\+84|0)(?:3|5|7|8|9)[0-9]{8}$")]
    public string Phone { get; init; } = string.Empty;

    [Required]
    public Guid RoleUuid { get; init; }

    [StringLength(100, MinimumLength = 2)]
    public string? Name { get; init; }

    [StringLength(100, MinimumLength = 2)]
    public string? Specialty { get; init; }

    [StringLength(500)]
    public string? Avatar { get; init; }

    [StringLength(200)]
    public string? Slug { get; init; }

    [StringLength(4000)]
    public string? Introduction { get; init; }

    [StringLength(6000)]
    public string? Expertise { get; init; }

    [StringLength(300)]
    public string? Workplace { get; init; }

    [StringLength(50)]
    public string? MedicalCode { get; init; }

    public bool? IsFeatured { get; init; }

    public Guid? DepartmentUuid { get; init; }

    [EmailAddress, StringLength(254)]
    public string? Email { get; init; }

    [EnumDataType(typeof(Gender))]
    public Gender? Gender { get; init; }

    public DateOnly? Birthdate { get; init; }
}

public sealed class CreateHospitalStaffRequest : UpdateHospitalStaffRequest
{
    [Required, StringLength(128, MinimumLength = 8)]
    public string Password { get; init; } = string.Empty;
}

public sealed class ResetHospitalStaffPasswordRequest
{
    [Required, StringLength(128, MinimumLength = 8)]
    public string Password { get; init; } = string.Empty;
}
