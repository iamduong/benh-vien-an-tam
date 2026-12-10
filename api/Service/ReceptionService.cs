using System.Globalization;
using api.Contract;
using api.Contract.Reception;
using api.Lib;
using api.Model;
using api.Model.Enum;
using Microsoft.EntityFrameworkCore;

namespace api.Service;

public sealed class ReceptionService(DBContext dbContext, Insurance insurance)
{
    private static readonly AppointmentStatus[] QueueStatuses =
        [AppointmentStatus.CheckedIn, AppointmentStatus.InProgress];

    private const int LongWaitThresholdMinutes = 20;
    private const int RoomOverloadWaitingThreshold = 3;

    public async Task<(ReceptionOverviewResponse? Data, string? Error)> GetOverviewAsync(
        Guid hospitalUuid,
        string? date,
        CancellationToken cancellationToken)
    {
        if (!TryParseLocalDate(date, out var selectedDate, out var startUtc, out var endUtc))
            return (null, "Ngày tra cứu không hợp lệ.");

        var hospital = await dbContext.Hospitals.AsNoTracking()
            .FirstOrDefaultAsync(item => item.Uuid == hospitalUuid && item.DeletedAt == null, cancellationToken);
        if (hospital is null) return (null, "Không tìm thấy chi nhánh.");

        var appointments = await dbContext.Appointments.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid
                && item.DeletedAt == null
                && item.AppointmentDate >= startUtc
                && item.AppointmentDate < endUtc)
            .OrderBy(item => item.AppointmentDate)
            .ThenBy(item => item.CreatedAt)
            .ToListAsync(cancellationToken);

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

        var allDoctors = await dbContext.DoctorProfiles.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null)
            .OrderBy(item => item.Name)
            .ToDictionaryAsync(item => item.Uuid, cancellationToken);
        var allRooms = await dbContext.Rooms.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null)
            .OrderBy(item => item.Name)
            .ToListAsync(cancellationToken);
        var roomNames = allRooms.ToDictionary(item => item.Uuid, item => item.Name);

        var appointmentIds = appointments.Select(item => item.Uuid).ToArray();
        var appointmentServices = await (
            from detail in dbContext.AppointmentMedicalServices.AsNoTracking()
            join service in dbContext.MedicalServices.AsNoTracking() on detail.MedicalServiceUuid equals service.Uuid into joined
            from service in joined.DefaultIfEmpty()
            where detail.AppointmentUuid.HasValue && appointmentIds.Contains(detail.AppointmentUuid.Value)
            select new { AppointmentUuid = detail.AppointmentUuid!.Value, Name = service == null ? "Dịch vụ" : service.Name }
        ).ToListAsync(cancellationToken);
        var serviceNamesByAppointment = appointmentServices
            .GroupBy(item => item.AppointmentUuid)
            .ToDictionary(group => group.Key, group => group.Select(item => item.Name).ToList());

        var slotIds = appointments.Where(item => item.TimeSlot.HasValue)
            .Select(item => item.TimeSlot!.Value).Distinct().ToArray();
        var slotMap = await dbContext.TimeWorkings.AsNoTracking()
            .Where(item => slotIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, cancellationToken);

        var targetDayOfWeek = (int)selectedDate.DayOfWeek;
        var localNow = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, GetVietnamTimeZone());
        var isToday = selectedDate == DateOnly.FromDateTime(localNow);
        var currentLocalTime = TimeOnly.FromDateTime(localNow);

        var hospitalWorkingsToday = await (
            from hw in dbContext.HospitalWorkings.AsNoTracking()
            join tw in dbContext.TimeWorkings.AsNoTracking() on hw.WorkingUuid equals tw.Uuid
            where hw.HospitalUuid == hospitalUuid
                && tw.DeletedAt == null && tw.Status == BaseStatus.Active
                && tw.DayOfWeek == targetDayOfWeek
            orderby tw.StartTime
            select tw
        ).Distinct().ToListAsync(cancellationToken);

        var activeShiftUuids = isToday
            ? hospitalWorkingsToday
                .Where(item => item.StartTime <= currentLocalTime && item.EndTime > currentLocalTime)
                .Select(item => item.Uuid)
                .ToHashSet()
            : [];

        var currentShiftLabel = activeShiftUuids.Count > 0
            ? string.Join(", ", hospitalWorkingsToday
                .Where(item => activeShiftUuids.Contains(item.Uuid))
                .Select(FormatShift))
            : (isToday ? "Ngoài khung giờ ca trực" : $"Lịch ngày {selectedDate:dd/MM/yyyy}");

        var doctorAssignmentsToday = await (
            from assignment in dbContext.DoctorWorkingHours.AsNoTracking()
            join schedule in dbContext.DoctorSchedules.AsNoTracking() on assignment.DoctorScheduleUuid equals schedule.Uuid
            join doctor in dbContext.DoctorProfiles.AsNoTracking() on schedule.DoctorUuid equals doctor.Uuid
            join working in dbContext.TimeWorkings.AsNoTracking() on assignment.WorkingHourUuid equals working.Uuid
            where doctor.HospitalUuid == hospitalUuid && doctor.DeletedAt == null
                && working.DeletedAt == null && working.Status == BaseStatus.Active
                && working.DayOfWeek == targetDayOfWeek
            orderby working.StartTime, doctor.Name
            select new
            {
                doctor.Uuid,
                doctor.Name,
                doctor.Specialty,
                doctor.DepartmentDisplay,
                assignment.RoomUuid,
                assignment.WorkingHourUuid,
                working.StartTime,
                working.EndTime
            }
        ).ToListAsync(cancellationToken);

        var nowUtc = DateTime.UtcNow;
        var overviewAppointments = appointments.Select(item =>
        {
            patients.TryGetValue(item.PatientUuid ?? Guid.Empty, out var patient);
            var accountPhone = patient?.AccountUuid is Guid accountUuid ? phones.GetValueOrDefault(accountUuid) : null;
            var phone = !string.IsNullOrWhiteSpace(item.PatientPhone) ? item.PatientPhone : accountPhone ?? string.Empty;
            var doctorName = item.DoctorUuid.HasValue && allDoctors.TryGetValue(item.DoctorUuid.Value, out var doc)
                ? doc.Name
                : null;
            var roomName = item.RoomUuid.HasValue ? roomNames.GetValueOrDefault(item.RoomUuid.Value) : null;
            var services = serviceNamesByAppointment.GetValueOrDefault(item.Uuid);
            var type = services is { Count: > 0 } ? "Service" : item.DoctorUuid.HasValue ? "Doctor" : "Hospital";
            var targetName = services is { Count: > 0 }
                ? string.Join(", ", services)
                : doctorName ?? "Khám tại bệnh viện";
            var timeSlotLabel = item.TimeSlot.HasValue && slotMap.TryGetValue(item.TimeSlot.Value, out var tw)
                ? FormatShift(tw)
                : string.Empty;

            var waitMinutes = 0;
            if (isToday && item.Status == AppointmentStatus.CheckedIn)
                waitMinutes = (int)Math.Max(0, Math.Floor((nowUtc - item.UpdatedAt).TotalMinutes));
            else if (isToday && item.Status == AppointmentStatus.Approved && nowUtc > item.AppointmentDate)
                waitMinutes = (int)Math.Max(0, Math.Floor((nowUtc - item.AppointmentDate).TotalMinutes));

            var isLongWait = isToday
                && item.Status is AppointmentStatus.CheckedIn or AppointmentStatus.Approved
                && waitMinutes >= LongWaitThresholdMinutes;

            return new ReceptionOverviewAppointmentResponse
            {
                Uuid = item.Uuid,
                Code = AppointmentCode(item.Uuid),
                PatientName = item.PatientName,
                MedicalCode = NormalizeMedicalCode(patient?.MedicalCode ?? item.MedicalCode),
                Phone = phone,
                Gender = item.Gender.ToString(),
                AppointmentDate = item.AppointmentDate,
                TimeSlotLabel = timeSlotLabel,
                Type = type,
                TargetName = targetName,
                Status = item.Status.ToString(),
                DoctorUuid = item.DoctorUuid,
                DoctorName = doctorName,
                RoomUuid = item.RoomUuid,
                RoomName = roomName,
                Note = item.Note,
                IsWalkIn = item.PatientUuid is null,
                WaitMinutes = waitMinutes,
                IsLongWait = isLongWait,
                CreatedAt = item.CreatedAt,
                UpdatedAt = item.UpdatedAt
            };
        }).ToList();

        var roomStatuses = allRooms.Select(room =>
        {
            var roomAppointments = overviewAppointments.Where(item => item.RoomUuid == room.Uuid).ToList();
            var waitingCount = roomAppointments.Count(item => item.Status == nameof(AppointmentStatus.CheckedIn));
            var inProgressCount = roomAppointments.Count(item => item.Status == nameof(AppointmentStatus.InProgress));
            var doneCount = roomAppointments.Count(item => item.Status == nameof(AppointmentStatus.Done));
            var roomDoctors = doctorAssignmentsToday
                .Where(item => item.RoomUuid == room.Uuid)
                .Select(item => new ReceptionRoomDoctorResponse
                {
                    DoctorUuid = item.Uuid,
                    DoctorName = item.Name,
                    Specialty = item.Specialty,
                    ShiftLabel = FormatShift(item.StartTime, item.EndTime),
                    IsOnDutyNow = activeShiftUuids.Contains(item.WorkingHourUuid)
                })
                .ToList();

            var isInactive = room.Status is RoomStatus.Maintenance or RoomStatus.Disabled;
            var isOverloaded = waitingCount >= RoomOverloadWaitingThreshold
                || waitingCount + inProgressCount >= RoomOverloadWaitingThreshold + 1
                || (isInactive && waitingCount + inProgressCount > 0);
            var loadStatus = isInactive
                ? "Inactive"
                : isOverloaded
                    ? "Overloaded"
                    : (waitingCount >= 2 || inProgressCount > 0)
                        ? "Busy"
                        : "Normal";

            return new ReceptionRoomStatusResponse
            {
                Uuid = room.Uuid,
                Name = room.Name,
                Status = room.Status.ToString(),
                WaitingCount = waitingCount,
                InProgressCount = inProgressCount,
                DoneCount = doneCount,
                IsOverloaded = isOverloaded,
                LoadStatus = loadStatus,
                ScheduledDoctors = roomDoctors
            };
        }).ToList();

        var activeDoctorIds = doctorAssignmentsToday.Select(item => item.Uuid)
            .Concat(appointments.Where(item => item.DoctorUuid.HasValue).Select(item => item.DoctorUuid!.Value))
            .Distinct()
            .ToArray();

        var workingDoctors = activeDoctorIds
            .Where(id => allDoctors.ContainsKey(id))
            .Select(doctorUuid =>
            {
                var doctor = allDoctors[doctorUuid];
                var shifts = doctorAssignmentsToday.Where(item => item.Uuid == doctorUuid).ToList();
                var activeShift = shifts.FirstOrDefault(item => activeShiftUuids.Contains(item.WorkingHourUuid));
                var primaryShift = activeShift ?? shifts.FirstOrDefault();
                var isOnDutyNow = activeShift is not null;

                var relatedAppointments = appointments.Where(item =>
                    item.DoctorUuid == doctorUuid ||
                    (item.DoctorUuid == null && item.RoomUuid.HasValue && item.TimeSlot.HasValue &&
                     shifts.Any(s => s.RoomUuid == item.RoomUuid.Value && s.WorkingHourUuid == item.TimeSlot.Value)))
                    .ToList();

                var waitingCount = relatedAppointments.Count(item => item.Status == AppointmentStatus.CheckedIn);
                var inProgressCount = relatedAppointments.Count(item => item.Status == AppointmentStatus.InProgress);
                var doneCount = relatedAppointments.Count(item => item.Status == AppointmentStatus.Done);
                var workState = inProgressCount > 0 ? "Examining" : isOnDutyNow ? "Ready" : "Scheduled";

                return new ReceptionWorkingDoctorResponse
                {
                    DoctorUuid = doctorUuid,
                    DoctorName = doctor.Name,
                    Specialty = doctor.Specialty,
                    DepartmentDisplay = doctor.DepartmentDisplay,
                    ShiftLabels = shifts.Select(item => FormatShift(item.StartTime, item.EndTime)).Distinct().ToList(),
                    CurrentRoomUuid = primaryShift?.RoomUuid,
                    CurrentRoomName = primaryShift is not null ? roomNames.GetValueOrDefault(primaryShift.RoomUuid) : null,
                    IsOnDutyNow = isOnDutyNow,
                    WaitingCount = waitingCount,
                    InProgressCount = inProgressCount,
                    DoneCount = doneCount,
                    TotalTodayCount = relatedAppointments.Count,
                    WorkState = workState
                };
            })
            .OrderByDescending(item => item.IsOnDutyNow)
            .ThenByDescending(item => item.InProgressCount)
            .ThenByDescending(item => item.WaitingCount)
            .ThenBy(item => item.DoctorName, StringComparer.CurrentCultureIgnoreCase)
            .ToList();

        var summary = new ReceptionOverviewSummaryResponse
        {
            TotalAppointments = overviewAppointments.Count,
            PendingCount = overviewAppointments.Count(item => item.Status == nameof(AppointmentStatus.Pending)),
            UnconfirmedCount = overviewAppointments.Count(item => item.Status == nameof(AppointmentStatus.Unconfirmed)),
            ApprovedCount = overviewAppointments.Count(item => item.Status == nameof(AppointmentStatus.Approved)),
            CheckedInCount = overviewAppointments.Count(item => item.Status == nameof(AppointmentStatus.CheckedIn)),
            InProgressCount = overviewAppointments.Count(item => item.Status == nameof(AppointmentStatus.InProgress)),
            DoneCount = overviewAppointments.Count(item => item.Status == nameof(AppointmentStatus.Done)),
            CancelledCount = overviewAppointments.Count(item => item.Status == nameof(AppointmentStatus.Cancelled)),
            WalkInCount = overviewAppointments.Count(item => item.IsWalkIn),
            LongWaitCount = overviewAppointments.Count(item => item.IsLongWait)
        };

        var warnings = BuildReceptionWarnings(overviewAppointments, roomStatuses, summary);

        return (new ReceptionOverviewResponse
        {
            HospitalUuid = hospitalUuid,
            HospitalName = hospital.Name,
            Date = selectedDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            IsToday = isToday,
            CurrentShiftLabel = currentShiftLabel,
            LongWaitThresholdMinutes = LongWaitThresholdMinutes,
            RoomOverloadWaitingThreshold = RoomOverloadWaitingThreshold,
            GeneratedAt = nowUtc,
            Summary = summary,
            Appointments = overviewAppointments,
            Rooms = roomStatuses,
            WorkingDoctors = workingDoctors,
            Warnings = warnings
        }, null);
    }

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
            MedicalCode = NormalizeMedicalCode(appointment.MedicalCode),
            Gender = appointment.Gender.ToString(),
            AppointmentDate = appointment.AppointmentDate,
            Status = appointment.Status.ToString(),
            DoctorUuid = appointment.DoctorUuid,
            RoomUuid = room.Uuid,
            RoomName = room.Name,
            Note = appointment.Note
        }, null, 200);
    }

    private ReceptionAppointmentResponse ToResponse(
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
            MedicalCode = NormalizeMedicalCode(patient?.MedicalCode ?? item.MedicalCode),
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

    private string NormalizeMedicalCode(string? medicalCode)
    {
        if (string.IsNullOrWhiteSpace(medicalCode)) return string.Empty;

        try
        {
            return insurance.ValidateIdentity(medicalCode).Medical.InsuranceCardCode;
        }
        catch (InvalidException)
        {
            return string.Empty;
        }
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

    private static List<ReceptionWarningResponse> BuildReceptionWarnings(
        IReadOnlyCollection<ReceptionOverviewAppointmentResponse> appointments,
        IReadOnlyCollection<ReceptionRoomStatusResponse> rooms,
        ReceptionOverviewSummaryResponse summary)
    {
        var warnings = new List<ReceptionWarningResponse>();

        var longWaitCheckedIn = appointments
            .Where(item => item.Status == nameof(AppointmentStatus.CheckedIn) && item.IsLongWait)
            .OrderByDescending(item => item.WaitMinutes)
            .ToList();
        if (longWaitCheckedIn.Count > 0)
        {
            var top = longWaitCheckedIn.Take(2)
                .Select(item => $"{item.PatientName} ({item.RoomName ?? "Chưa rõ phòng"} · {item.WaitMinutes} phút)");
            warnings.Add(new ReceptionWarningResponse
            {
                Type = "long_wait",
                Severity = "high",
                Title = "Bệnh nhân đã check-in chờ lâu",
                Message = $"{longWaitCheckedIn.Count} bệnh nhân đã check-in chờ từ {LongWaitThresholdMinutes} phút trở lên: {string.Join(", ", top)}.",
                Count = longWaitCheckedIn.Count,
                TargetTab = "CheckedIn"
            });
        }

        var lateApproved = appointments
            .Where(item => item.Status == nameof(AppointmentStatus.Approved) && item.IsLongWait)
            .OrderByDescending(item => item.WaitMinutes)
            .ToList();
        if (lateApproved.Count > 0)
        {
            var top = lateApproved.Take(2)
                .Select(item => $"{item.PatientName} (trễ {item.WaitMinutes} phút)");
            warnings.Add(new ReceptionWarningResponse
            {
                Type = "long_wait",
                Severity = "medium",
                Title = "Lịch hẹn quá giờ chưa check-in",
                Message = $"{lateApproved.Count} lịch đã xác nhận quá giờ hẹn từ {LongWaitThresholdMinutes} phút trở lên: {string.Join(", ", top)}.",
                Count = lateApproved.Count,
                TargetTab = "Approved"
            });
        }

        var unconfirmedTotal = summary.PendingCount + summary.UnconfirmedCount;
        if (unconfirmedTotal > 0)
        {
            warnings.Add(new ReceptionWarningResponse
            {
                Type = "unconfirmed",
                Severity = summary.UnconfirmedCount > 0 ? "high" : "medium",
                Title = "Lịch hẹn chưa xác nhận trong ngày",
                Message = $"Có {unconfirmedTotal} lịch chưa hoàn tất xác nhận ({summary.PendingCount} chờ duyệt, {summary.UnconfirmedCount} không xác nhận).",
                Count = unconfirmedTotal,
                TargetTab = "UnconfirmedGroup"
            });
        }

        var overloadedRooms = rooms
            .Where(item => item.LoadStatus == "Overloaded")
            .OrderByDescending(item => item.WaitingCount + item.InProgressCount)
            .ToList();
        if (overloadedRooms.Count > 0)
        {
            var topRooms = overloadedRooms.Take(3)
                .Select(item => $"{item.Name} ({item.WaitingCount} chờ, {item.InProgressCount} đang khám)");
            warnings.Add(new ReceptionWarningResponse
            {
                Type = "room_overload",
                Severity = "high",
                Title = "Phòng khám đang quá tải",
                Message = $"{overloadedRooms.Count} phòng vượt ngưỡng tải (≥ {RoomOverloadWaitingThreshold} bệnh nhân chờ): {string.Join(", ", topRooms)}.",
                Count = overloadedRooms.Count,
                TargetTab = "Rooms"
            });
        }

        var inactiveWithPatients = rooms
            .Where(item => item.LoadStatus == "Inactive" && (item.WaitingCount + item.InProgressCount) > 0)
            .ToList();
        if (inactiveWithPatients.Count > 0)
        {
            var names = string.Join(", ", inactiveWithPatients.Select(item => item.Name));
            warnings.Add(new ReceptionWarningResponse
            {
                Type = "room_issue",
                Severity = "high",
                Title = "Phòng tạm ngưng vẫn còn bệnh nhân",
                Message = $"Phòng {names} đang bảo trì hoặc tạm ngưng nhưng vẫn còn người bệnh cần điều phối lại.",
                Count = inactiveWithPatients.Count,
                TargetTab = "Rooms"
            });
        }

        return warnings;
    }

    private static string FormatShift(TimeWorking working) => FormatShift(working.StartTime, working.EndTime);

    private static string FormatShift(TimeOnly start, TimeOnly end) => $"{start:HH\\:mm} - {end:HH\\:mm}";

    private static string AppointmentCode(Guid uuid) => $"APT-{uuid.ToString("N")[..8].ToUpperInvariant()}";

    private static bool TryGetLocalDay(string? date, out DateTime startUtc, out DateTime endUtc) =>
        TryParseLocalDate(date, out _, out startUtc, out endUtc);

    private static bool TryParseLocalDate(
        string? date,
        out DateOnly selected,
        out DateTime startUtc,
        out DateTime endUtc)
    {
        selected = string.IsNullOrWhiteSpace(date)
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
