using System.Globalization;
using api.Contract.Reception;
using api.Lib;
using api.Model;
using api.Model.Enum;
using Microsoft.EntityFrameworkCore;

namespace api.Service;

public sealed class ReceptionService(DBContext dbContext)
{
    private static readonly AppointmentStatus[] QueueStatuses =
        [AppointmentStatus.CheckedIn, AppointmentStatus.InProgress];

    public async Task<List<ReceptionAppointmentResponse>> GetQueueAsync(
        Guid hospitalUuid,
        CancellationToken cancellationToken)
    {
        var appointments = await dbContext.Appointments.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid
                && item.DeletedAt == null
                && item.Status == AppointmentStatus.Approved)
            .OrderBy(item => item.AppointmentDate)
            .ThenBy(item => item.CreatedAt)
            .Take(100)
            .ToListAsync(cancellationToken);

        return await BuildResponsesAsync(appointments, cancellationToken);
    }

    public async Task<(List<ReceptionAppointmentResponse>? Data, string? Error)> SearchAsync(
        Guid accountHospitalUuid,
        string? query,
        string? date,
        AppointmentStatus? status,
        CancellationToken cancellationToken)
    {
        if (!TryGetLocalDay(date, out var startUtc, out var endUtc))
            return (null, "Ngày tra cứu không hợp lệ.");

        var appointments = await dbContext.Appointments.AsNoTracking()
            .Where(item => item.HospitalUuid == accountHospitalUuid
                && item.DeletedAt == null
                && item.AppointmentDate >= startUtc
                && item.AppointmentDate < endUtc)
            .OrderBy(item => item.AppointmentDate)
            .Take(500)
            .ToListAsync(cancellationToken);

        if (status.HasValue)
            appointments = appointments.Where(item => item.Status == status.Value).ToList();

        var patientIds = appointments.Where(item => item.PatientUuid.HasValue)
            .Select(item => item.PatientUuid!.Value).Distinct().ToArray();
        var patients = await dbContext.PatientProfiles.AsNoTracking()
            .Where(item => patientIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, cancellationToken);
        var accountIds = patients.Values.Where(item => item.AccountUuid.HasValue)
            .Select(item => item.AccountUuid!.Value).Distinct().ToArray();
        var phones = await dbContext.Accounts.AsNoTracking()
            .Where(item => accountIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, item => item.Phone, cancellationToken);
        var doctorIds = appointments.Where(item => item.DoctorUuid.HasValue)
            .Select(item => item.DoctorUuid!.Value).Distinct().ToArray();
        var doctors = await dbContext.DoctorProfiles.AsNoTracking()
            .Where(item => doctorIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, item => item.Name, cancellationToken);
        var roomIds = appointments.Where(item => item.RoomUuid.HasValue)
            .Select(item => item.RoomUuid!.Value).Distinct().ToArray();
        var rooms = await dbContext.Rooms.AsNoTracking()
            .Where(item => roomIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, item => item.Name, cancellationToken);

        var keyword = query?.Trim();
        var responses = appointments.Select(item => ToResponse(item, patients, phones, doctors, rooms));
        if (!string.IsNullOrWhiteSpace(keyword))
        {
            responses = responses.Where(item =>
                item.Code.Contains(keyword, StringComparison.OrdinalIgnoreCase)
                || item.Uuid.ToString().Contains(keyword, StringComparison.OrdinalIgnoreCase)
                || item.PatientName.Contains(keyword, StringComparison.OrdinalIgnoreCase)
                || item.MedicalCode.Contains(keyword, StringComparison.OrdinalIgnoreCase)
                || item.Phone.Contains(keyword, StringComparison.OrdinalIgnoreCase));
        }
        return (responses.Take(50).ToList(), null);
    }

    public async Task<(ReceptionRoutingResponse? Data, string? Error)> GetRoutingAsync(
        Guid hospitalUuid,
        Guid appointmentUuid,
        DateTime? appointmentAt,
        CancellationToken cancellationToken)
    {
        var appointment = await dbContext.Appointments.AsNoTracking().FirstOrDefaultAsync(item =>
            item.Uuid == appointmentUuid && item.HospitalUuid == hospitalUuid && item.DeletedAt == null,
            cancellationToken);
        if (appointment is null) return (null, "Không tìm thấy lịch hẹn tại chi nhánh này.");

        var roomEntities = await dbContext.Rooms.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null)
            .OrderBy(item => item.Name)
            .ToListAsync(cancellationToken);
        var roomIds = roomEntities.Select(item => item.Uuid).ToArray();
        var effectiveAppointmentAt = appointmentAt?.ToUniversalTime() ?? appointment.AppointmentDate;
        var local = TimeZoneInfo.ConvertTimeFromUtc(
            DateTime.SpecifyKind(effectiveAppointmentAt, DateTimeKind.Utc), GetVietnamTimeZone());
        var dayStart = new DateTimeOffset(local.Date, TimeSpan.FromHours(7)).UtcDateTime;
        var dayEnd = dayStart.AddDays(1);
        var localTime = TimeOnly.FromDateTime(local);
        var effectiveTimeSlot = appointmentAt.HasValue
            ? await (from working in dbContext.TimeWorkings.AsNoTracking()
                     join hospitalWorking in dbContext.HospitalWorkings.AsNoTracking()
                         on working.Uuid equals hospitalWorking.WorkingUuid
                     where hospitalWorking.HospitalUuid == hospitalUuid && working.DeletedAt == null &&
                         working.Status == BaseStatus.Active && working.DayOfWeek == (int)local.DayOfWeek &&
                         working.StartTime <= localTime && working.EndTime > localTime
                     select (Guid?)working.Uuid).FirstOrDefaultAsync(cancellationToken)
            : appointment.TimeSlot;

        var waitingCounts = await dbContext.Appointments.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.RoomUuid.HasValue
                && roomIds.Contains(item.RoomUuid.Value) && item.DeletedAt == null
                && item.AppointmentDate >= dayStart && item.AppointmentDate < dayEnd
                && QueueStatuses.Contains(item.Status))
            .GroupBy(item => item.RoomUuid!.Value)
            .Select(group => new { RoomUuid = group.Key, Count = group.Count() })
            .ToDictionaryAsync(item => item.RoomUuid, item => item.Count, cancellationToken);
        var slotCounts = effectiveTimeSlot.HasValue
            ? await dbContext.Appointments.AsNoTracking()
                .Where(item => item.HospitalUuid == hospitalUuid && item.RoomUuid.HasValue
                    && roomIds.Contains(item.RoomUuid.Value) && item.DeletedAt == null
                    && item.AppointmentDate >= dayStart && item.AppointmentDate < dayEnd
                    && item.TimeSlot == effectiveTimeSlot
                    && (item.Status == AppointmentStatus.Approved || QueueStatuses.Contains(item.Status)))
                .GroupBy(item => item.RoomUuid!.Value)
                .Select(group => new { RoomUuid = group.Key, Count = group.Count() })
                .ToDictionaryAsync(item => item.RoomUuid, item => item.Count, cancellationToken)
            : [];

        var assignments = effectiveTimeSlot.HasValue
            ? await (from working in dbContext.DoctorWorkingHours.AsNoTracking()
                     join schedule in dbContext.DoctorSchedules.AsNoTracking()
                         on working.DoctorScheduleUuid equals schedule.Uuid
                     join doctor in dbContext.DoctorProfiles.AsNoTracking() on schedule.DoctorUuid equals doctor.Uuid
                     where working.WorkingHourUuid == effectiveTimeSlot.Value
                         && roomIds.Contains(working.RoomUuid)
                         && doctor.HospitalUuid == hospitalUuid && doctor.DeletedAt == null
                     select new { working.RoomUuid, schedule.DoctorUuid, doctor.Name }).ToListAsync(cancellationToken)
            : [];

        var selectable = roomEntities.Where(room => room.Status is RoomStatus.Available or RoomStatus.Occupied)
            .Where(room => assignments.Any(item => item.RoomUuid == room.Uuid))
            .OrderBy(room => waitingCounts.GetValueOrDefault(room.Uuid))
            .ThenBy(room => slotCounts.GetValueOrDefault(room.Uuid))
            .FirstOrDefault();
        var recommendedRoomUuid = selectable?.Uuid;

        var patientIds = appointment.PatientUuid.HasValue ? new[] { appointment.PatientUuid.Value } : [];
        var patients = await dbContext.PatientProfiles.AsNoTracking().Where(item => patientIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, cancellationToken);
        var accountIds = patients.Values.Where(item => item.AccountUuid.HasValue).Select(item => item.AccountUuid!.Value).ToArray();
        var phones = await dbContext.Accounts.AsNoTracking().Where(item => accountIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, item => item.Phone, cancellationToken);
        var doctors = await dbContext.DoctorProfiles.AsNoTracking().Where(item => item.Uuid == appointment.DoctorUuid)
            .ToDictionaryAsync(item => item.Uuid, item => item.Name, cancellationToken);
        var roomNames = roomEntities.ToDictionary(item => item.Uuid, item => item.Name);

        var roomOptions = roomEntities.Select(room =>
        {
            var roomAssignments = assignments.Where(item => item.RoomUuid == room.Uuid).ToList();
            var hasExpectedDoctor = roomAssignments.Count > 0;
            var unavailableReason = room.Status switch
            {
                RoomStatus.Disabled => "Phòng đã bị vô hiệu hóa.",
                RoomStatus.Maintenance => "Phòng đang bảo trì.",
                _ => !hasExpectedDoctor ? "Không có bác sĩ phù hợp làm tại phòng trong ca này." : null
            };
            return new ReceptionRoomOptionResponse
            {
                Uuid = room.Uuid,
                Name = room.Name,
                Status = room.Status.ToString(),
                WaitingCount = waitingCounts.GetValueOrDefault(room.Uuid),
                SlotLoadCount = slotCounts.GetValueOrDefault(room.Uuid),
                IsDoctorScheduled = roomAssignments.Count > 0,
                ScheduledDoctorNames = roomAssignments.Select(item => item.Name).Distinct().ToList(),
                ScheduledDoctors = roomAssignments
                    .GroupBy(item => item.DoctorUuid)
                    .Select(group => new ReceptionScheduledDoctorResponse
                    {
                        Uuid = group.Key,
                        Name = group.First().Name
                    })
                    .ToList(),
                IsRecommended = room.Uuid == recommendedRoomUuid,
                CanSelect = unavailableReason is null,
                UnavailableReason = unavailableReason
            };
        }).ToList();

        var recommendation = recommendedRoomUuid.HasValue
            ? "Ưu tiên phòng có bác sĩ làm việc, hàng chờ và tải trong ca thấp nhất."
            : "Không có phòng khả dụng.";

        return (new ReceptionRoutingResponse
        {
            Appointment = ToResponse(appointment, patients, phones, doctors, roomNames),
            Rooms = roomOptions,
            RecommendedRoomUuid = recommendedRoomUuid,
            Recommendation = recommendation
        }, null);
    }

    public async Task<(ReceptionAppointmentResponse? Data, string? Error, int StatusCode)> CheckInAsync(
        Guid hospitalUuid,
        Guid appointmentUuid,
        Guid roomUuid,
        CancellationToken cancellationToken)
    {
        var appointment = await dbContext.Appointments.FirstOrDefaultAsync(item =>
            item.Uuid == appointmentUuid && item.HospitalUuid == hospitalUuid && item.DeletedAt == null,
            cancellationToken);
        if (appointment is null) return (null, "Không tìm thấy lịch hẹn tại chi nhánh này.", 404);
        if (appointment.Status is not (AppointmentStatus.Approved or AppointmentStatus.CheckedIn))
            return (null, "Chỉ lịch đã xác nhận hoặc vừa check-in mới có thể phân phòng.", 409);

        var room = await dbContext.Rooms.AsNoTracking().FirstOrDefaultAsync(item =>
            item.Uuid == roomUuid && item.HospitalUuid == hospitalUuid && item.DeletedAt == null,
            cancellationToken);
        if (room is null || room.Status is not (RoomStatus.Available or RoomStatus.Occupied))
            return (null, "Phòng khám không khả dụng.", 422);

        var scheduledDoctors = appointment.TimeSlot.HasValue
            ? await (from working in dbContext.DoctorWorkingHours.AsNoTracking()
                     join schedule in dbContext.DoctorSchedules.AsNoTracking()
                         on working.DoctorScheduleUuid equals schedule.Uuid
                     join doctor in dbContext.DoctorProfiles.AsNoTracking()
                         on schedule.DoctorUuid equals doctor.Uuid
                     where working.WorkingHourUuid == appointment.TimeSlot.Value
                         && working.RoomUuid == roomUuid
                         && doctor.HospitalUuid == hospitalUuid
                         && doctor.DeletedAt == null
                     select doctor.Uuid).Distinct().ToListAsync(cancellationToken)
            : [];
        if (scheduledDoctors.Count == 0)
            return (null, "Phòng chưa có bác sĩ làm việc trong ca của lịch hẹn.", 422);

        var assignedDoctorUuid = appointment.DoctorUuid.HasValue && scheduledDoctors.Contains(appointment.DoctorUuid.Value)
            ? appointment.DoctorUuid.Value
            : scheduledDoctors[0];
        appointment.RoomUuid = roomUuid;
        appointment.DoctorUuid = assignedDoctorUuid;
        if (appointment.Status == AppointmentStatus.Approved)
            appointment.Status = AppointmentStatus.CheckedIn;
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);

        return (new ReceptionAppointmentResponse
        {
            Uuid = appointment.Uuid,
            Code = AppointmentCode(appointment.Uuid),
            PatientName = appointment.PatientName,
            MedicalCode = appointment.MedicalCode,
            Gender = appointment.Gender.ToString(),
            AppointmentDate = appointment.AppointmentDate,
            Status = appointment.Status.ToString(),
            DoctorUuid = appointment.DoctorUuid,
            RoomUuid = room.Uuid,
            RoomName = room.Name,
            Note = appointment.Note
        }, null, 200);
    }

    private static ReceptionAppointmentResponse ToResponse(
        Appointment item,
        IReadOnlyDictionary<Guid, PatientProfile> patients,
        IReadOnlyDictionary<Guid, string> phones,
        IReadOnlyDictionary<Guid, string> doctors,
        IReadOnlyDictionary<Guid, string> rooms)
    {
        patients.TryGetValue(item.PatientUuid ?? Guid.Empty, out var patient);
        var phone = patient?.AccountUuid is Guid accountUuid ? phones.GetValueOrDefault(accountUuid) : null;
        return new ReceptionAppointmentResponse
        {
            Uuid = item.Uuid,
            Code = AppointmentCode(item.Uuid),
            PatientName = item.PatientName,
            MedicalCode = !string.IsNullOrWhiteSpace(patient?.MedicalCode) ? patient.MedicalCode : item.MedicalCode,
            Phone = phone ?? string.Empty,
            Gender = item.Gender.ToString(),
            AppointmentDate = item.AppointmentDate,
            Status = item.Status.ToString(),
            DoctorUuid = item.DoctorUuid,
            DoctorName = item.DoctorUuid.HasValue ? doctors.GetValueOrDefault(item.DoctorUuid.Value) : null,
            RoomUuid = item.RoomUuid,
            RoomName = item.RoomUuid.HasValue ? rooms.GetValueOrDefault(item.RoomUuid.Value) : null,
            Note = item.Note
        };
    }

    private async Task<List<ReceptionAppointmentResponse>> BuildResponsesAsync(
        List<Appointment> appointments,
        CancellationToken cancellationToken)
    {
        var patientIds = appointments.Where(item => item.PatientUuid.HasValue)
            .Select(item => item.PatientUuid!.Value).Distinct().ToArray();
        var patients = await dbContext.PatientProfiles.AsNoTracking()
            .Where(item => patientIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, cancellationToken);
        var accountIds = patients.Values.Where(item => item.AccountUuid.HasValue)
            .Select(item => item.AccountUuid!.Value).Distinct().ToArray();
        var phones = await dbContext.Accounts.AsNoTracking()
            .Where(item => accountIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, item => item.Phone, cancellationToken);
        var doctorIds = appointments.Where(item => item.DoctorUuid.HasValue)
            .Select(item => item.DoctorUuid!.Value).Distinct().ToArray();
        var doctors = await dbContext.DoctorProfiles.AsNoTracking()
            .Where(item => doctorIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, item => item.Name, cancellationToken);
        var roomIds = appointments.Where(item => item.RoomUuid.HasValue)
            .Select(item => item.RoomUuid!.Value).Distinct().ToArray();
        var rooms = await dbContext.Rooms.AsNoTracking()
            .Where(item => roomIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, item => item.Name, cancellationToken);

        return appointments.Select(item => ToResponse(item, patients, phones, doctors, rooms)).ToList();
    }

    private static string AppointmentCode(Guid uuid) => $"APT-{uuid.ToString("N")[..8].ToUpperInvariant()}";

    private static bool TryGetLocalDay(string? date, out DateTime startUtc, out DateTime endUtc)
    {
        var selected = string.IsNullOrWhiteSpace(date)
            ? DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, GetVietnamTimeZone()))
            : DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed)
                ? parsed : default;
        if (selected == default) { startUtc = endUtc = default; return false; }
        startUtc = new DateTimeOffset(selected.ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(7)).UtcDateTime;
        endUtc = startUtc.AddDays(1);
        return true;
    }

    private static TimeZoneInfo GetVietnamTimeZone()
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById("Asia/Ho_Chi_Minh"); }
        catch (TimeZoneNotFoundException) { return TimeZoneInfo.CreateCustomTimeZone("UTC+7", TimeSpan.FromHours(7), "UTC+7", "UTC+7"); }
    }
}
