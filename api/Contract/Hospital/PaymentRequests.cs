namespace api.Contract.Hospital;

public sealed class PaymentEndpointResponse
{
    public Guid TransactionUuid { get; init; }
    public string Code { get; init; } = string.Empty;
    public int Amount { get; init; }
    public string? Endpoint { get; init; }
    public string Method { get; init; } = string.Empty;
}
