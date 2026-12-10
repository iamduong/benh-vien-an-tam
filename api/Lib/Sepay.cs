using System.Security.Cryptography;
using System.Text;
using api.Lib.Setting;
using api.Lib.Type;
using Microsoft.Extensions.Options;

namespace api.Lib;

public sealed class Sepay(IOptions<SepaySetting> options)
{
    private readonly SepaySetting _setting = options.Value;

    /* 
    * @ Create Order Service
    - uuid: OrderUuid
    - code: the code used in order and stored in redis
    - value: cost to be paid
    - type: prescription or appointment
    */
    public SepayType.CreateEndpoint CreateEndpoint(Guid orderId, string code, int value)
    {
        string orderInfo = "SEVQR" + code;
        int amount = value;
        var signature = CreateSignature(orderId, amount, orderInfo);

        string endpoint = this._setting.PartnerUrl;
        endpoint +=
        "?orderId=" + orderId.ToString() +
        "&amount=" + value +
        "&orderInfo=" + orderInfo +
        "&signature=" + signature;

        return new SepayType.CreateEndpoint
        {
            Amount = value,
            Content = orderInfo,
            Endpoint = endpoint
        };
    }

    public bool CheckSignature(SepayType.CheckEndpoint param)
    {
        var expectedSignature = CreateSignature(param.OrderId, param.Amount, param.OrderInfo);

        if (param.Signature.Length != expectedSignature.Length)
        {
            return false;
        }

        return CryptographicOperations.FixedTimeEquals(
            Encoding.ASCII.GetBytes(param.Signature.ToLowerInvariant()),
            Encoding.ASCII.GetBytes(expectedSignature));
    }

    private string CreateSignature(Guid orderId, int amount, string orderInfo)
    {
        var rawSignature =
            "accessKey=" + this._setting.AccessKey +
            "&amount=" + amount +
            "&orderId=" + orderId +
            "&orderInfo=" + orderInfo +
            "&partnerCode=" + this._setting.PartnerCode;

        return getSignature(rawSignature, this._setting.SignKey);
    }

    public string CreatePayUrl(int amount, string sevqr)
    {
        string payUrl = this._setting.PAY_URL;
        Console.WriteLine("Base url: "+ payUrl);

        payUrl = payUrl.Replace(this._setting.AMOUNT_KEY, amount.ToString());
        payUrl = payUrl.Replace(this._setting.SEVQR_KEY, Uri.EscapeDataString(sevqr));
        
        Console.WriteLine("After formating: "+ payUrl);

        return payUrl;
    }

    private static string getSignature(string text, string key)
    {
        ASCIIEncoding encoding = new ASCIIEncoding();

        Byte[] textBytes = encoding.GetBytes(text);
        Byte[] keyBytes = encoding.GetBytes(key);

        Byte[] hashBytes;

        using (HMACSHA256 hash = new HMACSHA256(keyBytes)) hashBytes = hash.ComputeHash(textBytes);
        return BitConverter.ToString(hashBytes).Replace("-", "").ToLower();
    }
}
