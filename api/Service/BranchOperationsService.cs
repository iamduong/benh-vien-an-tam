using api.Contract.BranchOperations;
using api.Lib;
using api.Model.Enum;
using Microsoft.EntityFrameworkCore;

namespace api.Service;

public sealed class BranchOperationsService(DBContext db)
{
    public Task<bool> CanReadAsync(Guid accountUuid, Guid hospitalUuid, string permissionSlug, CancellationToken cancellationToken) =>
        (from account in db.Accounts
         join role in db.Roles on account.RoleUuid equals (Guid?)role.Uuid
         join grant in db.RolePermissions on (Guid?)role.Uuid equals grant.RoleUuid
         join permission in db.Permissions on grant.PermissionUuid equals (Guid?)permission.Uuid
         where account.Uuid == accountUuid && account.HospitalUuid == hospitalUuid &&
               account.Status == BaseStatus.Active && account.DeletedAt == null &&
               role.Scope == AccessScope.Hospital && role.Status == BaseStatus.Active && role.DeletedAt == null &&
               grant.Action == PermissionAction.Read && permission.Slug == permissionSlug
         select account.Uuid).AnyAsync(cancellationToken);

    public async Task<BranchOverviewResponse?> GetOverviewAsync(Guid hospitalUuid, CancellationToken cancellationToken)
    {
        var hospital = await db.Hospitals.AsNoTracking()
            .FirstOrDefaultAsync(item => item.Uuid == hospitalUuid && item.DeletedAt == null, cancellationToken);
        if (hospital is null) return null;

        var vietnamNow = DateTime.UtcNow.AddHours(7);
        var todayStart = new DateTime(vietnamNow.Year, vietnamNow.Month, vietnamNow.Day, 0, 0, 0, DateTimeKind.Utc).AddHours(-7);
        var todayEnd = todayStart.AddDays(1);
        var appointments = await db.Appointments.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null)
            .ToListAsync(cancellationToken);
        var doctors = await db.DoctorProfiles.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null)
            .ToListAsync(cancellationToken);
        var rooms = await db.Rooms.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null)
            .ToListAsync(cancellationToken);

        var activeStaff = await db.Accounts.CountAsync(item =>
            item.HospitalUuid == hospitalUuid && item.Status == BaseStatus.Active && item.DeletedAt == null, cancellationToken);
        var doctorCount = doctors.Count;
        var roomSummary = new BranchRoomStatusSummary(
            rooms.Count(item => item.Status == RoomStatus.Available),
            rooms.Count(item => item.Status == RoomStatus.Occupied),
            rooms.Count(item => item.Status == RoomStatus.Maintenance),
            rooms.Count(item => item.Status == RoomStatus.Disabled));

        var inventory = await BuildInventorySummary(hospitalUuid, cancellationToken);
        var topServices = await BuildServiceUsage(hospitalUuid, null, null, cancellationToken);
        var doctorPerformance = await BuildDoctorPerformance(hospitalUuid, null, null, appointments, doctors, cancellationToken);
        var revenue = await BuildRevenue(hospitalUuid, null, null, cancellationToken);
        var todayAppointments = appointments.Count(item => item.AppointmentDate >= todayStart && item.AppointmentDate < todayEnd);
        var warnings = new List<BranchWarning>();
        if (inventory.OutOfStockCount > 0)
            warnings.Add(new BranchWarning("inventory", "high", $"{inventory.OutOfStockCount} loại thuốc đã hết tồn."));
        if (inventory.LowStockCount > 0)
            warnings.Add(new BranchWarning("inventory", "medium", $"{inventory.LowStockCount} loại thuốc sắp hết hoặc dưới mức tối thiểu."));
        if (roomSummary.Maintenance + roomSummary.Disabled > 0)
            warnings.Add(new BranchWarning("room", "medium", $"{roomSummary.Maintenance + roomSummary.Disabled} phòng đang bảo trì hoặc tạm ngưng."));
        var pending = appointments.Count(item => item.Status is AppointmentStatus.Pending or AppointmentStatus.Unconfirmed);
        if (pending > 0)
            warnings.Add(new BranchWarning("appointment", "medium", $"{pending} lịch hẹn đang chờ xác nhận hoặc xử lý."));
        if (todayAppointments == 0)
            warnings.Add(new BranchWarning("appointment", "low", "Không có lịch hẹn nào trong ngày hôm nay."));

        return new BranchOverviewResponse(
            hospitalUuid, hospital.Name, appointments.Count,
            appointments.Where(item => item.PatientUuid.HasValue).Select(item => item.PatientUuid).Distinct().Count(),
            appointments.Count(item => item.Status == AppointmentStatus.Done),
            appointments.Count(item => item.Status == AppointmentStatus.Cancelled),
            appointments.Count(item => item.Status == AppointmentStatus.CheckedIn),
            revenue, topServices.Take(5).ToList(), doctorPerformance.Take(5).ToList(),
            roomSummary, activeStaff, doctorCount, inventory, warnings);
    }

    public async Task<BranchReportResponse?> GetReportAsync(Guid hospitalUuid, DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        if (from > to) return null;
        var utcFrom = ToUtc(from);
        var utcTo = ToUtc(to.AddDays(1));

        var appointments = await db.Appointments.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null &&
                           item.AppointmentDate >= utcFrom && item.AppointmentDate < utcTo)
            .ToListAsync(cancellationToken);
        var doctors = await db.DoctorProfiles.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null)
            .ToListAsync(cancellationToken);
        var rooms = await db.Rooms.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null)
            .ToListAsync(cancellationToken);

        var appointmentRevenue = appointments.Sum(CollectedAppointmentAmount);
        var prescriptionRows = await (
            from prescription in db.Prescriptions
            join detail in db.PrescriptionDetails on prescription.Uuid equals detail.PrescriptionUuid
            where prescription.HospitalUuid == hospitalUuid && prescription.DeletedAt == null &&
                  prescription.Status == PrescriptionStatus.Paid && !detail.IsExternal &&
                  prescription.CreatedAt >= utcFrom && prescription.CreatedAt < utcTo
            select (long)detail.Quantity * detail.Price
        ).ToListAsync(cancellationToken);
        var prescriptionRevenue = prescriptionRows.Sum();

        var daily = appointments
            .GroupBy(item => item.AppointmentDate.AddHours(-7).ToString("yyyy-MM-dd"))
            .ToDictionary(group => group.Key, group => group.Sum(CollectedAppointmentAmount));
        var paidPrescriptionDetails = await (
            from prescription in db.Prescriptions
            join detail in db.PrescriptionDetails on prescription.Uuid equals detail.PrescriptionUuid
            where prescription.HospitalUuid == hospitalUuid && prescription.DeletedAt == null &&
                  prescription.Status == PrescriptionStatus.Paid && !detail.IsExternal &&
                  prescription.CreatedAt >= utcFrom && prescription.CreatedAt < utcTo
            select new { prescription.CreatedAt, Revenue = (long)detail.Quantity * detail.Price }
        ).ToListAsync(cancellationToken);
        var dailyPrescriptions = paidPrescriptionDetails
            .GroupBy(item => item.CreatedAt.AddHours(-7).ToString("yyyy-MM-dd"))
            .ToDictionary(group => group.Key, group => group.Sum(item => item.Revenue));

        var dailyRevenue = new List<BranchRevenuePoint>();
        var monthlyRevenue = new Dictionary<string, (long Appointment, long Prescription)>();
        for (var date = from; date <= to; date = date.AddDays(1))
        {
            var key = date.ToString("yyyy-MM-dd");
            var appointmentAmount = daily.GetValueOrDefault(key);
            var prescriptionAmount = dailyPrescriptions.GetValueOrDefault(key);
            dailyRevenue.Add(new BranchRevenuePoint(key, appointmentAmount, prescriptionAmount, appointmentAmount + prescriptionAmount));
            var month = date.ToString("yyyy-MM");
            if (!monthlyRevenue.ContainsKey(month)) monthlyRevenue[month] = (0, 0);
            var current = monthlyRevenue[month];
            monthlyRevenue[month] = (current.Appointment + appointmentAmount, current.Prescription + prescriptionAmount);
        }

        var monthlyRows = monthlyRevenue.OrderBy(item => item.Key)
            .Select(item => new BranchRevenuePoint(item.Key, item.Value.Appointment, item.Value.Prescription,
                item.Value.Appointment + item.Value.Prescription)).ToList();

        var serviceRows = await BuildServiceUsage(hospitalUuid, utcFrom, utcTo, cancellationToken);
        var doctorRows = await BuildDoctorPerformance(hospitalUuid, utcFrom, utcTo, appointments, doctors, cancellationToken);
        var paymentSources = new[]
        {
            new BranchPaymentSource("Thanh toán lịch hẹn", appointments.Count(item => CollectedAppointmentAmount(item) > 0),
                appointments.Sum(CollectedAppointmentAmount)),
            new BranchPaymentSource("Thanh toán đơn thuốc", prescriptionRows.Count, prescriptionRevenue)
        };

        var statusRows = Enum.GetValues<AppointmentStatus>().Select(status =>
            new BranchStatusCount(StatusLabel(status), appointments.Count(item => item.Status == status))).ToList();
        var eligibleNoShowEnd = DateTime.UtcNow < utcTo ? DateTime.UtcNow : utcTo;
        var estimatedNoShows = appointments.Count(item =>
            item.Status == AppointmentStatus.Approved && item.AppointmentDate < eligibleNoShowEnd);
        statusRows.Add(new BranchStatusCount("Vắng mặt (ước tính)", estimatedNoShows));

        var patientIds = appointments.Where(item => item.PatientUuid.HasValue).Select(item => item.PatientUuid!.Value).Distinct().ToList();
        var priorPatientIds = patientIds.Count == 0 ? new List<Guid>() : await db.Appointments.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null &&
                           item.AppointmentDate < utcFrom && item.PatientUuid.HasValue &&
                           patientIds.Contains(item.PatientUuid!.Value))
            .Select(item => item.PatientUuid!.Value).Distinct().ToListAsync(cancellationToken);
        var firstVisitIds = patientIds.Count == 0 ? new List<Guid>() : await db.Appointments.AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null &&
                           item.PatientUuid.HasValue && patientIds.Contains(item.PatientUuid!.Value))
            .GroupBy(item => item.PatientUuid!.Value)
            .Select(group => new { PatientUuid = group.Key, FirstVisit = group.Min(item => item.AppointmentDate) })
            .Where(item => item.FirstVisit >= utcFrom && item.FirstVisit < utcTo)
            .Select(item => item.PatientUuid)
            .ToListAsync(cancellationToken);
        var newPatients = firstVisitIds.Count;
        var returningPatients = patientIds.Count(item => priorPatientIds.Contains(item));

        var activeStaff = await db.Accounts.CountAsync(item =>
            item.HospitalUuid == hospitalUuid && item.Status == BaseStatus.Active && item.DeletedAt == null, cancellationToken);
        var workingDoctorCount = await (
            from schedule in db.DoctorSchedules
            join doctor in db.DoctorProfiles on schedule.DoctorUuid equals doctor.Uuid
            where doctor.HospitalUuid == hospitalUuid && doctor.DeletedAt == null
            select schedule.DoctorUuid
        ).Distinct().CountAsync(cancellationToken);
        var staff = new BranchStaffReport(activeStaff, doctors.Count, workingDoctorCount);
        var roomSummary = new BranchRoomStatusSummary(
            rooms.Count(item => item.Status == RoomStatus.Available),
            rooms.Count(item => item.Status == RoomStatus.Occupied),
            rooms.Count(item => item.Status == RoomStatus.Maintenance),
            rooms.Count(item => item.Status == RoomStatus.Disabled));

        return new BranchReportResponse(from, to, appointmentRevenue, prescriptionRevenue,
            appointmentRevenue + prescriptionRevenue, dailyRevenue, monthlyRows, serviceRows,
            doctorRows, paymentSources.ToList(), statusRows, new BranchPatientReport(newPatients, returningPatients,
                appointments.Count, patientIds.Count), staff, roomSummary,
            await BuildInventorySummary(hospitalUuid, cancellationToken));
    }

    private async Task<IReadOnlyList<BranchServiceUsage>> BuildServiceUsage(Guid hospitalUuid, DateTime? from, DateTime? to, CancellationToken cancellationToken)
    {
        var query = from detail in db.AppointmentMedicalServices
                    join appointment in db.Appointments on detail.AppointmentUuid equals appointment.Uuid
                    join service in db.MedicalServices on detail.MedicalServiceUuid equals service.Uuid
                    where appointment.HospitalUuid == hospitalUuid && appointment.DeletedAt == null &&
                          service.DeletedAt == null
                    select new { detail, appointment, service };
        if (from.HasValue) query = query.Where(item => item.appointment.AppointmentDate >= from.Value);
        if (to.HasValue) query = query.Where(item => item.appointment.AppointmentDate < to.Value);
        var rows = await query.ToListAsync(cancellationToken);
        return rows.GroupBy(item => item.service.Name)
            .Select(group => new BranchServiceUsage(group.Key, group.Count(),
                group.Sum(item => (long)item.detail.Price)))
            .OrderByDescending(item => item.UsageCount).ThenBy(item => item.Name).ToList();
    }

    private async Task<IReadOnlyList<BranchDoctorPerformance>> BuildDoctorPerformance(
        Guid hospitalUuid, DateTime? from, DateTime? to,
        IReadOnlyCollection<api.Model.Appointment> appointments,
        IReadOnlyCollection<api.Model.DoctorProfile> doctors,
        CancellationToken cancellationToken)
    {
        var scoped = appointments.AsQueryable().Where(item =>
            item.HospitalUuid == hospitalUuid);
        if (from.HasValue) scoped = scoped.Where(item => item.AppointmentDate >= from.Value);
        if (to.HasValue) scoped = scoped.Where(item => item.AppointmentDate < to.Value);
        var rows = scoped.Where(item => item.DoctorUuid.HasValue).GroupBy(item => item.DoctorUuid!.Value)
            .Select(group => new
            {
                DoctorUuid = group.Key,
                Total = group.Count(),
                Done = group.Count(item => item.Status == AppointmentStatus.Done),
                Revenue = group.Sum(CollectedAppointmentAmount)
            }).ToList();
        return rows.Select(row =>
        {
            var name = doctors.FirstOrDefault(item => item.Uuid == row.DoctorUuid)?.Name ?? "Bác sĩ";
            return new BranchDoctorPerformance(name, row.Total, row.Done, row.Revenue,
                row.Total == 0 ? 0 : Math.Round((double)row.Done * 100 / row.Total, 1));
        }).OrderByDescending(item => item.CompletedAppointments).ThenBy(item => item.Name).ToList();
    }

    private async Task<long> BuildRevenue(Guid hospitalUuid, DateTime? from, DateTime? to, CancellationToken cancellationToken)
    {
        var appointments = db.Appointments.AsNoTracking().Where(item =>
            item.HospitalUuid == hospitalUuid && item.DeletedAt == null);
        if (from.HasValue) appointments = appointments.Where(item => item.AppointmentDate >= from.Value);
        if (to.HasValue) appointments = appointments.Where(item => item.AppointmentDate < to.Value);
        var appointmentRevenue = await appointments.SumAsync(item =>
            (long)(item.PaidAmount > 0 ? item.PaidAmount : item.IsPaid ? item.TotalPrice : 0), cancellationToken);
        var prescriptions = from prescription in db.Prescriptions
                            join detail in db.PrescriptionDetails on prescription.Uuid equals detail.PrescriptionUuid
                            where prescription.HospitalUuid == hospitalUuid && prescription.DeletedAt == null &&
                                  prescription.Status == PrescriptionStatus.Paid && !detail.IsExternal
                            select new { prescription.CreatedAt, Revenue = (long)detail.Quantity * detail.Price };
        if (from.HasValue) prescriptions = prescriptions.Where(item => item.CreatedAt >= from.Value);
        if (to.HasValue) prescriptions = prescriptions.Where(item => item.CreatedAt < to.Value);
        return appointmentRevenue + await prescriptions.SumAsync(item => item.Revenue, cancellationToken);
    }

    private async Task<BranchInventorySummary> BuildInventorySummary(Guid hospitalUuid, CancellationToken cancellationToken)
    {
        var rows = await (
            from stock in db.MedicineInventories
            join medicine in db.Medicines on stock.MedicineUuid equals medicine.Uuid
            where stock.HospitalUuid == hospitalUuid && stock.DeletedAt == null && medicine.DeletedAt == null
            select new { stock.Quantity, stock.MinimumQuantity, medicine.Price }
        ).ToListAsync(cancellationToken);
        return new BranchInventorySummary(rows.Count,
            rows.Count(item => item.Quantity > 0 && item.Quantity <= item.MinimumQuantity),
            rows.Count(item => item.Quantity <= 0),
            rows.Sum(item => (long)item.Quantity * item.Price));
    }

    private static long CollectedAppointmentAmount(api.Model.Appointment item) =>
        item.PaidAmount > 0 ? item.PaidAmount : item.IsPaid ? item.TotalPrice : 0;

    private static DateTime ToUtc(DateOnly date) =>
        new DateTimeOffset(date.ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(7)).UtcDateTime;

    private static string StatusLabel(AppointmentStatus status) => status switch
    {
        AppointmentStatus.Pending => "Chờ xác nhận",
        AppointmentStatus.Approved => "Đã duyệt",
        AppointmentStatus.Done => "Hoàn thành",
        AppointmentStatus.Cancelled => "Đã hủy",
        AppointmentStatus.Unconfirmed => "Chưa xác nhận",
        AppointmentStatus.CheckedIn => "Đã check-in",
        AppointmentStatus.InProgress => "Đang khám",
        _ => status.ToString()
    };
}
