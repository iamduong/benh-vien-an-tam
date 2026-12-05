using api.Contract.Hospital;
using api.Model;
using api.Model.Enum;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

using api.Service;
namespace api.Controller;

[ApiController]
[Authorize]
[Route("api/hospitals/{hospitalUuid:guid}/appointments")]
public sealed class HospitalAppointmentsController(HospitalAppointmentsService service) : ControllerBase
{
    private HospitalAppointmentsService Service
    {
        get
        {
            service.ControllerContext = ControllerContext;
            return service;
        }
    }

    [HttpGet]
    public async Task<IActionResult> GetAppointments(
        Guid hospitalUuid,
        [FromQuery] DateOnly? from = null,
        [FromQuery] DateOnly? to = null,
        [FromQuery] AppointmentStatus? status = null,
        [FromQuery] string? search = null,
        [FromQuery] string? type = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 100,
        CancellationToken cancellationToken = default) => await Service.GetAppointments(hospitalUuid, from, to, status, search, type, page, pageSize, cancellationToken);
    [HttpPost]
    public async Task<IActionResult> CreateAppointment(
        Guid hospitalUuid,
        CreateBranchAppointmentRequest request,
        CancellationToken cancellationToken = default) => await Service.CreateAppointment(hospitalUuid, request, cancellationToken);
    [HttpPut("{appointmentUuid:guid}/status")]
    public async Task<IActionResult> UpdateStatus(
        Guid hospitalUuid,
        Guid appointmentUuid,
        BranchAppointmentStatusRequest request,
        CancellationToken cancellationToken = default) => await Service.UpdateStatus(hospitalUuid, appointmentUuid, request, cancellationToken);
}
