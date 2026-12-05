using System.ComponentModel.DataAnnotations;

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

    public Guid? DepartmentUuid { get; init; }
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
