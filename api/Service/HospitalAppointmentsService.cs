using api.Contract.Hospital;
using api.Lib;
using api.Model;
using api.Model.Enum;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Text.RegularExpressions;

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
        int page = 1,
        int pageSize = 100,
        CancellationToken cancellationToken = default)
    {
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
        var normalizedSearch = search?.Trim();
        if (!string.IsNullOrWhiteSpace(normalizedSearch))
        {
            var normalizedAppointmentCode = normalizedSearch
                .Replace("LH-", string.Empty, StringComparison.OrdinalIgnoreCase)
                .Replace("-", string.Empty, StringComparison.OrdinalIgnoreCase);
            items = items.Where(item =>
                item.PatientName.Contains(normalizedSearch, StringComparison.OrdinalIgnoreCase) ||
                item.MedicalCode.Contains(normalizedSearch, StringComparison.OrdinalIgnoreCase) ||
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
        var sessionHospitalUuid = User.GetHospitalUuid();
        if (!sessionHospitalUuid.HasValue)
            return Unauthorized(new { message = "The current account is not associated with a hospital" });
        hospitalUuid = sessionHospitalUuid.Value;

        var hospitalExists = await dbContext.Hospitals.AnyAsync(
            item => item.Uuid == hospitalUuid && item.DeletedAt == null,
            cancellationToken);
        if (!hospitalExists)
            return NotFound(new { message = "Hospital not found", error = "Resource does not exist" });

        var uuid = Guid.NewGuid();
        var now = DateTime.UtcNow;
        var appointment = new Appointment
        {
            Uuid = uuid,
            PatientName = request.PatientName.Trim(),
            Gender = request.Gender,
            MedicalCode = $"APT-{request.AppointmentDate:yyyyMMdd}-{uuid.ToString("N")[..8].ToUpperInvariant()}",
            Note = request.Note.Trim(),
            AppointmentDate = request.AppointmentDate,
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
        if (request.Status is not AppointmentStatus.Approved
            and not AppointmentStatus.Unconfirmed
            and not AppointmentStatus.Cancelled)
            return BadRequest(new { message = "Requested appointment status is not supported" });
        var appointment = await FindAppointment(hospitalUuid, appointmentUuid, cancellationToken);
        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });
        var validTransition = appointment.Status switch
        {
            AppointmentStatus.Pending => request.Status is AppointmentStatus.Approved
                or AppointmentStatus.Unconfirmed or AppointmentStatus.Cancelled,
            AppointmentStatus.Approved => request.Status is AppointmentStatus.Cancelled,
            _ => false
        };
        if (!validTransition)
            return Conflict(new { message = "Appointment status transition is not allowed", error = "INVALID_APPOINTMENT_STATE" });

        appointment.Status = request.Status;
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Updated successfully", data = await ToResponse(appointment, cancellationToken) });
    }

    public async Task<IActionResult> UpdateAppointment(
        Guid hospitalUuid,
        Guid appointmentUuid,
        UpdateBranchAppointmentRequest request,
        CancellationToken cancellationToken = default)
    {
        var appointment = await FindAppointment(hospitalUuid, appointmentUuid, cancellationToken);
        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });

        if (appointment.Status is not AppointmentStatus.Pending and not AppointmentStatus.Approved)
            return Conflict(new { message = "Chỉ lịch chờ duyệt hoặc đã xác nhận mới được chỉnh sửa.", error = "INVALID_APPOINTMENT_STATE" });
        if (!request.AppointmentDate.HasValue || request.AppointmentDate.Value <= DateTime.UtcNow)
            return BadRequest(new { message = "Vui lòng chọn giờ khám hợp lệ trong tương lai.", error = "INVALID_APPOINTMENT_REQUEST" });

        var appointmentAt = request.AppointmentDate.Value.ToUniversalTime();
        var timeSlot = await ResolveTimeSlot(hospitalUuid, appointmentAt, cancellationToken);
        if (!timeSlot.HasValue)
            return UnprocessableEntity(new { message = "Khung giờ không thuộc giờ làm việc của bệnh viện.", error = "OUTSIDE_BOOKING_HOURS" });
        if (!await IsSlotAvailable(appointment, appointmentAt, cancellationToken))
            return Conflict(new { message = "Khung giờ đã hết chỗ hoặc trùng lịch của người bệnh.", error = "SLOT_CONFLICT" });

        if (appointment.Status == AppointmentStatus.Pending)
        {
            var patientName = request.PatientName?.Trim() ?? string.Empty;
            var patientPhone = request.PatientPhone?.Trim() ?? string.Empty;
            if (patientName.Length is < 2 or > 100 || !Regex.IsMatch(patientPhone, @"^(?:\+84|0)\d{9,10}$"))
                return BadRequest(new { message = "Tên hoặc số điện thoại người bệnh không hợp lệ.", error = "INVALID_APPOINTMENT_REQUEST" });
            if (!request.Gender.HasValue || !Enum.IsDefined(request.Gender.Value))
                return BadRequest(new { message = "Giới tính không hợp lệ.", error = "INVALID_APPOINTMENT_REQUEST" });
            if (!request.PatientBirthdate.HasValue || request.PatientBirthdate.Value.Date >= DateTime.UtcNow.Date)
                return BadRequest(new { message = "Ngày sinh phải trước ngày hiện tại.", error = "INVALID_APPOINTMENT_REQUEST" });
            if ((request.Note?.Length ?? 0) > 1000 || (request.MedicalCode?.Length ?? 0) > 4096)
                return BadRequest(new { message = "Ghi chú hoặc mã bảo hiểm vượt quá độ dài cho phép.", error = "INVALID_APPOINTMENT_REQUEST" });

            appointment.PatientName = patientName;
            appointment.PatientPhone = patientPhone;
            appointment.PatientBirthdate = request.PatientBirthdate.Value.Date;
            appointment.Gender = request.Gender.Value;
            appointment.MedicalCode = request.MedicalCode?.Trim() ?? string.Empty;
            appointment.Note = request.Note?.Trim() ?? string.Empty;
        }
        else
        {
            if (!request.RoomUuid.HasValue)
                return BadRequest(new { message = "Vui lòng chọn phòng khám.", error = "INVALID_APPOINTMENT_REQUEST" });
            var roomExists = await dbContext.Rooms.AsNoTracking().AnyAsync(item =>
                item.Uuid == request.RoomUuid.Value && item.HospitalUuid == hospitalUuid &&
                item.DeletedAt == null && item.Status != RoomStatus.Maintenance, cancellationToken);
            var doctorScheduled = roomExists && await (
                from working in dbContext.DoctorWorkingHours.AsNoTracking()
                join schedule in dbContext.DoctorSchedules.AsNoTracking()
                    on working.DoctorScheduleUuid equals schedule.Uuid
                where working.WorkingHourUuid == timeSlot.Value && working.RoomUuid == request.RoomUuid.Value
                    && (!appointment.DoctorUuid.HasValue || schedule.DoctorUuid == appointment.DoctorUuid.Value)
                select working.Uuid).AnyAsync(cancellationToken);
            if (!doctorScheduled)
                return UnprocessableEntity(new { message = "Phòng khám không có bác sĩ phù hợp trong khung giờ đã chọn.", error = "ROOM_NOT_AVAILABLE" });
            appointment.RoomUuid = request.RoomUuid.Value;
        }

        appointment.AppointmentDate = appointmentAt;
        appointment.TimeSlot = timeSlot.Value;
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);

        return Ok(new { message = "Updated successfully", data = await ToResponse(appointment, cancellationToken) });
    }

    public async Task<IActionResult> GetAvailability(
        Guid hospitalUuid,
        Guid appointmentUuid,
        DateOnly date,
        CancellationToken cancellationToken = default)
    {
        var appointment = await FindAppointment(hospitalUuid, appointmentUuid, cancellationToken);
        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });

        var workingUuids = await dbContext.HospitalWorkings.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.WorkingUuid.HasValue)
            .Select(item => item.WorkingUuid!.Value)
            .ToArrayAsync(cancellationToken);
        var workings = await dbContext.TimeWorkings.AsNoTracking()
            .Where(item => workingUuids.Contains(item.Uuid) && item.DeletedAt == null &&
                item.Status == BaseStatus.Active && item.DayOfWeek == (int)date.DayOfWeek)
            .OrderBy(item => item.StartTime)
            .ToListAsync(cancellationToken);
        var slots = new List<object>();
        foreach (var working in workings)
        {
            for (var time = working.StartTime; time < working.EndTime; time = time.AddHours(1))
            {
                var appointmentAt = new DateTimeOffset(date.ToDateTime(time), TimeSpan.FromHours(7)).UtcDateTime;
                slots.Add(new
                {
                    appointmentAt,
                    time = time.ToString("HH:mm"),
                    isAvailable = appointmentAt > DateTime.UtcNow && await IsSlotAvailable(appointment, appointmentAt, cancellationToken)
                });
            }
        }

        return Ok(new
        {
            message = "Đã tải thời gian khả dụng.",
            data = new
            {
                date = date.ToString("yyyy-MM-dd"),
                workingHour = workings.Count == 0 ? "Không có lịch làm việc" : $"{workings.Min(item => item.StartTime).ToString("HH:mm")} - {workings.Max(item => item.EndTime).ToString("HH:mm")}",
                slots
            }
        });
    }

    public async Task<IActionResult> UpdatePayment(
        Guid hospitalUuid,
        Guid appointmentUuid,
        BranchAppointmentPaymentRequest request,
        CancellationToken cancellationToken = default)
    {
        var appointment = await FindAppointment(hospitalUuid, appointmentUuid, cancellationToken);
        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });
        if (appointment.Status is not AppointmentStatus.Approved and not AppointmentStatus.CheckedIn)
            return Conflict(new { message = "Payment can only be updated for approved or checked-in appointments", error = "INVALID_APPOINTMENT_STATE" });

        appointment.IsPaid = request.IsPaid;
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Payment updated successfully", data = await ToResponse(appointment, cancellationToken) });
    }

    public async Task<IActionResult> UpdateDoctorNote(
        Guid hospitalUuid,
        Guid appointmentUuid,
        BranchAppointmentNoteRequest request,
        CancellationToken cancellationToken = default)
    {
        var appointment = await FindAppointment(hospitalUuid, appointmentUuid, cancellationToken);
        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });
        if (appointment.Status is AppointmentStatus.Done or AppointmentStatus.Cancelled or AppointmentStatus.Unconfirmed)
            return Conflict(new { message = "Notes cannot be changed for a completed or cancelled appointment", error = "INVALID_APPOINTMENT_STATE" });

        appointment.DoctorNote = request.DoctorNote.Trim();
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Doctor note updated successfully", data = await ToResponse(appointment, cancellationToken) });
    }

    public async Task<IActionResult> AddService(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CreateAppointmentServiceRequest request,
        CancellationToken cancellationToken = default)
    {
        var appointment = await FindAppointment(hospitalUuid, appointmentUuid, cancellationToken);
        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });
        if (appointment.Status is not AppointmentStatus.Approved and not AppointmentStatus.CheckedIn)
            return Conflict(new { message = "Services can only be added to approved or checked-in appointments", error = "INVALID_APPOINTMENT_STATE" });

        var service = await dbContext.MedicalServices.FirstOrDefaultAsync(item =>
            item.Uuid == request.MedicalServiceUuid &&
            item.Status == BaseStatus.Active &&
            item.DeletedAt == null &&
            dbContext.HospitalMedicalServices.Any(assignment =>
                assignment.HospitalUuid == hospitalUuid &&
                assignment.MedicalServiceUuid == item.Uuid), cancellationToken);
        if (service is null)
            return BadRequest(new { message = "Service is not available in this branch", error = "SERVICE_NOT_AVAILABLE" });

        var detail = new AppointmentMedicalService
        {
            Uuid = Guid.NewGuid(),
            AppointmentUuid = appointment.Uuid,
            MedicalServiceUuid = service.Uuid,
            Price = service.Price,
            Description = request.Description.Trim(),
            Status = AppointmentMedicalServiceStatus.InProgress
        };
        dbContext.AppointmentMedicalServices.Add(detail);
        appointment.TotalPrice += detail.Price;
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Service added successfully", data = await ToResponse(appointment, cancellationToken) });
    }

    public async Task<IActionResult> CompleteService(
        Guid hospitalUuid,
        Guid appointmentUuid,
        Guid detailUuid,
        CancellationToken cancellationToken = default)
    {
        var appointment = await FindAppointment(hospitalUuid, appointmentUuid, cancellationToken);
        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });
        if (appointment.Status is not AppointmentStatus.Approved and not AppointmentStatus.CheckedIn)
            return Conflict(new { message = "Services can only be completed for approved or checked-in appointments", error = "INVALID_APPOINTMENT_STATE" });
        var detail = await dbContext.AppointmentMedicalServices.FirstOrDefaultAsync(item =>
            item.Uuid == detailUuid && item.AppointmentUuid == appointmentUuid, cancellationToken);
        if (detail is null)
            return NotFound(new { message = "Appointment service not found", error = "Resource does not exist" });

        detail.Status = AppointmentMedicalServiceStatus.Completed;
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Service completed successfully", data = await ToResponse(appointment, cancellationToken) });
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

    private async Task<bool> IsSlotAvailable(
        Appointment appointment,
        DateTime appointmentAt,
        CancellationToken cancellationToken)
    {
        var blockingStatuses = new[]
        {
            AppointmentStatus.Pending, AppointmentStatus.Approved, AppointmentStatus.CheckedIn,
            AppointmentStatus.InProgress, AppointmentStatus.Done
        };
        if (appointment.PatientUuid.HasValue && await dbContext.Appointments.AsNoTracking().AnyAsync(item =>
            item.Uuid != appointment.Uuid && item.DeletedAt == null &&
            item.PatientUuid == appointment.PatientUuid && item.AppointmentDate == appointmentAt &&
            blockingStatuses.Contains(item.Status), cancellationToken))
            return false;

        var appointmentCount = await dbContext.Appointments.AsNoTracking().CountAsync(item =>
            item.Uuid != appointment.Uuid && item.DeletedAt == null && item.HospitalUuid == appointment.HospitalUuid &&
            item.AppointmentDate == appointmentAt && blockingStatuses.Contains(item.Status), cancellationToken);
        var roomCapacity = await dbContext.Rooms.AsNoTracking().CountAsync(item =>
            item.DeletedAt == null && item.HospitalUuid == appointment.HospitalUuid &&
            item.Status == RoomStatus.Available, cancellationToken);
        var configuredCapacity = await dbContext.Hospitals.AsNoTracking()
            .Where(item => item.Uuid == appointment.HospitalUuid)
            .Select(item => item.NumberOfRoom)
            .FirstOrDefaultAsync(cancellationToken);
        return appointmentCount < (roomCapacity > 0 ? roomCapacity : Math.Max(configuredCapacity, 1));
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
