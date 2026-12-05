using api.Contract.Hospital;
using api.Lib;
using api.Model;
using api.Model.Enum;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace api.Service;

[NonController]
public sealed class HospitalAppointmentsService(DBContext dbContext) : ControllerBase
{
    public async Task<IActionResult> GetAppointments(
        Guid hospitalUuid,
        DateOnly? from = null,
        DateOnly? to = null,
        AppointmentStatus? status = null,
        string? search = null,
        string? type = null,
        int page = 1,
        int pageSize = 100,
        CancellationToken cancellationToken = default)
    {
        if (!await dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Read, cancellationToken, "lich-hen-chi-nhanh")) return Forbid();
        if ((from.HasValue && to.HasValue && from > to) || type is not (null or "hospital" or "doctor" or "medical-service" or "walk-in"))
            return BadRequest(new { message = "Bộ lọc lịch hẹn không hợp lệ." });
        var canCreate = await dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Create, cancellationToken, "lich-hen-chi-nhanh");
        var canUpdate = await dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Update, cancellationToken, "lich-hen-chi-nhanh");
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var query = dbContext.Appointments
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null);
        if (from.HasValue)
        {
            var fromUtc = ToVietnamDayStartUtc(from.Value);
            query = query.Where(item => item.AppointmentDate >= fromUtc);
        }
        if (to.HasValue)
        {
            var toExclusiveUtc = ToVietnamDayStartUtc(to.Value.AddDays(1));
            query = query.Where(item => item.AppointmentDate < toExclusiveUtc);
        }
        if (status.HasValue)
            query = query.Where(item => item.Status == status.Value);

        var appointments = await query
            .OrderBy(item => item.AppointmentDate)
            .ThenBy(item => item.TimeSlot)
            .ToListAsync(cancellationToken);
        var items = await ToResponses(appointments, cancellationToken);
        if (type is not null)
            items = items.Where(item => type == "walk-in" ? item.IsWalkIn : !item.IsWalkIn && item.Type == type).ToList();
        var normalizedSearch = search?.Trim();
        if (!string.IsNullOrWhiteSpace(normalizedSearch))
        {
            var normalizedAppointmentCode = normalizedSearch
                .Replace("LH-", string.Empty, StringComparison.OrdinalIgnoreCase)
                .Replace("-", string.Empty, StringComparison.OrdinalIgnoreCase);
            items = items.Where(item =>
                item.PatientName.Contains(normalizedSearch, StringComparison.OrdinalIgnoreCase) ||
                item.MedicalCode.Contains(normalizedSearch, StringComparison.OrdinalIgnoreCase) ||
                (item.TargetName?.Contains(normalizedSearch, StringComparison.OrdinalIgnoreCase) ?? false) ||
                item.Uuid.ToString("N").Contains(normalizedAppointmentCode, StringComparison.OrdinalIgnoreCase) ||
                (item.DoctorName?.Contains(normalizedSearch, StringComparison.OrdinalIgnoreCase) ?? false) ||
                (item.RoomName?.Contains(normalizedSearch, StringComparison.OrdinalIgnoreCase) ?? false))
                .ToList();
        }

        var totalCount = items.Count;
        return Ok(new
        {
            message = "Fetched successfully",
            data = items.Skip((page - 1) * pageSize).Take(pageSize),
            canCreate,
            canUpdate,
            pagination = new
            {
                page,
                pageSize,
                totalCount,
                totalPages = (int)Math.Ceiling((double)totalCount / pageSize)
            }
        });
    }

    private static DateTime ToVietnamDayStartUtc(DateOnly date) =>
        new DateTimeOffset(date.ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(7)).UtcDateTime;

    public async Task<IActionResult> CreateAppointment(
        Guid hospitalUuid,
        CreateBranchAppointmentRequest request,
        CancellationToken cancellationToken = default)
    {
        if (!Enum.IsDefined(request.Gender))
            return BadRequest(new { message = "Appointment details are invalid", error = "INVALID_APPOINTMENT_REQUEST" });
        if (request.AppointmentDate == default)
            return BadRequest(new { message = "Appointment date is required", error = "INVALID_APPOINTMENT_REQUEST" });
        if (!await dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Create, cancellationToken, "lich-hen-chi-nhanh")) return Forbid();

        var hospitalExists = await dbContext.Hospitals.AnyAsync(
            item => item.Uuid == hospitalUuid && item.DeletedAt == null,
            cancellationToken);
        if (!hospitalExists)
            return NotFound(new { message = "Hospital not found", error = "Resource does not exist" });

        var timeSlot = await ResolveTimeSlot(hospitalUuid, request.AppointmentDate.ToUniversalTime(), cancellationToken);
        if (!timeSlot.HasValue)
            return BadRequest(new { message = "Giờ hẹn nằm ngoài giờ nhận khám của chi nhánh.", error = "OUTSIDE_BOOKING_HOURS" });

        var uuid = Guid.NewGuid();
        var now = DateTime.UtcNow;
        var appointment = new Appointment
        {
            Uuid = uuid,
            PatientName = request.PatientName.Trim(),
            PatientPhone = request.PatientPhone?.Trim() ?? string.Empty,
            Gender = request.Gender,
            MedicalCode = $"APT-{request.AppointmentDate:yyyyMMdd}-{uuid.ToString("N")[..8].ToUpperInvariant()}",
            Note = request.Note.Trim(),
            AppointmentDate = request.AppointmentDate.ToUniversalTime(),
            TimeSlot = timeSlot,
            Status = AppointmentStatus.Pending,
            PatientUuid = null,
            HospitalUuid = hospitalUuid,
            DoctorUuid = null,
            RoomUuid = null,
            TotalPrice = 0,
            IsPaid = false,
            CreatedAt = now,
            UpdatedAt = now
        };
        dbContext.Appointments.Add(appointment);
        await dbContext.SaveChangesAsync(cancellationToken);

        return StatusCode(StatusCodes.Status201Created, new
        {
            message = "Appointment created successfully",
            data = await ToResponse(appointment, cancellationToken)
        });
    }

    public async Task<IActionResult> UpdateStatus(
        Guid hospitalUuid,
        Guid appointmentUuid,
        BranchAppointmentStatusRequest request,
        CancellationToken cancellationToken = default)
    {
        if (!await dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Update, cancellationToken, "lich-hen-chi-nhanh")) return Forbid();
        if (request.Status is not (AppointmentStatus.Approved or AppointmentStatus.Unconfirmed))
            return BadRequest(new { message = "Requested appointment status is not supported" });
        var appointment = await FindAppointment(hospitalUuid, appointmentUuid, cancellationToken);
        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });
        if (appointment.Status != AppointmentStatus.Pending)
            return Conflict(new { message = "Appointment status transition is not allowed", error = "INVALID_APPOINTMENT_STATE" });

        appointment.Status = request.Status;
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Updated successfully", data = await ToResponse(appointment, cancellationToken) });
    }

    private async Task<Guid?> ResolveTimeSlot(
        Guid hospitalUuid,
        DateTime appointmentAt,
        CancellationToken cancellationToken)
    {
        var local = TimeZoneInfo.ConvertTimeFromUtc(
            DateTime.SpecifyKind(appointmentAt, DateTimeKind.Utc), GetVietnamTimeZone());
        var localTime = TimeOnly.FromDateTime(local);
        return await (
            from working in dbContext.TimeWorkings.AsNoTracking()
            join hospitalWorking in dbContext.HospitalWorkings.AsNoTracking()
                on working.Uuid equals hospitalWorking.WorkingUuid
            where hospitalWorking.HospitalUuid == hospitalUuid && working.DeletedAt == null &&
                working.Status == BaseStatus.Active && working.DayOfWeek == (int)local.DayOfWeek &&
                working.StartTime <= localTime && working.EndTime > localTime
            orderby working.StartTime
            select (Guid?)working.Uuid).FirstOrDefaultAsync(cancellationToken);
    }

    private static TimeZoneInfo GetVietnamTimeZone()
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById("Asia/Ho_Chi_Minh"); }
        catch (TimeZoneNotFoundException) { return TimeZoneInfo.FindSystemTimeZoneById("SE Asia Standard Time"); }
    }

    private async Task<Appointment?> FindAppointment(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CancellationToken cancellationToken)
    {
        return await dbContext.Appointments.FirstOrDefaultAsync(item =>
            item.Uuid == appointmentUuid &&
            item.HospitalUuid == hospitalUuid &&
            item.DeletedAt == null, cancellationToken);
    }

    private async Task<List<BranchAppointmentResponse>> ToResponses(
        List<Appointment> appointments,
        CancellationToken cancellationToken)
    {
        var result = new List<BranchAppointmentResponse>(appointments.Count);
        foreach (var appointment in appointments)
            result.Add(await ToResponse(appointment, cancellationToken));
        return result;
    }

    private async Task<BranchAppointmentResponse> ToResponse(
        Appointment appointment,
        CancellationToken cancellationToken)
    {
        var working = appointment.TimeSlot.HasValue
            ? await dbContext.TimeWorkings.FirstOrDefaultAsync(item =>
                item.Uuid == appointment.TimeSlot.Value, cancellationToken)
            : null;
        var doctor = appointment.DoctorUuid.HasValue
            ? await dbContext.DoctorProfiles.FirstOrDefaultAsync(item =>
                item.Uuid == appointment.DoctorUuid.Value, cancellationToken)
            : null;
        var room = appointment.RoomUuid.HasValue
            ? await dbContext.Rooms.FirstOrDefaultAsync(item =>
                item.Uuid == appointment.RoomUuid.Value, cancellationToken)
            : null;
        var patient = appointment.PatientUuid.HasValue
            ? await dbContext.PatientProfiles.AsNoTracking().FirstOrDefaultAsync(item =>
                item.Uuid == appointment.PatientUuid.Value, cancellationToken)
            : null;
        var account = patient?.AccountUuid is Guid accountUuid
            ? await dbContext.Accounts.AsNoTracking().FirstOrDefaultAsync(item =>
                item.Uuid == accountUuid && item.DeletedAt == null, cancellationToken)
            : null;
        var serviceDetails = await (
            from detail in dbContext.AppointmentMedicalServices
            join medicalService in dbContext.MedicalServices
                on detail.MedicalServiceUuid equals medicalService.Uuid into joined
            from medicalService in joined.DefaultIfEmpty()
            where detail.AppointmentUuid == appointment.Uuid
            select new BranchAppointmentServiceResponse
            {
                Uuid = detail.Uuid,
                MedicalServiceUuid = detail.MedicalServiceUuid,
                Name = medicalService == null ? "Dịch vụ" : medicalService.Name,
                Price = detail.Price,
                Description = detail.Description,
                Status = detail.Status.ToString()
            }).ToListAsync(cancellationToken);

        return new BranchAppointmentResponse
        {
            Uuid = appointment.Uuid,
            Type = serviceDetails.Count > 0 ? "medical-service" : appointment.DoctorUuid.HasValue ? "doctor" : "hospital",
            TargetName = serviceDetails.Count > 0 ? string.Join(", ", serviceDetails.Select(item => item.Name)) : doctor?.Name,
            PatientName = appointment.PatientName,
            PatientPhone = string.IsNullOrWhiteSpace(appointment.PatientPhone) ? account?.Phone ?? string.Empty : appointment.PatientPhone,
            PatientBirthdate = appointment.PatientBirthdate ?? patient?.Birthdate,
            Gender = appointment.Gender.ToString(),
            MedicalCode = appointment.MedicalCode,
            Note = appointment.Note,
            AppointmentDate = appointment.AppointmentDate,
            TimeSlot = appointment.TimeSlot,
            Time = working is null ? string.Empty : $"{working.StartTime:HH\\:mm} - {working.EndTime:HH\\:mm}",
            Status = appointment.Status.ToString(),
            PatientUuid = appointment.PatientUuid,
            HospitalUuid = appointment.HospitalUuid,
            DoctorUuid = appointment.DoctorUuid,
            DoctorName = doctor?.Name,
            RoomUuid = appointment.RoomUuid,
            RoomName = room?.Name,
            DoctorNote = appointment.DoctorNote,
            TotalPrice = appointment.TotalPrice,
            IsPaid = appointment.IsPaid,
            IsWalkIn = appointment.PatientUuid == null,
            CreatedAt = appointment.CreatedAt,
            UpdatedAt = appointment.UpdatedAt,
            Services = serviceDetails
        };
    }
}
