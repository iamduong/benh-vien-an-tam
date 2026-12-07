using System.ComponentModel.DataAnnotations;

namespace api.Contract.Auth;

public sealed class ForgotPasswordRequest
{
    [Required(ErrorMessage = "Số điện thoại hoặc email là bắt buộc.")]
    public string Identifier { get; init; } = string.Empty;
}
