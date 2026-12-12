using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using api.Contract.Appointment;
using api.Lib;
using api.Lib.Type;
using api.Model;
using api.Model.Enum;

namespace api.Service;

[NonController]
public sealed class AppointmentService(
    DBContext dbContext,
    Sepay sepay,
    HospitalPaymentService hospitalPaymentService) : ControllerBase
{
    private const int BookingDepositAmount = 150_000;
    public async Task<IActionResult> GetBookingContext(CancellationToken cancellationToken)
    {
        var hospitals = await dbContext.Hospitals.AsNoTracking()
            .Where(item => item.DeletedAt == null && item.Status == BaseStatus.Active)
            .OrderBy(item => item.Name)
            .ToListAsync(cancellationToken);
        var hospitalUuids = hospitals.Select(item => item.Uuid).ToArray();

        var doctors = await dbContext.DoctorProfiles.AsNoTracking()
            .Where(item => item.DeletedAt == null && item.HospitalUuid.HasValue && hospitalUuids.Contains(item.HospitalUuid.Value))
            .OrderBy(item => item.Name)
            .ToListAsync(cancellationToken);
        var medicalServices = await dbContext.MedicalServices.AsNoTracking()
            .Where(item => item.DeletedAt == null && item.Status == BaseStatus.Active)
            .OrderBy(item => item.Name)
            .ToListAsync(cancellationToken);
        var medicalServiceUuids = medicalServices.Select(item => item.Uuid).ToArray();
        var hospitalMedicalServices = await dbContext.HospitalMedicalServices.AsNoTracking()
            .Where(item => item.HospitalUuid.HasValue && item.MedicalServiceUuid.HasValue
                && hospitalUuids.Contains(item.HospitalUuid.Value)
                && medicalServiceUuids.Contains(item.MedicalServiceUuid.Value))
            .ToListAsync(cancellationToken);

        return Ok(new
        {
            message = "Lấy thông tin đặt lịch thành công.",
            data = new { hospitals, doctors, medicalServices, hospitalMedicalServices }
        });
    }

    public async Task<IActionResult> GetAvailability(
        Guid hospitalUuid,
        Guid accountUuid,
        DateOnly date,
        Guid? doctorUuid,
        CancellationToken cancellationToken)
    {
        if (User.GetAccountUuid() != accountUuid)
            return Unauthorized(new { code = "UNAUTHORIZED", message = "Phiên đăng nhập không hợp lệ." });

        var patientUuid = await dbContext.PatientAccounts().AsNoTracking()
            .Where(item => item.AccountUuid == accountUuid)
            .Select(item => (Guid?)item.Uuid)
            .FirstOrDefaultAsync(cancellationToken);
        if (!patientUuid.HasValue)
            return Forbid();

        var hospital = await dbContext.Hospitals.AsNoTracking()
            .FirstOrDefaultAsync(item => item.Uuid == hospitalUuid && item.DeletedAt == null && item.Status == BaseStatus.Active, cancellationToken);
        if (hospital is null)
            return UnprocessableEntity(new { code = "INVALID_BRANCH", message = "Cơ sở khám không hợp lệ." });
        if (doctorUuid.HasValue && !await IsBookableDoctor(hospitalUuid, doctorUuid.Value, cancellationToken))
            return UnprocessableEntity(new { code = "INVALID_DOCTOR", message = "Bác sĩ không làm việc tại cơ sở này." });

        var hospitalWorkingCapacities = await dbContext.HospitalWorkings.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.WorkingUuid.HasValue && item.IsActive)
            .ToDictionaryAsync(item => item.WorkingUuid!.Value, item => item.BookingCapacity, cancellationToken);
        var hospitalWorkingUuids = hospitalWorkingCapacities.Keys.ToArray();

        var dayOfWeek = (int)date.DayOfWeek;
        var workingQuery = dbContext.TimeWorkings.AsNoTracking()
            .Where(item => item.DeletedAt == null && item.Status == BaseStatus.Active && item.DayOfWeek == dayOfWeek);
        workingQuery = workingQuery.Where(item => hospitalWorkingUuids.Contains(item.Uuid));
        if (doctorUuid.HasValue)
        {
            var doctorSlots = DoctorWorkingSlots(hospitalUuid, doctorUuid.Value);
            workingQuery = workingQuery.Where(item => doctorSlots.Contains(item.Uuid));
        }
        var workings = await workingQuery.OrderBy(item => item.StartTime).ToListAsync(cancellationToken);

        var blockingStatuses = new[] { AppointmentStatus.Approved, AppointmentStatus.Done, AppointmentStatus.CheckedIn, AppointmentStatus.InProgress };
        var slots = new List<object>();
        foreach (var working in workings)
        {
            for (var time = working.StartTime; time < working.EndTime; time = time.AddHours(1))
            {
                var localDateTime = date.ToDateTime(time);
                var appointmentAt = new DateTimeOffset(localDateTime, TimeSpan.FromHours(7)).UtcDateTime;
                var patientConflict = await dbContext.Appointments.AsNoTracking().AnyAsync(item =>
                    item.DeletedAt == null && (item.PatientUuid == patientUuid || (doctorUuid.HasValue && item.DoctorUuid == doctorUuid)) && item.AppointmentDate == appointmentAt
                    && blockingStatuses.Contains(item.Status), cancellationToken);
            var appointmentCount = await dbContext.Appointments.AsNoTracking().CountAsync(item =>
                item.DeletedAt == null && item.HospitalUuid == hospitalUuid && item.AppointmentDate == appointmentAt
                && blockingStatuses.Contains(item.Status), cancellationToken);
            var bookingCapacity = hospitalWorkingCapacities[working.Uuid];
            slots.Add(new
            {
                appointmentAt,
                time = time.ToString("HH:mm"),
                registeredCount = appointmentCount,
                capacity = bookingCapacity,
                remainingCount = Math.Max(bookingCapacity - appointmentCount, 0),
                isAvailable = appointmentAt > DateTime.UtcNow && !patientConflict && appointmentCount < bookingCapacity
            });
            }
        }

        var workingHour = workings.Count == 0
            ? "Không có lịch làm việc"
            : $"{workings.Min(item => item.StartTime).ToString("HH:mm")} - {workings.Max(item => item.EndTime).ToString("HH:mm")}";
        return Ok(new
        {
            message = "Lấy thời gian khả dụng thành công.",
            data = new { date = date.ToString("yyyy-MM-dd"), workingHour, slots }
        });
    }

    public Task<IActionResult> CreateHospitalBooking(CreatePatientBookingRequest request, CancellationToken cancellationToken) =>
        CreatePatientBooking(request, cancellationToken);

    private async Task<IActionResult> CreatePatientBooking(CreatePatientBookingRequest request, CancellationToken cancellationToken)
    {
        if (User.GetAccountUuid() != request.AccountUuid)
            return Unauthorized(new { code = "UNAUTHORIZED", message = "Phiên đăng nhập không hợp lệ." });
        var appointmentAtUtc = request.AppointmentAt.ToUniversalTime();
        if (appointmentAtUtc <= DateTime.UtcNow)
            return UnprocessableEntity(new { code = "INVALID_DATE", message = "Thời gian khám phải ở tương lai." });

        var patient = await dbContext.PatientAccounts().FirstOrDefaultAsync(item => item.AccountUuid == request.AccountUuid, cancellationToken);
        if (patient is null)
            return Forbid();
        var patientPhone = await dbContext.Accounts.AsNoTracking()
            .Where(item => item.Uuid == request.AccountUuid && item.DeletedAt == null)
            .Select(item => item.Phone)
            .FirstOrDefaultAsync(cancellationToken) ?? string.Empty;
        var hospital = await dbContext.Hospitals.AsNoTracking().FirstOrDefaultAsync(item =>
            item.Uuid == request.HospitalUuid && item.DeletedAt == null && item.Status == BaseStatus.Active, cancellationToken);
        if (hospital is null)
            return UnprocessableEntity(new { code = "INVALID_BRANCH", message = "Cơ sở khám không hợp lệ." });

        if (request.DoctorUuid.HasValue && request.MedicalServiceUuid.HasValue)
            return BadRequest(new { message = "Chỉ chọn một đối tượng đặt lịch." });
        if (request.DoctorUuid.HasValue && !await IsBookableDoctor(hospital.Uuid, request.DoctorUuid.Value, cancellationToken))
            return UnprocessableEntity(new { code = "INVALID_DOCTOR", message = "Bác sĩ không làm việc tại cơ sở này." });
        var requestedService = request.MedicalServiceUuid.HasValue
            ? await dbContext.MedicalServices.AsNoTracking().FirstOrDefaultAsync(service =>
                service.Uuid == request.MedicalServiceUuid && service.DeletedAt == null && service.Status == BaseStatus.Active &&
                dbContext.HospitalMedicalServices.Any(item => item.HospitalUuid == hospital.Uuid && item.MedicalServiceUuid == service.Uuid), cancellationToken)
            : null;
        if (request.MedicalServiceUuid.HasValue && requestedService is null)
            return UnprocessableEntity(new { code = "INVALID_MEDICAL_SERVICE", message = "Cơ sở này không cung cấp dịch vụ đã chọn." });

        var blockingStatuses = new[] { AppointmentStatus.Approved, AppointmentStatus.Done, AppointmentStatus.CheckedIn, AppointmentStatus.InProgress };
        var localAppointment = TimeZoneInfo.ConvertTimeFromUtc(appointmentAtUtc, GetVietnamTimeZone());
        var timeSlot = await FindBookingSlot(hospital.Uuid, request.DoctorUuid, localAppointment, cancellationToken);
        if (!timeSlot.HasValue)
            return UnprocessableEntity(new { code = "OUTSIDE_WORKING_HOURS", message = "Thời gian nằm ngoài giờ làm việc." });

        var patientConflict = await dbContext.Appointments.AsNoTracking().AnyAsync(item =>
            item.DeletedAt == null && (item.PatientUuid == patient.Uuid || (request.DoctorUuid.HasValue && item.DoctorUuid == request.DoctorUuid)) && item.AppointmentDate == appointmentAtUtc
            && blockingStatuses.Contains(item.Status), cancellationToken);
        var appointmentCount = await dbContext.Appointments.AsNoTracking().CountAsync(item =>
            item.DeletedAt == null && item.HospitalUuid == request.HospitalUuid && item.AppointmentDate == appointmentAtUtc
            && blockingStatuses.Contains(item.Status), cancellationToken);
        var bookingCapacity = await dbContext.HospitalWorkings.AsNoTracking()
            .Where(item => item.HospitalUuid == request.HospitalUuid && item.WorkingUuid == timeSlot.Value && item.IsActive)
            .Select(item => item.BookingCapacity)
            .FirstOrDefaultAsync(cancellationToken);
        if (patientConflict || appointmentCount >= bookingCapacity)
            return Conflict(new { code = "SLOT_CONFLICT", message = "Thời gian này vừa không còn khả dụng. Vui lòng chọn thời gian khác." });

        var now = DateTime.UtcNow;
        var appointment = new Appointment
        {
            Uuid = Guid.NewGuid(),
            PatientName = request.PatientName.Trim(),
            PatientPhone = patientPhone,
            PatientBirthdate = patient.Birthdate,
            Gender = request.Gender,
            MedicalCode = request.MedicalCode.Trim(),
            Note = request.Note.Trim(),
            AppointmentDate = appointmentAtUtc,
            TimeSlot = timeSlot,
            Status = AppointmentStatus.Pending,
            PatientUuid = patient.Uuid,
            HospitalUuid = hospital.Uuid,
            DoctorUuid = request.DoctorUuid,
            RoomUuid = null,
            TotalPrice = requestedService?.Price ?? 0,
            IsPaid = false,
            CreatedAt = now,
            UpdatedAt = now
        };
        dbContext.Appointments.Add(appointment);
        if (requestedService is not null)
            dbContext.AppointmentMedicalServices.Add(new AppointmentMedicalService
            {
                Uuid = Guid.NewGuid(), AppointmentUuid = appointment.Uuid, MedicalServiceUuid = requestedService.Uuid,
                Price = requestedService.Price, Status = AppointmentMedicalServiceStatus.InProgress
            });
        var paymentTransaction = new PaymentTransaction
        {
            Uuid = Guid.NewGuid(),
            AppointmentUuid = appointment.Uuid,
            Method = PaymentMethod.Transfer,
            Purpose = PaymentTransactionPurpose.Deposit,
            Status = PaymentTransactionStatus.Pending,
            Amount = BookingDepositAmount,
            Code = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant(),
            CreatedAt = now,
        };
        dbContext.PaymentTransactions.Add(paymentTransaction);
        await dbContext.SaveChangesAsync(cancellationToken);
        var paymentEndpoint = sepay.CreateEndpoint(
            paymentTransaction.Uuid,
            paymentTransaction.Code,
            paymentTransaction.Amount);

        return StatusCode(StatusCodes.Status201Created, new
        {
            message = "Đặt lịch thành công.",
            data = new
            {
                appointment.Uuid,
                appointment.PatientName,
                appointment.PatientPhone,
                appointment.PatientBirthdate,
                appointment.Gender,
                appointment.Note,
                appointment.MedicalCode,
                appointmentAt = appointment.AppointmentDate,
                appointment.Status,
                accountUuid = request.AccountUuid,
                hospitalUuid = hospital.Uuid,
                roomUuid = appointment.RoomUuid,
                doctorUuid = appointment.DoctorUuid,
                isWalkIn = false,
                guestPhone = (string?)null,
                payment = new
                {
                    endpoint = paymentEndpoint.Endpoint,
                    amount = paymentEndpoint.Amount,
                    uuid = paymentTransaction.Uuid,
                },
                appointment.CreatedAt,
                appointment.UpdatedAt
            }
        });
    }

    private static TimeZoneInfo GetVietnamTimeZone()
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById("Asia/Ho_Chi_Minh"); }
        catch (TimeZoneNotFoundException) { return TimeZoneInfo.FindSystemTimeZoneById("SE Asia Standard Time"); }
    }

    public async Task<IActionResult> GetAppointments(
        Guid accountUuid,
        int page = 1,
        int pageSize = 20,
        AppointmentStatus? status = null,
        DateOnly? from = null,
        DateOnly? to = null,
        string? q = null,
        CancellationToken cancellationToken = default)
    {
        if (User.GetAccountUuid() != accountUuid)
            return Unauthorized(new { code = "UNAUTHORIZED", message = "Phiên đăng nhập không hợp lệ." });
        if (page < 1 || pageSize < 1 || pageSize > 20 || (from.HasValue && to.HasValue && from > to))
            return UnprocessableEntity(new { code = "INVALID_FILTER", message = "Bộ lọc lịch hẹn không hợp lệ." });
        var patientUuid = await dbContext.PatientAccounts().AsNoTracking()
            .Where(item => item.AccountUuid == accountUuid)
            .Select(item => (Guid?)item.Uuid)
            .FirstOrDefaultAsync(cancellationToken);
        if (!patientUuid.HasValue) return Forbid();

        var query = dbContext.Appointments.AsNoTracking().Where(item =>
            item.DeletedAt == null && item.PatientUuid == patientUuid);
        if (status.HasValue) query = query.Where(item => item.Status == status.Value);
        if (from.HasValue)
        {
            var fromUtc = new DateTimeOffset(from.Value.ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(7)).UtcDateTime;
            query = query.Where(item => item.AppointmentDate >= fromUtc);
        }
        if (to.HasValue)
        {
            var toUtc = new DateTimeOffset(to.Value.AddDays(1).ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(7)).UtcDateTime;
            query = query.Where(item => item.AppointmentDate < toUtc);
        }
        if (!string.IsNullOrWhiteSpace(q))
        {
            var keyword = q.Trim().ToLower();
            var matchingHospitalUuids = dbContext.Hospitals.AsNoTracking()
                .Where(hospital => hospital.Name.ToLower().Contains(keyword))
                .Select(hospital => hospital.Uuid);
            var matchingDoctorUuids = dbContext.DoctorProfiles.AsNoTracking()
                .Where(doctor => doctor.Name.ToLower().Contains(keyword))
                .Select(doctor => doctor.Uuid);

            query = query.Where(item =>
                item.PatientName.ToLower().Contains(keyword) ||
                item.MedicalCode.ToLower().Contains(keyword) ||
                item.Note.ToLower().Contains(keyword) ||
                item.Uuid.ToString().ToLower().Contains(keyword) ||
                (item.HospitalUuid.HasValue && matchingHospitalUuids.Contains(item.HospitalUuid.Value)) ||
                (item.DoctorUuid.HasValue && matchingDoctorUuids.Contains(item.DoctorUuid.Value)));
        }

        var totalItems = await query.CountAsync(cancellationToken);
        var totalPages = Math.Max(1, (int)Math.Ceiling((double)totalItems / pageSize));
        var safePage = Math.Min(page, totalPages);
        var appointments = await query.OrderByDescending(item => item.AppointmentDate)
            .Skip((safePage - 1) * pageSize).Take(pageSize).ToListAsync(cancellationToken);

        var hospitalUuids = appointments.Where(item => item.HospitalUuid.HasValue).Select(item => item.HospitalUuid!.Value).Distinct().ToArray();
        var doctorUuids = appointments.Where(item => item.DoctorUuid.HasValue).Select(item => item.DoctorUuid!.Value).Distinct().ToArray();
        var roomUuids = appointments.Where(item => item.RoomUuid.HasValue).Select(item => item.RoomUuid!.Value).Distinct().ToArray();
        var hospitals = await dbContext.Hospitals.AsNoTracking().Where(item => hospitalUuids.Contains(item.Uuid)).ToDictionaryAsync(item => item.Uuid, cancellationToken);
        var doctors = await dbContext.DoctorProfiles.AsNoTracking().Where(item => doctorUuids.Contains(item.Uuid)).ToDictionaryAsync(item => item.Uuid, cancellationToken);
        var rooms = await dbContext.Rooms.AsNoTracking().Where(item => roomUuids.Contains(item.Uuid)).ToDictionaryAsync(item => item.Uuid, cancellationToken);
        var appointmentUuids = appointments.Select(item => item.Uuid).ToArray();
        var services = (await (
            from detail in dbContext.AppointmentMedicalServices.AsNoTracking()
            join service in dbContext.MedicalServices.AsNoTracking() on detail.MedicalServiceUuid equals (Guid?)service.Uuid
            where detail.AppointmentUuid.HasValue && appointmentUuids.Contains(detail.AppointmentUuid.Value)
            orderby detail.Uuid
            select new { AppointmentUuid = detail.AppointmentUuid!.Value, service.Name, service.Slug }
        ).ToListAsync(cancellationToken)).ToLookup(item => item.AppointmentUuid);

        var items = appointments.Select(item =>
        {
            hospitals.TryGetValue(item.HospitalUuid ?? Guid.Empty, out var hospital);
            doctors.TryGetValue(item.DoctorUuid ?? Guid.Empty, out var doctor);
            rooms.TryGetValue(item.RoomUuid ?? Guid.Empty, out var room);
            var service = services[item.Uuid].FirstOrDefault();
            return new
            {
                 appointment = new
                {
                     item.Uuid,
                     item.PatientName,
                     item.PatientPhone,
                     item.PatientBirthdate,
                    item.Gender,
                    item.Note,
                    item.MedicalCode,
                    appointmentAt = item.AppointmentDate,
                     item.Status,
                     item.TotalPrice,
                     item.PaidAmount,
                     item.IsPaid,
                    accountUuid,
                    hospitalUuid = item.HospitalUuid,
                    roomUuid = item.RoomUuid,
                    doctorUuid = item.DoctorUuid,
                    isWalkIn = false,
                    guestPhone = (string?)null,
                    item.CreatedAt,
                     item.UpdatedAt
                },
                 targetName = $"{item.PatientName} - {hospital?.Name ?? "Cơ sở y tế"}",
                hospitalName = hospital?.Name ?? "Cơ sở y tế",
                hospitalSlug = hospital?.Slug ?? string.Empty,
                targetSlug = service?.Slug ?? doctor?.Slug ?? hospital?.Slug ?? string.Empty,
                roomName = room?.Name ?? string.Empty
            };
        }).ToList();

        return Ok(new { message = "Lấy danh sách lịch hẹn thành công.", data = new { Items = items, Page = safePage, PageSize = pageSize, TotalItems = totalItems, TotalPages = totalPages } });
    }

    public async Task<IActionResult> GetAppointment(Guid id, CancellationToken cancellationToken = default)
    {
        var appointment = await dbContext.Appointments
            .Where(x => x.Uuid == id && x.DeletedAt == null)
            .FirstOrDefaultAsync(cancellationToken);

        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });

        var response = new AppointmentResponse
        {
            Uuid = appointment.Uuid,
            PatientName = appointment.PatientName,
            Gender = appointment.Gender.ToString(),
            MedicalCode = appointment.MedicalCode,
            Note = appointment.Note,
            AppointmentDate = appointment.AppointmentDate,
            TimeSlot = appointment.TimeSlot,
            Status = appointment.Status.ToString(),
            PatientUuid = appointment.PatientUuid,
            HospitalUuid = appointment.HospitalUuid,
            DoctorUuid = appointment.DoctorUuid,
            RoomUuid = appointment.RoomUuid,
            DoctorNote = appointment.DoctorNote,
             TotalPrice = appointment.TotalPrice,
             PaidAmount = appointment.PaidAmount,
             IsPaid = appointment.IsPaid,
            CreatedAt = appointment.CreatedAt,
            UpdatedAt = appointment.UpdatedAt
        };

        return Ok(new { message = "Fetched successfully", data = response });
    }

    public async Task<IActionResult> GetAppointmentDetail(Guid uuid, Guid accountUuid, CancellationToken cancellationToken = default)
    {
        if (User.GetAccountUuid() != accountUuid)
            return Unauthorized(new { code = "UNAUTHORIZED", message = "Phiên đăng nhập không hợp lệ." });
        var presentation = await BuildPatientPresentationAsync(uuid, accountUuid, cancellationToken);
        return presentation is null
            ? NotFound(new { code = "NOT_FOUND", message = "Không tìm thấy lịch hẹn hoặc bạn không có quyền xem." })
            : Ok(new { message = "Lấy chi tiết lịch hẹn thành công.", data = presentation });
    }

    public async Task<IActionResult> RescheduleAppointment(Guid uuid, ReschedulePatientAppointmentRequest request, CancellationToken cancellationToken = default)
    {
        if (User.GetAccountUuid() != request.AccountUuid)
            return Unauthorized(new { code = "UNAUTHORIZED", message = "Phiên đăng nhập không hợp lệ." });
        var patientUuid = await GetPatientUuidAsync(request.AccountUuid, cancellationToken);
        if (!patientUuid.HasValue) return Forbid();
        var appointment = await dbContext.Appointments.FirstOrDefaultAsync(item =>
            item.Uuid == uuid && item.PatientUuid == patientUuid && item.DeletedAt == null, cancellationToken);
        if (appointment is null)
            return NotFound(new { code = "NOT_FOUND", message = "Không tìm thấy lịch hẹn." });
        if (appointment.Status is not (AppointmentStatus.Pending or AppointmentStatus.Approved))
            return Conflict(new { code = "NOT_EDITABLE", message = "Trạng thái lịch hẹn hiện tại không cho phép đổi lịch." });

        var appointmentAtUtc = request.AppointmentAt.ToUniversalTime();
        if (appointment.AppointmentDate <= DateTime.UtcNow.AddHours(24) || appointmentAtUtc <= DateTime.UtcNow.AddHours(24))
            return UnprocessableEntity(new { code = "INVALID_DATE", message = "Thời gian mới phải cách hiện tại ít nhất 24 giờ." });
        var localAppointment = TimeZoneInfo.ConvertTimeFromUtc(appointmentAtUtc, GetVietnamTimeZone());
        var timeSlot = await FindBookingSlot(appointment.HospitalUuid, appointment.DoctorUuid, localAppointment, cancellationToken);
        if (!timeSlot.HasValue)
            return UnprocessableEntity(new { code = "OUTSIDE_WORKING_HOURS", message = "Thời gian nằm ngoài giờ làm việc." });

        var conflict = await HasAppointmentConflictAsync(appointment, appointmentAtUtc, cancellationToken);
        if (conflict)
            return Conflict(new { code = "SLOT_CONFLICT", message = "Thời gian này vừa không còn khả dụng. Vui lòng chọn thời gian khác." });
        appointment.AppointmentDate = appointmentAtUtc;
        appointment.TimeSlot = timeSlot;
        appointment.RoomUuid = null;
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        var presentation = await BuildPatientPresentationAsync(uuid, request.AccountUuid, cancellationToken);
        return Ok(new { message = "Đổi thời gian lịch hẹn thành công.", data = presentation });
    }

    public async Task<IActionResult> CancelPatientAppointment(Guid uuid, CancelPatientAppointmentRequest request, CancellationToken cancellationToken = default)
    {
        if (User.GetAccountUuid() != request.AccountUuid)
            return Unauthorized(new { code = "UNAUTHORIZED", message = "Phiên đăng nhập không hợp lệ." });
        var patientUuid = await GetPatientUuidAsync(request.AccountUuid, cancellationToken);
        if (!patientUuid.HasValue) return Forbid();
        var appointment = await dbContext.Appointments.FirstOrDefaultAsync(item =>
            item.Uuid == uuid && item.PatientUuid == patientUuid && item.DeletedAt == null, cancellationToken);
        if (appointment is null)
            return NotFound(new { code = "NOT_FOUND", message = "Không tìm thấy lịch hẹn." });
        if (appointment.Status is not (AppointmentStatus.Pending or AppointmentStatus.Approved))
            return Conflict(new { code = "NOT_EDITABLE", message = "Trạng thái lịch hẹn hiện tại không cho phép hủy." });
        if (appointment.AppointmentDate <= DateTime.UtcNow.AddHours(24))
            return UnprocessableEntity(new { code = "TOO_LATE", message = "Chỉ có thể hủy lịch trước giờ khám ít nhất 24 giờ." });

        appointment.Status = AppointmentStatus.Cancelled;
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        var presentation = await BuildPatientPresentationAsync(uuid, request.AccountUuid, cancellationToken);
        return Ok(new { message = "Hủy lịch hẹn thành công.", data = presentation });
    }

    private async Task<Guid?> GetPatientUuidAsync(Guid accountUuid, CancellationToken cancellationToken) =>
        await dbContext.PatientAccounts().AsNoTracking()
            .Where(item => item.AccountUuid == accountUuid)
            .Select(item => (Guid?)item.Uuid)
            .FirstOrDefaultAsync(cancellationToken);

    private async Task<bool> HasAppointmentConflictAsync(Appointment appointment, DateTime appointmentAt, CancellationToken cancellationToken)
    {
        var blockingStatuses = new[] { AppointmentStatus.Approved, AppointmentStatus.Done, AppointmentStatus.CheckedIn, AppointmentStatus.InProgress };
        var patientConflict = await dbContext.Appointments.AsNoTracking().AnyAsync(item =>
            item.Uuid != appointment.Uuid && item.DeletedAt == null && item.PatientUuid == appointment.PatientUuid
            && item.AppointmentDate == appointmentAt && blockingStatuses.Contains(item.Status), cancellationToken);
        var doctorConflict = appointment.DoctorUuid.HasValue && await dbContext.Appointments.AsNoTracking().AnyAsync(item =>
            item.Uuid != appointment.Uuid && item.DeletedAt == null && item.DoctorUuid == appointment.DoctorUuid
            && item.AppointmentDate == appointmentAt && blockingStatuses.Contains(item.Status), cancellationToken);
        var appointmentCount = await dbContext.Appointments.AsNoTracking().CountAsync(item =>
            item.Uuid != appointment.Uuid && item.DeletedAt == null && item.HospitalUuid == appointment.HospitalUuid
            && item.AppointmentDate == appointmentAt && blockingStatuses.Contains(item.Status), cancellationToken);
        var roomCapacity = await RoomAvailability.GetBookingCapacityAsync(dbContext, appointment.HospitalUuid, cancellationToken);
        return patientConflict || doctorConflict || appointmentCount >= roomCapacity;
    }

    private async Task<object?> BuildPatientPresentationAsync(Guid uuid, Guid accountUuid, CancellationToken cancellationToken)
    {
        var patientUuid = await GetPatientUuidAsync(accountUuid, cancellationToken);
        if (!patientUuid.HasValue) return null;
        var appointment = await dbContext.Appointments.AsNoTracking().FirstOrDefaultAsync(item =>
            item.Uuid == uuid && item.PatientUuid == patientUuid && item.DeletedAt == null, cancellationToken);
        if (appointment is null) return null;
        var hospital = appointment.HospitalUuid.HasValue
            ? await dbContext.Hospitals.AsNoTracking().FirstOrDefaultAsync(item => item.Uuid == appointment.HospitalUuid, cancellationToken)
            : null;
        var doctor = appointment.DoctorUuid.HasValue
            ? await dbContext.DoctorProfiles.AsNoTracking().FirstOrDefaultAsync(item => item.Uuid == appointment.DoctorUuid, cancellationToken)
            : null;
        var room = appointment.RoomUuid.HasValue
            ? await dbContext.Rooms.AsNoTracking().FirstOrDefaultAsync(item => item.Uuid == appointment.RoomUuid, cancellationToken)
            : null;
        var medicalServices = await (
            from appointmentService in dbContext.AppointmentMedicalServices.AsNoTracking()
            join medicalService in dbContext.MedicalServices.AsNoTracking()
                on appointmentService.MedicalServiceUuid equals medicalService.Uuid
            where appointmentService.AppointmentUuid == appointment.Uuid && medicalService.DeletedAt == null
            orderby appointmentService.Uuid
            select new
            {
                appointmentService.Uuid,
                medicalService.Name,
                medicalService.Slug,
                 appointmentService.Description,
                 appointmentService.Price,
                 appointmentService.Status
            }).ToListAsync(cancellationToken);
        var prescriptionUuid = await dbContext.Prescriptions.AsNoTracking()
            .Where(item => item.AppointmentUuid == appointment.Uuid && item.DeletedAt == null)
            .Select(item => (Guid?)item.Uuid)
            .FirstOrDefaultAsync(cancellationToken);
        var service = medicalServices.FirstOrDefault();
        return new
        {
            appointment = new
            {
                 appointment.Uuid,
                 appointment.PatientName,
                 appointment.PatientPhone,
                 appointment.PatientBirthdate,
                appointment.Gender,
                appointment.Note,
                appointment.MedicalCode,
                appointmentAt = appointment.AppointmentDate,
                 appointment.Status,
                 appointment.TotalPrice,
                 appointment.PaidAmount,
                 appointment.IsPaid,
                accountUuid,
                hospitalUuid = appointment.HospitalUuid,
                roomUuid = appointment.RoomUuid,
                doctorUuid = appointment.DoctorUuid,
                isWalkIn = false,
                guestPhone = (string?)null,
                appointment.CreatedAt,
                appointment.UpdatedAt
            },
            targetName = $"{appointment.PatientName} - {hospital?.Name ?? "Cơ sở y tế"}",
            hospitalName = hospital?.Name ?? "Cơ sở y tế",
            hospitalSlug = hospital?.Slug ?? string.Empty,
            targetSlug = service?.Slug ?? doctor?.Slug ?? hospital?.Slug ?? string.Empty,
            roomName = room?.Name ?? string.Empty,
            doctorName = doctor?.Name,
            medicalServices,
            prescriptionUuid
        };
    }

    public async Task<IActionResult> CreateAppointment(
        CreateAppointmentRequest request,
        CancellationToken cancellationToken = default)
    {
        if (request.RoomUuid.HasValue && await dbContext.Rooms.AnyAsync(room =>
            room.Uuid == request.RoomUuid && room.Status == RoomStatus.Disabled, cancellationToken))
            return BadRequest(new { message = "Phòng khám đã bị vô hiệu hóa." });

        var appointment = new Appointment
        {
            Uuid = Guid.NewGuid(),
            PatientName = request.PatientName,
            Gender = request.Gender,
            MedicalCode = request.MedicalCode,
            Note = request.Note,
            AppointmentDate = request.AppointmentDate,
            TimeSlot = request.TimeSlot,
            Status = AppointmentStatus.Pending,
            PatientUuid = request.PatientUuid,
            HospitalUuid = request.HospitalUuid,
            DoctorUuid = request.DoctorUuid,
            RoomUuid = request.RoomUuid,
            TotalPrice = request.TotalPrice,
            IsPaid = false,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        };

        dbContext.Appointments.Add(appointment);
        await dbContext.SaveChangesAsync(cancellationToken);

        var response = new AppointmentResponse
        {
            Uuid = appointment.Uuid,
            PatientName = appointment.PatientName,
            Gender = appointment.Gender.ToString(),
            MedicalCode = appointment.MedicalCode,
            Note = appointment.Note,
            AppointmentDate = appointment.AppointmentDate,
            TimeSlot = appointment.TimeSlot,
            Status = appointment.Status.ToString(),
            PatientUuid = appointment.PatientUuid,
            HospitalUuid = appointment.HospitalUuid,
            DoctorUuid = appointment.DoctorUuid,
            RoomUuid = appointment.RoomUuid,
            DoctorNote = appointment.DoctorNote,
             TotalPrice = appointment.TotalPrice,
             PaidAmount = appointment.PaidAmount,
             IsPaid = appointment.IsPaid,
            CreatedAt = appointment.CreatedAt,
            UpdatedAt = appointment.UpdatedAt
        };

        return StatusCode(StatusCodes.Status201Created,
            new { message = "Created successfully", data = response });
    }

    public async Task<IActionResult> UpdateAppointment(
        Guid id,
        UpdateAppointmentRequest request,
        CancellationToken cancellationToken = default)
    {
        var accountUuid = User.GetAccountUuid();
        if (!accountUuid.HasValue)
            return Unauthorized(new { code = "UNAUTHORIZED", message = "Phiên đăng nhập không hợp lệ." });
        var patientUuid = await GetPatientUuidAsync(accountUuid.Value, cancellationToken);
        if (!patientUuid.HasValue) return Forbid();

        var appointment = await dbContext.Appointments
            .Where(x => x.Uuid == id && x.PatientUuid == patientUuid && x.DeletedAt == null)
            .FirstOrDefaultAsync(cancellationToken);

        if (appointment is null)
            return NotFound(new { code = "NOT_FOUND", message = "Không tìm thấy lịch hẹn." });
        if (appointment.Status != AppointmentStatus.Pending)
            return Conflict(new { code = "NOT_EDITABLE", message = "Chỉ có thể cập nhật lịch hẹn đang chờ xác nhận." });

        var appointmentAtUtc = request.AppointmentDate.ToUniversalTime();
        if (appointmentAtUtc <= DateTime.UtcNow)
            return UnprocessableEntity(new { code = "INVALID_DATE", message = "Thời gian khám phải sau thời điểm hiện tại." });
        var localAppointment = TimeZoneInfo.ConvertTimeFromUtc(appointmentAtUtc, GetVietnamTimeZone());
        var timeSlot = await FindBookingSlot(appointment.HospitalUuid, appointment.DoctorUuid, localAppointment, cancellationToken);
        if (!timeSlot.HasValue)
            return UnprocessableEntity(new { code = "OUTSIDE_WORKING_HOURS", message = "Thời gian nằm ngoài giờ làm việc." });
        if (await HasAppointmentConflictAsync(appointment, appointmentAtUtc, cancellationToken))
            return Conflict(new { code = "SLOT_CONFLICT", message = "Thời gian này vừa không còn khả dụng. Vui lòng chọn thời gian khác." });

        appointment.PatientName = request.PatientName.Trim();
        appointment.PatientPhone = request.PatientPhone.Trim();
        appointment.PatientBirthdate = request.PatientBirthdate?.ToUniversalTime();
        appointment.Gender = request.Gender;
        appointment.MedicalCode = request.MedicalCode.Trim();
        appointment.Note = request.Note.Trim();
        if (appointment.AppointmentDate != appointmentAtUtc) appointment.RoomUuid = null;
        appointment.AppointmentDate = appointmentAtUtc;
        appointment.TimeSlot = timeSlot;
        appointment.UpdatedAt = DateTime.UtcNow;

        await dbContext.SaveChangesAsync(cancellationToken);

        var presentation = await BuildPatientPresentationAsync(id, accountUuid.Value, cancellationToken);
        return Ok(new { message = "Cập nhật lịch hẹn thành công.", data = presentation });
    }

    private Task<bool> IsBookableDoctor(Guid hospitalUuid, Guid doctorUuid, CancellationToken cancellationToken) =>
        dbContext.DoctorProfiles.AnyAsync(doctor => doctor.Uuid == doctorUuid && doctor.HospitalUuid == hospitalUuid &&
            doctor.DeletedAt == null && (!doctor.AccountUuid.HasValue || dbContext.Accounts.Any(account =>
                account.Uuid == doctor.AccountUuid && account.DeletedAt == null && account.Status == BaseStatus.Active)), cancellationToken);

    private IQueryable<Guid> DoctorWorkingSlots(Guid? hospitalUuid, Guid doctorUuid) =>
        from slot in dbContext.DoctorWorkingHours.AsNoTracking()
        join schedule in dbContext.DoctorSchedules.AsNoTracking() on slot.DoctorScheduleUuid equals schedule.Uuid
        join room in dbContext.Rooms.AsNoTracking() on slot.RoomUuid equals room.Uuid
        where schedule.DoctorUuid == doctorUuid && room.HospitalUuid == hospitalUuid && room.DeletedAt == null &&
            (room.Status == RoomStatus.Available || room.Status == RoomStatus.Occupied)
        select slot.WorkingHourUuid;

    private Task<Guid?> FindBookingSlot(Guid? hospitalUuid, Guid? doctorUuid, DateTime localTime, CancellationToken cancellationToken)
    {
        var time = TimeOnly.FromDateTime(localTime);
        var day = (int)localTime.DayOfWeek;
        var query = dbContext.TimeWorkings.AsNoTracking().Where(item =>
                item.DeletedAt == null && item.Status == BaseStatus.Active && item.DayOfWeek == day &&
                item.StartTime <= time && item.EndTime > time && dbContext.HospitalWorkings.Any(assignment =>
                assignment.HospitalUuid == hospitalUuid && assignment.WorkingUuid == item.Uuid && assignment.IsActive));
        if (doctorUuid.HasValue)
        {
            var doctorSlots = DoctorWorkingSlots(hospitalUuid, doctorUuid.Value);
            query = query.Where(item => doctorSlots.Contains(item.Uuid));
        }

        return query.OrderBy(item => item.StartTime).Select(item => (Guid?)item.Uuid).FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<IActionResult> DeleteAppointment(Guid id, CancellationToken cancellationToken = default)
    {
        var appointment = await dbContext.Appointments
            .Where(x => x.Uuid == id && x.DeletedAt == null)
            .FirstOrDefaultAsync(cancellationToken);

        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });

        appointment.DeletedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    public async Task<IActionResult> ApproveAppointment(
        Guid id,
        ApproveAppointmentRequest request,
        CancellationToken cancellationToken = default)
    {
        var appointment = await dbContext.Appointments
            .Where(x => x.Uuid == id && x.DeletedAt == null)
            .FirstOrDefaultAsync(cancellationToken);

        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });

        if (appointment.Status != AppointmentStatus.Pending)
            return BadRequest(new { message = "Invalid state", error = "Appointment must be in Pending status" });

        appointment.Status = AppointmentStatus.Approved;
        appointment.UpdatedAt = DateTime.UtcNow;

        await dbContext.SaveChangesAsync(cancellationToken);

        var response = new AppointmentResponse
        {
            Uuid = appointment.Uuid,
            PatientName = appointment.PatientName,
            Gender = appointment.Gender.ToString(),
            MedicalCode = appointment.MedicalCode,
            Note = appointment.Note,
            AppointmentDate = appointment.AppointmentDate,
            TimeSlot = appointment.TimeSlot,
            Status = appointment.Status.ToString(),
            PatientUuid = appointment.PatientUuid,
            HospitalUuid = appointment.HospitalUuid,
            DoctorUuid = appointment.DoctorUuid,
            RoomUuid = appointment.RoomUuid,
            DoctorNote = appointment.DoctorNote,
             TotalPrice = appointment.TotalPrice,
             PaidAmount = appointment.PaidAmount,
             IsPaid = appointment.IsPaid,
            CreatedAt = appointment.CreatedAt,
            UpdatedAt = appointment.UpdatedAt
        };

        return Ok(new { message = "Updated successfully", data = response });
    }

    public async Task<IActionResult> CompleteAppointment(
        Guid id,
        CompleteAppointmentRequest request,
        CancellationToken cancellationToken = default)
    {
        var appointment = await dbContext.Appointments
            .Where(x => x.Uuid == id && x.DeletedAt == null)
            .FirstOrDefaultAsync(cancellationToken);

        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });

        if (appointment.Status != AppointmentStatus.InProgress)
            return BadRequest(new { message = "Invalid state", error = "Appointment must be in InProgress status" });
        if (!appointment.IsPaid)
            return Conflict(new { message = "Appointment must be paid before completion", error = "PAYMENT_REQUIRED" });
        if (await dbContext.AppointmentMedicalServices.AnyAsync(
                item => item.AppointmentUuid == appointment.Uuid &&
                        item.Status != AppointmentMedicalServiceStatus.Completed,
                cancellationToken))
            return Conflict(new { message = "All additional services must be completed first", error = "SERVICES_INCOMPLETE" });

        await hospitalPaymentService.RecalculateAppointmentTotalPriceAsync(
            appointment.Uuid,
            cancellationToken);
        appointment.Status = AppointmentStatus.Done;
        appointment.DoctorNote = request.DoctorNote ?? appointment.DoctorNote;
        appointment.UpdatedAt = DateTime.UtcNow;

        await dbContext.SaveChangesAsync(cancellationToken);

        var response = new AppointmentResponse
        {
            Uuid = appointment.Uuid,
            PatientName = appointment.PatientName,
            Gender = appointment.Gender.ToString(),
            MedicalCode = appointment.MedicalCode,
            Note = appointment.Note,
            AppointmentDate = appointment.AppointmentDate,
            TimeSlot = appointment.TimeSlot,
            Status = appointment.Status.ToString(),
            PatientUuid = appointment.PatientUuid,
            HospitalUuid = appointment.HospitalUuid,
            DoctorUuid = appointment.DoctorUuid,
            RoomUuid = appointment.RoomUuid,
            DoctorNote = appointment.DoctorNote,
             TotalPrice = appointment.TotalPrice,
             PaidAmount = appointment.PaidAmount,
             IsPaid = appointment.IsPaid,
            CreatedAt = appointment.CreatedAt,
            UpdatedAt = appointment.UpdatedAt
        };

        return Ok(new { message = "Updated successfully", data = response });
    }

    public async Task<IActionResult> CheckInAppointment(
        Guid id,
        CancellationToken cancellationToken = default)
    {
        var appointment = await dbContext.Appointments
            .Where(x => x.Uuid == id && x.DeletedAt == null)
            .FirstOrDefaultAsync(cancellationToken);

        if (appointment is null)
            return NotFound(new { message = "Appointment not found", error = "Resource does not exist" });

        if (appointment.Status != AppointmentStatus.Approved)
            return BadRequest(new { message = "Invalid state", error = "Appointment must be in Approved status" });

        appointment.Status = AppointmentStatus.CheckedIn;
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);

        var response = new AppointmentResponse
        {
            Uuid = appointment.Uuid,
            PatientName = appointment.PatientName,
            Gender = appointment.Gender.ToString(),
            MedicalCode = appointment.MedicalCode,
            Note = appointment.Note,
            AppointmentDate = appointment.AppointmentDate,
            TimeSlot = appointment.TimeSlot,
            Status = appointment.Status.ToString(),
            PatientUuid = appointment.PatientUuid,
            HospitalUuid = appointment.HospitalUuid,
            DoctorUuid = appointment.DoctorUuid,
            RoomUuid = appointment.RoomUuid,
            DoctorNote = appointment.DoctorNote,
             TotalPrice = appointment.TotalPrice,
             PaidAmount = appointment.PaidAmount,
             IsPaid = appointment.IsPaid,
            CreatedAt = appointment.CreatedAt,
            UpdatedAt = appointment.UpdatedAt
        };

        return Ok(new { message = "Updated successfully", data = response });
    }
}
