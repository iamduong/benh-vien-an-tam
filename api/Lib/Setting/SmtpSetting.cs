namespace api.Lib.Setting;

public sealed class SmtpSetting
{
    public string Host { get; set; } = string.Empty;
    public string Port { get; set; } = string.Empty;
    public string Username { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string FromEmail { get; set; } = string.Empty;
    public string FromName { get; set; } = string.Empty;
    public string EnableSsl { get; set; } = string.Empty;
    public string ManagementUrl { get; set; } = string.Empty;
    public string PatientUrl { get; set; } = string.Empty;
}
