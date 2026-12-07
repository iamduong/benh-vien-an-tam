using api.Contract.Clinical;
using api.Lib;
using api.Model;
using api.Model.Enum;
using Microsoft.EntityFrameworkCore;

namespace api.Service;

public sealed class DoctorDashboardService(DBContext dbContext)
{
    public async Task<DoctorDashboardResponse?> GetDashboardAsync(
        Guid doctorUuid,
        DateOnly? from,
        DateOnly? to,
        string? keyword,
        AppointmentStatus? status,
        CancellationToken cancellationToken)
    {
        var doctor = await dbContext.DoctorProfiles
            .AsNoTracking()
            .FirstOrDefaultAsync(x => x.Uuid == doctorUuid && x.DeletedAt == null, cancellationToken);

        if (doctor is null)
        {
            return null;
        }

        var hospitalName = doctor.HospitalUuid.HasValue
            ? await dbContext.Hospitals
                .AsNoTracking()
                .Where(h => h.Uuid == doctor.HospitalUuid.Value)
                .Select(h => h.Name)
                .FirstOrDefaultAsync(cancellationToken) ?? string.Empty
            : string.Empty;

        var nowUtc = DateTime.UtcNow;
        var vietnamNow = nowUtc.AddHours(7);
        var vietnamToday = DateOnly.FromDateTime(vietnamNow);
        var selectedFrom = from ?? vietnamToday;
        var selectedTo = to ?? selectedFrom;

        var startUtc = new DateTimeOffset(
            selectedFrom.ToDateTime(TimeOnly.MinValue),
            TimeSpan.FromHours(7)).UtcDateTime;
        var endUtc = new DateTimeOffset(
            selectedTo.AddDays(1).ToDateTime(TimeOnly.MinValue),
            TimeSpan.FromHours(7)).UtcDateTime;

        // Strictly scope all data to appointments assigned to this doctor
        // (matching DoctorAppointmentService assignment rule)
        var assignedBaseQuery = dbContext.Appointments
            .AsNoTracking()
            .Where(x => x.DeletedAt == null &&
                (x.DoctorUuid == doctorUuid ||
                 (x.DoctorUuid == null && x.Status == AppointmentStatus.CheckedIn
                    && x.RoomUuid.HasValue && x.TimeSlot.HasValue
                    && dbContext.DoctorWorkingHours.Any(working =>
                        working.RoomUuid == x.RoomUuid
                        && working.WorkingHourUuid == x.TimeSlot
                        && dbContext.DoctorSchedules.Any(schedule =>
                            schedule.Uuid == working.DoctorScheduleUuid
                            && schedule.DoctorUuid == doctorUuid)))));

        var periodAppointments = await assignedBaseQuery
            .Where(x => x.AppointmentDate >= startUtc && x.AppointmentDate < endUtc)
            .OrderBy(x => x.AppointmentDate)
            .ToListAsync(cancellationToken);

        // Upcoming cases: from now (or earlier today if still active/waiting) through next 7 days
        var todayStartUtc = new DateTimeOffset(
            vietnamToday.ToDateTime(TimeOnly.MinValue),
            TimeSpan.FromHours(7)).UtcDateTime;
        var upcomingEndUtc = todayStartUtc.AddDays(8);

        var upcomingRaw = await assignedBaseQuery
            .Where(x =>
                x.AppointmentDate >= todayStartUtc &&
                x.AppointmentDate < upcomingEndUtc &&
                (x.Status == AppointmentStatus.Pending ||
                 x.Status == AppointmentStatus.Approved ||
                 x.Status == AppointmentStatus.CheckedIn ||
                 x.Status == AppointmentStatus.InProgress))
            .OrderBy(x => x.AppointmentDate)
            .Take(20)
            .ToListAsync(cancellationToken);

        var allRoomUuids = periodAppointments
            .Concat(upcomingRaw)
            .Where(x => x.RoomUuid.HasValue)
            .Select(x => x.RoomUuid!.Value)
            .Distinct()
            .ToArray();

        var roomLookup = await dbContext.Rooms
            .AsNoTracking()
            .Where(r => allRoomUuids.Contains(r.Uuid) && r.DeletedAt == null)
            .ToDictionaryAsync(r => r.Uuid, r => r.Name, cancellationToken);

        var periodAppointmentUuids = periodAppointments.Select(x => x.Uuid).ToArray();

        // Services ordered in period appointments belonging to this doctor
        var orderedServices = periodAppointmentUuids.Length > 0
            ? await dbContext.AppointmentMedicalServices
                .AsNoTracking()
                .Where(s => s.AppointmentUuid.HasValue && periodAppointmentUuids.Contains(s.AppointmentUuid.Value))
                .ToListAsync(cancellationToken)
            : [];

        var servicesByAppointment = orderedServices
            .Where(s => s.AppointmentUuid.HasValue)
            .GroupBy(s => s.AppointmentUuid!.Value)
            .ToDictionary(g => g.Key, g => g.Count());

        // Prescriptions issued by this doctor in the selected period
        var doctorPrescriptions = await dbContext.Prescriptions
            .AsNoTracking()
            .Where(p =>
                p.DeletedAt == null &&
                p.DoctorProfileUuid == doctorUuid &&
                ((p.CreatedAt >= startUtc && p.CreatedAt < endUtc) ||
                 (p.AppointmentUuid.HasValue && periodAppointmentUuids.Contains(p.AppointmentUuid.Value))))
            .ToListAsync(cancellationToken);

        var periodPrescriptions = doctorPrescriptions
            .Where(p => p.CreatedAt >= startUtc && p.CreatedAt < endUtc)
            .ToList();

        var appointmentUuidsWithPrescription = doctorPrescriptions
            .Where(p => p.AppointmentUuid.HasValue)
            .Select(p => p.AppointmentUuid!.Value)
            .ToHashSet();

        // Case counts
        var pendingCount = periodAppointments.Count(x => x.Status == AppointmentStatus.Pending);
        var approvedCount = periodAppointments.Count(x => x.Status == AppointmentStatus.Approved);
        var checkedInCount = periodAppointments.Count(x => x.Status == AppointmentStatus.CheckedIn);
        var unconfirmedCount = periodAppointments.Count(x => x.Status == AppointmentStatus.Unconfirmed);
        var inProgressCount = periodAppointments.Count(x => x.Status == AppointmentStatus.InProgress);
        var doneCount = periodAppointments.Count(x => x.Status == AppointmentStatus.Done);
        var cancelledCount = periodAppointments.Count(x => x.Status == AppointmentStatus.Cancelled);

        var caseCounts = new DoctorDashboardCaseCountsDto
        {
            Total = periodAppointments.Count,
            Waiting = pendingCount + approvedCount + checkedInCount + unconfirmedCount,
            PendingCount = pendingCount,
            ApprovedCount = approvedCount,
            CheckedInCount = checkedInCount,
            UnconfirmedCount = unconfirmedCount,
            InProgress = inProgressCount,
            Done = doneCount,
            Cancelled = cancelledCount
        };

        // Patients received (CheckedIn, InProgress, Done)
        var receivedCases = periodAppointments
            .Where(x => x.Status is AppointmentStatus.CheckedIn or AppointmentStatus.InProgress or AppointmentStatus.Done)
            .ToList();

        var distinctPatientsReceived = receivedCases
            .Select(GetPatientIdentityKey)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Count();

        var statistics = new DoctorDashboardStatisticsDto
        {
            PatientsReceived = distinctPatientsReceived,
            TotalReceivedCases = receivedCases.Count,
            PrescriptionsIssued = periodPrescriptions.Count,
            UnpaidPrescriptions = periodPrescriptions.Count(p => p.Status == PrescriptionStatus.Unpaid),
            PaidPrescriptions = periodPrescriptions.Count(p => p.Status == PrescriptionStatus.Paid),
            CancelledPrescriptions = periodPrescriptions.Count(p => p.Status == PrescriptionStatus.Cancelled),
            ServicesOrdered = orderedServices.Count,
            CompletedServices = orderedServices.Count(s => s.Status == AppointmentMedicalServiceStatus.Completed),
            InProgressServices = orderedServices.Count(s => s.Status == AppointmentMedicalServiceStatus.InProgress)
        };

        // Build alerts for delayed or missing-info cases
        var alertMap = new Dictionary<Guid, DoctorCaseAlertDto>();
        foreach (var appt in periodAppointments)
        {
            if (appt.Status == AppointmentStatus.Cancelled) continue;

            var alert = BuildAlert(appt, nowUtc, roomLookup);
            if (alert is not null)
            {
                alertMap[appt.Uuid] = alert;
            }
        }

        // Also check upcoming cases today if outside filtered range
        foreach (var appt in upcomingRaw)
        {
            if (alertMap.ContainsKey(appt.Uuid)) continue;
            var alert = BuildAlert(appt, nowUtc, roomLookup);
            if (alert is not null)
            {
                alertMap[appt.Uuid] = alert;
            }
        }

        var alerts = alertMap.Values
            .OrderByDescending(a => a.Severity == "high")
            .ThenByDescending(a => a.DelayMinutes)
            .ThenBy(a => a.AppointmentAt)
            .ToList();

        // Upcoming cases: prioritize cases that haven't passed > 30 mins or are still waiting/in-progress
        var upcomingCases = upcomingRaw
            .Where(x => x.AppointmentDate >= nowUtc.AddMinutes(-30) || x.Status is AppointmentStatus.CheckedIn or AppointmentStatus.InProgress)
            .Take(10)
            .Select(x => new DoctorUpcomingCaseDto
            {
                Uuid = x.Uuid.ToString(),
                PatientName = x.PatientName,
                MedicalCode = x.MedicalCode,
                PatientPhone = x.PatientPhone,
                AppointmentAt = x.AppointmentDate,
                RoomName = x.RoomUuid.HasValue && roomLookup.TryGetValue(x.RoomUuid.Value, out var rName) ? rName : string.Empty,
                Status = x.Status.ToString(),
                Note = x.Note,
                MinutesUntilStart = (int)Math.Round((x.AppointmentDate - nowUtc).TotalMinutes)
            })
            .ToList();

        // Schedule list (with keyword and status filtering)
        IEnumerable<Appointment> scheduleFiltered = periodAppointments;
        if (status.HasValue)
        {
            scheduleFiltered = scheduleFiltered.Where(x => x.Status == status.Value);
        }

        if (!string.IsNullOrWhiteSpace(keyword))
        {
            var normalized = keyword.Trim().ToLowerInvariant();
            scheduleFiltered = scheduleFiltered.Where(x =>
            {
                var roomName = x.RoomUuid.HasValue && roomLookup.TryGetValue(x.RoomUuid.Value, out var rName)
                    ? rName
                    : string.Empty;
                return x.PatientName.ToLowerInvariant().Contains(normalized)
                    || x.MedicalCode.ToLowerInvariant().Contains(normalized)
                    || x.PatientPhone.ToLowerInvariant().Contains(normalized)
                    || x.Note.ToLowerInvariant().Contains(normalized)
                    || roomName.ToLowerInvariant().Contains(normalized);
            });
        }

        var scheduleRows = scheduleFiltered
            .Select(x => new DoctorScheduleRowDto
            {
                Uuid = x.Uuid.ToString(),
                PatientName = x.PatientName,
                MedicalCode = x.MedicalCode,
                PatientPhone = x.PatientPhone,
                Gender = x.Gender.ToString(),
                AppointmentAt = x.AppointmentDate,
                RoomName = x.RoomUuid.HasValue && roomLookup.TryGetValue(x.RoomUuid.Value, out var rName) ? rName : string.Empty,
                Status = x.Status.ToString(),
                Note = x.Note,
                DoctorNote = x.DoctorNote,
                ServicesCount = servicesByAppointment.GetValueOrDefault(x.Uuid, 0),
                HasPrescription = appointmentUuidsWithPrescription.Contains(x.Uuid),
                AlertType = alertMap.TryGetValue(x.Uuid, out var a) ? a.AlertType : string.Empty
            })
            .ToList();

        // Today's doctor shifts
        var todayDayOfWeek = (int)vietnamToday.DayOfWeek;
        var todayShifts = await (
            from schedule in dbContext.DoctorSchedules.AsNoTracking()
            join working in dbContext.DoctorWorkingHours.AsNoTracking()
                on schedule.Uuid equals working.DoctorScheduleUuid
            join timeWorking in dbContext.TimeWorkings.AsNoTracking()
                on working.WorkingHourUuid equals timeWorking.Uuid
            join room in dbContext.Rooms.AsNoTracking()
                on working.RoomUuid equals room.Uuid into roomJoin
            from room in roomJoin.DefaultIfEmpty()
            where schedule.DoctorUuid == doctorUuid
                && timeWorking.DeletedAt == null
                && timeWorking.Status == BaseStatus.Active
                && timeWorking.DayOfWeek == todayDayOfWeek
            orderby timeWorking.StartTime
            select new DoctorShiftItemDto
            {
                RoomName = room != null ? room.Name : "Chưa phân phòng",
                DayOfWeek = timeWorking.DayOfWeek,
                StartTime = timeWorking.StartTime.ToString("HH:mm"),
                EndTime = timeWorking.EndTime.ToString("HH:mm")
            })
            .ToListAsync(cancellationToken);

        return new DoctorDashboardResponse
        {
            Doctor = new DoctorDashboardProfileDto
            {
                Uuid = doctor.Uuid.ToString(),
                Name = doctor.Name,
                Specialty = doctor.Specialty,
                DepartmentDisplay = doctor.DepartmentDisplay,
                HospitalName = hospitalName,
                Workplace = doctor.Workplace
            },
            Period = new DoctorDashboardPeriodDto
            {
                From = selectedFrom.ToString("yyyy-MM-dd"),
                To = selectedTo.ToString("yyyy-MM-dd")
            },
            CaseCounts = caseCounts,
            Statistics = statistics,
            UpcomingCases = upcomingCases,
            Alerts = alerts,
            Schedule = scheduleRows,
            TodayShifts = todayShifts
        };
    }

    private static string GetPatientIdentityKey(Appointment appt)
    {
        if (appt.PatientUuid.HasValue) return $"p:{appt.PatientUuid.Value:N}";
        if (!string.IsNullOrWhiteSpace(appt.MedicalCode)) return $"m:{appt.MedicalCode.Trim()}";
        if (!string.IsNullOrWhiteSpace(appt.PatientPhone)) return $"t:{appt.PatientPhone.Trim()}";
        return $"n:{appt.PatientName.Trim()}:{appt.Uuid:N}";
    }

    private static DoctorCaseAlertDto? BuildAlert(
        Appointment appt,
        DateTime nowUtc,
        IReadOnlyDictionary<Guid, string> roomLookup)
    {
        var delayMinutes = 0;
        var isDelayed = false;

        if (appt.Status is AppointmentStatus.Pending or AppointmentStatus.Approved or AppointmentStatus.CheckedIn or AppointmentStatus.Unconfirmed)
        {
            var elapsed = (int)Math.Floor((nowUtc - appt.AppointmentDate).TotalMinutes);
            if (elapsed >= 10)
            {
                isDelayed = true;
                delayMinutes = elapsed;
            }
        }
        else if (appt.Status == AppointmentStatus.InProgress)
        {
            var elapsed = (int)Math.Floor((nowUtc - appt.AppointmentDate).TotalMinutes);
            if (elapsed >= 60)
            {
                isDelayed = true;
                delayMinutes = elapsed;
            }
        }

        var missingFields = new List<string>();
        if (string.IsNullOrWhiteSpace(appt.MedicalCode)) missingFields.Add("Mã y tế");
        if (string.IsNullOrWhiteSpace(appt.PatientPhone)) missingFields.Add("Số điện thoại");
        if (!appt.RoomUuid.HasValue) missingFields.Add("Phòng khám");
        if (string.IsNullOrWhiteSpace(appt.Note)) missingFields.Add("Triệu chứng / ghi chú");
        if (appt.Status == AppointmentStatus.Done && string.IsNullOrWhiteSpace(appt.DoctorNote))
        {
            missingFields.Add("Ghi chú chẩn đoán");
        }

        var hasMissing = missingFields.Count > 0;
        if (!isDelayed && !hasMissing) return null;

        var alertType = isDelayed && hasMissing
            ? "Both"
            : isDelayed
                ? "Delayed"
                : "MissingInfo";

        var severity = (isDelayed && delayMinutes >= 20) || (isDelayed && hasMissing) || (!appt.RoomUuid.HasValue && appt.Status is AppointmentStatus.CheckedIn or AppointmentStatus.InProgress)
            ? "high"
            : "medium";

        var messageParts = new List<string>();
        if (isDelayed)
        {
            messageParts.Add(appt.Status == AppointmentStatus.InProgress
                ? $"Ca đang khám kéo dài {delayMinutes} phút kể từ giờ hẹn"
                : $"Trễ {delayMinutes} phút so với giờ hẹn");
        }

        if (hasMissing)
        {
            messageParts.Add($"Thiếu: {string.Join(", ", missingFields)}");
        }

        return new DoctorCaseAlertDto
        {
            AppointmentUuid = appt.Uuid.ToString(),
            PatientName = appt.PatientName,
            MedicalCode = appt.MedicalCode,
            AppointmentAt = appt.AppointmentDate,
            RoomName = appt.RoomUuid.HasValue && roomLookup.TryGetValue(appt.RoomUuid.Value, out var rName) ? rName : string.Empty,
            Status = appt.Status.ToString(),
            AlertType = alertType,
            Severity = severity,
            DelayMinutes = delayMinutes,
            MissingFields = missingFields,
            Message = string.Join(" · ", messageParts)
        };
    }
}

