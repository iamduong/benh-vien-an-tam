using System.Net;
using System.Net.Mail;
using System.Text.Encodings.Web;
using api.Lib.Setting;
using api.Lib.Type;
using Microsoft.Extensions.Options;

namespace api.Lib;

public sealed class SMTP(IOptions<SmtpSetting> options)
{
    private readonly SmtpSetting _setting = options.Value;

    public async Task SendNewPasswordAsync(
        SmtpType.NewPasswordEmail email,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(_setting.Host) ||
            string.IsNullOrWhiteSpace(_setting.FromEmail))
        {
            throw new InvalidOperationException("Thiếu cấu hình SMTP.");
        }

        var port = int.TryParse(_setting.Port, out var parsedPort) ? parsedPort : 25;
        var enableSsl = bool.TryParse(_setting.EnableSsl, out var parsedEnableSsl)
            ? parsedEnableSsl
            : true;

        var displayName = string.IsNullOrWhiteSpace(_setting.FromName)
            ? "Bệnh viện An Tâm"
            : _setting.FromName;
        var loginUrl = HtmlEncoder.Default.Encode(email.LoginUrl);
        var portalName = HtmlEncoder.Default.Encode(email.PortalName);
        var name = HtmlEncoder.Default.Encode(email.Name);
        var password = HtmlEncoder.Default.Encode(email.Password);

        using var message = new MailMessage
        {
            From = new MailAddress(_setting.FromEmail, displayName),
            Subject = "Mật khẩu mới - Bệnh viện An Tâm",
            IsBodyHtml = true,
            Body = $"""
                    <p>Chào {name},</p>
                    <p>Mật khẩu mới của bạn đã được cập nhật thành: <strong>{password}</strong></p>
                    <p>Vui lòng sử dụng mật khẩu mới để đăng nhập vào {portalName} tại: <a href="{loginUrl}">{loginUrl}</a></p>
                    """
        };
        message.To.Add(email.Email);

        using var client = new SmtpClient(_setting.Host, port)
        {
            EnableSsl = enableSsl,
            DeliveryMethod = SmtpDeliveryMethod.Network
        };

        if (!string.IsNullOrWhiteSpace(_setting.Username))
        {
            client.Credentials = new NetworkCredential(
                _setting.Username,
                _setting.Password);
        }

        await client.SendMailAsync(message, cancellationToken);
    }
}
