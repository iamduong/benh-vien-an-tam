using api.Lib.Type;
using api.Model.Enum;
using api.Service;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace api.Controller;

[ApiController]
[Route("api/payment")]
public sealed class PaymentController(PaymentService service) : ControllerBase
{
    [HttpGet("status/{orderId:guid}")]
    public Task<IActionResult> GetStatus(
        Guid orderId,
        CancellationToken cancellationToken) =>
        service.GetStatus(orderId, cancellationToken);

    [AllowAnonymous]
    [HttpGet("deposit/{appointmentUuid:guid}")]
    public Task<IActionResult> CreateDepositEndpoint(
        Guid appointmentUuid,
        CancellationToken cancellationToken) =>
        service.CreateDepositEndpoint(appointmentUuid, cancellationToken);

    [HttpGet("transactions")]
    public Task<IActionResult> GetTransactions(
        [FromQuery] string? search,
        [FromQuery] PaymentTransactionStatus? status,
        [FromQuery] PaymentMethod? method,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] string? type,
        CancellationToken cancellationToken) =>
        service.GetTransactions(User, search, status, method, from, to, type, cancellationToken);

    [HttpGet("check-endpoint")]
    public Task<IActionResult> CheckEndpoint(
        [FromQuery] SepayType.CheckEndpoint param,
        CancellationToken cancellationToken) =>
        service.CheckEndpoint(param, cancellationToken);
}
