using api.Model.Enum;
using api.Lib.Type;
using api.Service;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace api.Controller;

[ApiController]
[Authorize]
[Route("api/hospitals/{hospitalUuid:guid}/payment")]
public sealed class HospitalPaymentController(HospitalPaymentService service) : ControllerBase
{
    private HospitalPaymentService Service
    {
        get
        {
            service.ControllerContext = ControllerContext;
            return service;
        }
    }

    [HttpGet("appointments")]
    public Task<IActionResult> GetAppointments(
        Guid hospitalUuid,
        [FromQuery] string? search,
        [FromQuery] string? room,
        [FromQuery] AppointmentStatus? status,
        [FromQuery] bool? isPaid,
        CancellationToken cancellationToken) =>
        Service.GetAppointments(hospitalUuid, search, room, status, isPaid, cancellationToken);

    [HttpGet("appointments/{appointmentUuid:guid}")]
    public Task<IActionResult> GetDetail(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CancellationToken cancellationToken) =>
        Service.GetDetail(hospitalUuid, appointmentUuid, cancellationToken);

    [HttpPost("appointments/{appointmentUuid:guid}/service-payment/cash")]
    public Task<IActionResult> CreateCashPayment(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CancellationToken cancellationToken) =>
        Service.CreateCashPayment(hospitalUuid, appointmentUuid, cancellationToken);

    [HttpPost("appointments/{appointmentUuid:guid}/service-payment/transfer")]
    public Task<IActionResult> CreateTransferPayment(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CancellationToken cancellationToken) =>
        Service.CreateTransferPayment(hospitalUuid, appointmentUuid, cancellationToken);

    [HttpPost("appointments/{appointmentUuid:guid}/prescription-payment/cash")]
    public Task<IActionResult> CreateCashPrescriptionPayment(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CancellationToken cancellationToken) =>
        Service.CreateCashPrescriptionPayment(hospitalUuid, appointmentUuid, cancellationToken);

    [HttpPost("appointments/{appointmentUuid:guid}/prescription-payment/transfer")]
    public Task<IActionResult> CreateTransferPrescriptionPayment(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CancellationToken cancellationToken) =>
        Service.CreateTransferPrescriptionPayment(hospitalUuid, appointmentUuid, cancellationToken);

    [AllowAnonymous]
    [HttpPost("/api/payment/sepay-notification")]
    public Task<IActionResult> ReceiveSepayNotification(
        SepayType.IPNResponse notification,
        CancellationToken cancellationToken) =>
        Service.ReceiveSepayNotification(notification, cancellationToken);
}
