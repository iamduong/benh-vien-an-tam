using System.ComponentModel.DataAnnotations;

namespace api.Contract.Auth;

public sealed class LoginRequest
{
    public string? Identifier { get; init; }
    public string? Phone { get; init; }

    [Required(ErrorMessage = "Mat khau la bat buoc.")]
    [StringLength(128, MinimumLength = 8, ErrorMessage = "Mat khau phai tu 8 den 128 ky tu.")]
    public string Password { get; init; } = string.Empty;
}
