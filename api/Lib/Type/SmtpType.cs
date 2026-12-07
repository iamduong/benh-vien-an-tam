namespace api.Lib.Type;

public static class SmtpType
{
    public sealed record NewPasswordEmail(
        string Email,
        string Name,
        string Password,
        string LoginUrl,
        string PortalName);
}
