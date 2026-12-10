using api.Contract.SystemReport;
using api.Lib;
using api.Model;
using api.Model.Enum;
using Microsoft.EntityFrameworkCore;

namespace api.Service;

public sealed class SystemReportService(
    DBContext dbContext,
    SystemTelemetryService telemetryService)
{
    public async Task<SystemReportResponse> GetSystemReportAsync(
        DateOnly? from,
        DateOnly? to,
        Guid? hospitalUuid,
        Guid? medicalServiceUuid,
        AppointmentStatus? appointmentStatus,
        PrescriptionStatus? prescriptionStatus,
        string? groupBy,
        string? search,
        CancellationToken cancellationToken)
    {
        var vietnamToday = DateOnly.FromDateTime(DateTime.UtcNow.AddHours(7));
        var selectedTo = to ?? vietnamToday;
        var selectedFrom = from ?? selectedTo.AddDays(-29);
        var normalizedGroupBy = string.Equals(groupBy, "month", StringComparison.OrdinalIgnoreCase)
            ? "month"
            : "day";
        var normalizedSearch = search?.Trim() ?? string.Empty;
        var keyword = normalizedSearch.ToLowerInvariant();

        var startUtc = new DateTimeOffset(
            selectedFrom.ToDateTime(TimeOnly.MinValue),
            TimeSpan.FromHours(7)).UtcDateTime;
        var endUtc = new DateTimeOffset(
            selectedTo.AddDays(1).ToDateTime(TimeOnly.MinValue),
            TimeSpan.FromHours(7)).UtcDateTime;

        // 1. Load reference catalogs
        var hospitals = await dbContext.Hospitals.AsNoTracking()
            .OrderBy(h => h.Name)
            .ToListAsync(cancellationToken);
        var activeHospitals = hospitals.Where(h => h.DeletedAt == null).ToList();
        var hospitalNameByUuid = hospitals.ToDictionary(h => h.Uuid, h => h.Name);

        var medicalServices = await dbContext.MedicalServices.AsNoTracking()
            .OrderBy(s => s.Name)
            .ToListAsync(cancellationToken);
        var activeMedicalServices = medicalServices.Where(s => s.DeletedAt == null).ToList();

        var hospitalMedicalServices = await dbContext.HospitalMedicalServices.AsNoTracking()
            .ToListAsync(cancellationToken);

        var accounts = await dbContext.Accounts.AsNoTracking().ToListAsync(cancellationToken);
        var roles = await dbContext.Roles.AsNoTracking().OrderBy(r => r.Name).ToListAsync(cancellationToken);
        var permissions = await dbContext.Permissions.AsNoTracking().ToListAsync(cancellationToken);
        var rolePermissions = await dbContext.RolePermissions.AsNoTracking().ToListAsync(cancellationToken);
        var patientProfiles = await dbContext.PatientProfiles.AsNoTracking().ToListAsync(cancellationToken);
        var doctorProfiles = await dbContext.DoctorProfiles.AsNoTracking().ToListAsync(cancellationToken);
        var rooms = await dbContext.Rooms.AsNoTracking().ToListAsync(cancellationToken);
        var medicines = await dbContext.Medicines.AsNoTracking().ToListAsync(cancellationToken);
        var providers = await dbContext.Providers.AsNoTracking().ToListAsync(cancellationToken);

        // 2. Load appointments in period
        var appointmentsQuery = dbContext.Appointments.AsNoTracking()
            .Where(a => a.DeletedAt == null && a.AppointmentDate >= startUtc && a.AppointmentDate < endUtc);
        if (hospitalUuid.HasValue)
        {
            appointmentsQuery = appointmentsQuery.Where(a => a.HospitalUuid == hospitalUuid.Value);
        }
        if (appointmentStatus.HasValue)
        {
            appointmentsQuery = appointmentsQuery.Where(a => a.Status == appointmentStatus.Value);
        }

        var periodAppointments = await appointmentsQuery.ToListAsync(cancellationToken);
        var periodAppointmentUuids = periodAppointments.Select(a => a.Uuid).ToArray();

        // Appointment medical services for period appointments
        var periodApptServices = periodAppointmentUuids.Length > 0
            ? await dbContext.AppointmentMedicalServices.AsNoTracking()
                .Where(ams => ams.AppointmentUuid.HasValue && periodAppointmentUuids.Contains(ams.AppointmentUuid.Value))
                .ToListAsync(cancellationToken)
            : [];

        if (medicalServiceUuid.HasValue)
        {
            var matchedApptUuids = periodApptServices
                .Where(ams => ams.MedicalServiceUuid == medicalServiceUuid.Value && ams.AppointmentUuid.HasValue)
                .Select(ams => ams.AppointmentUuid!.Value)
                .ToHashSet();

            periodAppointments = periodAppointments.Where(a => matchedApptUuids.Contains(a.Uuid)).ToList();
            periodApptServices = periodApptServices
                .Where(ams => ams.MedicalServiceUuid == medicalServiceUuid.Value && ams.AppointmentUuid.HasValue && matchedApptUuids.Contains(ams.AppointmentUuid.Value))
                .ToList();
        }

        // 3. Load prescriptions in period
        var prescriptionsQuery = dbContext.Prescriptions.AsNoTracking()
            .Where(p => p.DeletedAt == null && p.CreatedAt >= startUtc && p.CreatedAt < endUtc);
        if (hospitalUuid.HasValue)
        {
            prescriptionsQuery = prescriptionsQuery.Where(p => p.HospitalUuid == hospitalUuid.Value);
        }
        if (prescriptionStatus.HasValue)
        {
            prescriptionsQuery = prescriptionsQuery.Where(p => p.Status == prescriptionStatus.Value);
        }

        var periodPrescriptions = await prescriptionsQuery.ToListAsync(cancellationToken);
        var periodPrescriptionUuids = periodPrescriptions.Select(p => p.Uuid).ToArray();

        var periodPrescriptionDetails = periodPrescriptionUuids.Length > 0
            ? await dbContext.PrescriptionDetails.AsNoTracking()
                .Where(pd => pd.PrescriptionUuid.HasValue && periodPrescriptionUuids.Contains(pd.PrescriptionUuid.Value))
                .ToListAsync(cancellationToken)
            : [];

        var prescriptionAmountByUuid = periodPrescriptionDetails
            .Where(pd => pd.PrescriptionUuid.HasValue && !pd.IsExternal)
            .GroupBy(pd => pd.PrescriptionUuid!.Value)
            .ToDictionary(g => g.Key, g => g.Sum(d => (long)d.Quantity * d.Price));

        // 4. Load warehouse inventory & tickets
        var inventoryQuery = dbContext.MedicineInventories.AsNoTracking()
            .Where(inv => inv.DeletedAt == null);
        if (hospitalUuid.HasValue)
        {
            inventoryQuery = inventoryQuery.Where(inv => inv.HospitalUuid == hospitalUuid.Value);
        }
        var inventories = await inventoryQuery.ToListAsync(cancellationToken);
        var medicineLookup = medicines.ToDictionary(m => m.Uuid, m => m);

        var importTicketsQuery = dbContext.ImportTickets.AsNoTracking()
            .Where(t => t.DeletedAt == null && t.CreatedAt >= startUtc && t.CreatedAt < endUtc);
        var exportTicketsQuery = dbContext.ExportTickets.AsNoTracking()
            .Where(t => t.DeletedAt == null && t.CreatedAt >= startUtc && t.CreatedAt < endUtc);
        if (hospitalUuid.HasValue)
        {
            importTicketsQuery = importTicketsQuery.Where(t => t.HospitalUuid == hospitalUuid.Value);
            exportTicketsQuery = exportTicketsQuery.Where(t => t.HospitalUuid == hospitalUuid.Value);
        }

        var importTickets = await importTicketsQuery.ToListAsync(cancellationToken);
        var exportTickets = await exportTicketsQuery.ToListAsync(cancellationToken);
        var importTicketUuids = importTickets.Select(t => t.Uuid).ToArray();
        var exportTicketUuids = exportTickets.Select(t => t.Uuid).ToArray();

        var importDetails = importTicketUuids.Length > 0
            ? await dbContext.ImportTicketDetails.AsNoTracking()
                .Where(d => d.ImportTicketUuid.HasValue && importTicketUuids.Contains(d.ImportTicketUuid.Value))
                .ToListAsync(cancellationToken)
            : [];
        var exportDetails = exportTicketUuids.Length > 0
            ? await dbContext.ExportTicketDetails.AsNoTracking()
                .Where(d => d.ExportTicketUuid.HasValue && exportTicketUuids.Contains(d.ExportTicketUuid.Value))
                .ToListAsync(cancellationToken)
            : [];

        var importAmountByUuid = importDetails
            .Where(d => d.ImportTicketUuid.HasValue)
            .GroupBy(d => d.ImportTicketUuid!.Value)
            .ToDictionary(g => g.Key, g => g.Sum(d => (long)d.Quantity * d.Price));
        var exportAmountByUuid = exportDetails
            .Where(d => d.ExportTicketUuid.HasValue)
            .GroupBy(d => d.ExportTicketUuid!.Value)
            .ToDictionary(g => g.Key, g => g.Sum(d => (long)d.Quantity * d.Price));

        // 5. Compute Summary
        long appointmentRevenue = periodAppointments.Sum(a =>
            a.PaidAmount > 0 ? (long)a.PaidAmount : (a.IsPaid ? (long)a.TotalPrice : 0L));
        long expectedAppointmentTotal = periodAppointments.Sum(a => (long)a.TotalPrice);
        long prescriptionRevenue = periodPrescriptions
            .Where(p => p.Status == PrescriptionStatus.Paid)
            .Sum(p => prescriptionAmountByUuid.GetValueOrDefault(p.Uuid, 0L));
        long unpaidPrescriptionAmount = periodPrescriptions
            .Where(p => p.Status == PrescriptionStatus.Unpaid)
            .Sum(p => prescriptionAmountByUuid.GetValueOrDefault(p.Uuid, 0L));
        long unpaidAppointmentAmount = periodAppointments
            .Where(a => a.Status != AppointmentStatus.Cancelled)
            .Sum(a =>
            {
                var paid = a.PaidAmount > 0 ? a.PaidAmount : (a.IsPaid ? a.TotalPrice : 0);
                return Math.Max(0L, (long)a.TotalPrice - paid);
            });

        var patientAccountUuids = accounts
            .Where(a => a.DeletedAt == null && a.RoleUuid == null)
            .Select(a => a.Uuid)
            .ToHashSet();
        var newPatientsInPeriod = accounts.Count(a =>
            a.DeletedAt == null &&
            a.RoleUuid == null &&
            a.CreatedAt >= startUtc &&
            a.CreatedAt < endUtc);
        var activePatientsInPeriod = periodAppointments
            .Select(a => a.PatientUuid.HasValue
                ? $"p:{a.PatientUuid.Value:N}"
                : (!string.IsNullOrWhiteSpace(a.MedicalCode) ? $"m:{a.MedicalCode.Trim()}" : $"n:{a.PatientName.Trim()}:{a.PatientPhone.Trim()}"))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Count();

        var totalAppts = periodAppointments.Count;
        var doneAppts = periodAppointments.Count(a => a.Status == AppointmentStatus.Done);
        var cancelledAppts = periodAppointments.Count(a => a.Status == AppointmentStatus.Cancelled);

        long totalInventoryValue = inventories.Sum(inv =>
            medicineLookup.TryGetValue(inv.MedicineUuid ?? Guid.Empty, out var med)
                ? (long)Math.Max(inv.Quantity, 0) * med.Price
                : 0L);

        var summary = new SystemReportSummaryDto
        {
            TotalRevenue = appointmentRevenue + prescriptionRevenue,
            AppointmentRevenue = appointmentRevenue,
            PrescriptionRevenue = prescriptionRevenue,
            UnpaidAmount = unpaidAppointmentAmount + unpaidPrescriptionAmount,
            ExpectedAppointmentTotal = expectedAppointmentTotal,
            PaidAppointmentsCount = periodAppointments.Count(a => a.IsPaid || a.PaidAmount > 0),
            UnpaidAppointmentsCount = periodAppointments.Count(a => !a.IsPaid && a.PaidAmount <= 0 && a.Status != AppointmentStatus.Cancelled),

            TotalPatients = Math.Max(patientProfiles.Count, patientAccountUuids.Count),
            NewPatientsInPeriod = newPatientsInPeriod,
            ActivePatientsInPeriod = activePatientsInPeriod,

            TotalAppointments = totalAppts,
            PendingAppointments = periodAppointments.Count(a => a.Status == AppointmentStatus.Pending),
            ApprovedAppointments = periodAppointments.Count(a => a.Status == AppointmentStatus.Approved),
            CheckedInAppointments = periodAppointments.Count(a => a.Status == AppointmentStatus.CheckedIn),
            InProgressAppointments = periodAppointments.Count(a => a.Status == AppointmentStatus.InProgress),
            DoneAppointments = doneAppts,
            CancelledAppointments = cancelledAppts,
            UnconfirmedAppointments = periodAppointments.Count(a => a.Status == AppointmentStatus.Unconfirmed),
            CompletionRate = totalAppts > 0 ? Math.Round(doneAppts * 100.0 / totalAppts, 1) : 0,
            CancellationRate = totalAppts > 0 ? Math.Round(cancelledAppts * 100.0 / totalAppts, 1) : 0,

            TotalInventoryItems = inventories.Count,
            TotalInventoryQuantity = inventories.Sum(inv => (long)inv.Quantity),
            TotalInventoryValue = totalInventoryValue,
            LowStockCount = inventories.Count(inv => inv.Quantity > 0 && inv.Quantity <= inv.MinimumQuantity),
            OutOfStockCount = inventories.Count(inv => inv.Quantity <= 0),
            ImportTicketsCount = importTickets.Count,
            ConfirmedImportValue = importTickets
                .Where(t => t.Status == ImportTicketStatus.Confirmed)
                .Sum(t => importAmountByUuid.GetValueOrDefault(t.Uuid, 0L)),
            ExportTicketsCount = exportTickets.Count,
            ConfirmedExportValue = exportTickets
                .Where(t => t.Status == ExportTicketStatus.Confirmed)
                .Sum(t => exportAmountByUuid.GetValueOrDefault(t.Uuid, 0L)),
            PendingTicketsCount = importTickets.Count(t => t.Status == ImportTicketStatus.Pending)
                + exportTickets.Count(t => t.Status == ExportTicketStatus.Pending),
            ActiveProvidersCount = providers.Count(p => p.DeletedAt == null && p.Status == ProviderStatus.Active)
        };

        // 6. Report By Branch
        var targetHospitals = hospitalUuid.HasValue
            ? activeHospitals.Where(h => h.Uuid == hospitalUuid.Value).ToList()
            : activeHospitals;

        var byBranch = targetHospitals
            .Select(h =>
            {
                var hAppts = periodAppointments.Where(a => a.HospitalUuid == h.Uuid).ToList();
                var hRx = periodPrescriptions.Where(p => p.HospitalUuid == h.Uuid).ToList();
                var hInv = inventories.Where(inv => inv.HospitalUuid == h.Uuid).ToList();
                var hApptRev = hAppts.Sum(a => a.PaidAmount > 0 ? (long)a.PaidAmount : (a.IsPaid ? (long)a.TotalPrice : 0L));
                var hRxRev = hRx
                    .Where(p => p.Status == PrescriptionStatus.Paid)
                    .Sum(p => prescriptionAmountByUuid.GetValueOrDefault(p.Uuid, 0L));
                var hInvValue = hInv.Sum(inv =>
                    medicineLookup.TryGetValue(inv.MedicineUuid ?? Guid.Empty, out var med)
                        ? (long)Math.Max(inv.Quantity, 0) * med.Price
                        : 0L);

                return new BranchReportRowDto
                {
                    HospitalUuid = h.Uuid.ToString(),
                    HospitalName = h.Name,
                    Status = h.Status.ToString(),
                    AppointmentCount = hAppts.Count,
                    DoneCount = hAppts.Count(a => a.Status == AppointmentStatus.Done),
                    CancelledCount = hAppts.Count(a => a.Status == AppointmentStatus.Cancelled),
                    PatientCount = hAppts
                        .Select(a => a.PatientUuid?.ToString() ?? $"{a.PatientName}:{a.PatientPhone}")
                        .Distinct(StringComparer.OrdinalIgnoreCase)
                        .Count(),
                    AppointmentRevenue = hApptRev,
                    PrescriptionRevenue = hRxRev,
                    TotalRevenue = hApptRev + hRxRev,
                    InventorySkuCount = hInv.Count,
                    InventoryValue = hInvValue,
                    LowOrOutStockCount = hInv.Count(inv => inv.Quantity <= inv.MinimumQuantity),
                    StaffCount = accounts.Count(acc => acc.DeletedAt == null && acc.HospitalUuid == h.Uuid && acc.RoleUuid != null)
                };
            })
            .Where(row => string.IsNullOrEmpty(keyword) || row.HospitalName.ToLowerInvariant().Contains(keyword))
            .OrderByDescending(row => row.TotalRevenue)
            .ThenByDescending(row => row.AppointmentCount)
            .ThenBy(row => row.HospitalName)
            .ToList();

        // 7. Report By Medical Service
        var targetServices = medicalServiceUuid.HasValue
            ? activeMedicalServices.Where(s => s.Uuid == medicalServiceUuid.Value).ToList()
            : activeMedicalServices;

        var byService = targetServices
            .Select(s =>
            {
                var usages = periodApptServices.Where(ams => ams.MedicalServiceUuid == s.Uuid).ToList();
                var hCount = hospitalMedicalServices.Count(hms => hms.MedicalServiceUuid == s.Uuid);
                return new ServiceReportRowDto
                {
                    MedicalServiceUuid = s.Uuid.ToString(),
                    ServiceName = s.Name,
                    UnitPrice = s.Price,
                    UsageCount = usages.Count,
                    CompletedCount = usages.Count(u => u.Status == AppointmentMedicalServiceStatus.Completed),
                    InProgressCount = usages.Count(u => u.Status == AppointmentMedicalServiceStatus.InProgress),
                    TotalRevenue = usages.Sum(u => (long)u.Price),
                    HospitalCount = hCount,
                    Status = s.Status.ToString()
                };
            })
            .Where(row => string.IsNullOrEmpty(keyword) || row.ServiceName.ToLowerInvariant().Contains(keyword))
            .OrderByDescending(row => row.TotalRevenue)
            .ThenByDescending(row => row.UsageCount)
            .ThenBy(row => row.ServiceName)
            .ToList();

        // 8. Report By Time (Day or Month)
        var byTime = BuildTimeSeries(
            selectedFrom,
            selectedTo,
            normalizedGroupBy,
            periodAppointments,
            periodPrescriptions,
            prescriptionAmountByUuid,
            accounts,
            importTickets,
            importAmountByUuid,
            exportTickets,
            exportAmountByUuid);

        // 9. Report By Status
        var byStatus = new SystemReportStatusBreakdownDto
        {
            Appointments = Enum.GetValues<AppointmentStatus>().Select(st =>
            {
                var matched = periodAppointments.Where(a => a.Status == st).ToList();
                return new StatusCountRowDto
                {
                    Status = st.ToString(),
                    Label = GetAppointmentStatusLabel(st),
                    Count = matched.Count,
                    Amount = matched.Sum(a => (long)a.TotalPrice),
                    Percentage = totalAppts > 0 ? Math.Round(matched.Count * 100.0 / totalAppts, 1) : 0
                };
            }).ToList(),
            Prescriptions = Enum.GetValues<PrescriptionStatus>().Select(st =>
            {
                var matched = periodPrescriptions.Where(p => p.Status == st).ToList();
                var totalRx = periodPrescriptions.Count;
                return new StatusCountRowDto
                {
                    Status = st.ToString(),
                    Label = GetPrescriptionStatusLabel(st),
                    Count = matched.Count,
                    Amount = matched.Sum(p => prescriptionAmountByUuid.GetValueOrDefault(p.Uuid, 0L)),
                    Percentage = totalRx > 0 ? Math.Round(matched.Count * 100.0 / totalRx, 1) : 0
                };
            }).ToList(),
            ImportTickets = Enum.GetValues<ImportTicketStatus>().Select(st =>
            {
                var matched = importTickets.Where(t => t.Status == st).ToList();
                var totalImp = importTickets.Count;
                return new StatusCountRowDto
                {
                    Status = st.ToString(),
                    Label = GetTicketStatusLabel(st.ToString()),
                    Count = matched.Count,
                    Amount = matched.Sum(t => importAmountByUuid.GetValueOrDefault(t.Uuid, 0L)),
                    Percentage = totalImp > 0 ? Math.Round(matched.Count * 100.0 / totalImp, 1) : 0
                };
            }).ToList(),
            ExportTickets = Enum.GetValues<ExportTicketStatus>().Select(st =>
            {
                var matched = exportTickets.Where(t => t.Status == st).ToList();
                var totalExp = exportTickets.Count;
                return new StatusCountRowDto
                {
                    Status = st.ToString(),
                    Label = GetTicketStatusLabel(st.ToString()),
                    Count = matched.Count,
                    Amount = matched.Sum(t => exportAmountByUuid.GetValueOrDefault(t.Uuid, 0L)),
                    Percentage = totalExp > 0 ? Math.Round(matched.Count * 100.0 / totalExp, 1) : 0
                };
            }).ToList()
        };

        // 10. Users, Roles, Permissions & Activity History
        var permissionLookup = permissions.ToDictionary(p => p.Uuid, p => p);
        var roleBreakdown = roles
            .Where(r => r.DeletedAt == null)
            .Select(r =>
            {
                var rPerms = rolePermissions.Where(rp => rp.RoleUuid == r.Uuid).ToList();
                var distinctPermNames = rPerms
                    .Where(rp => rp.PermissionUuid.HasValue && permissionLookup.ContainsKey(rp.PermissionUuid.Value))
                    .Select(rp => permissionLookup[rp.PermissionUuid!.Value].Name)
                    .Distinct()
                    .OrderBy(n => n)
                    .ToList();

                return new RoleReportRowDto
                {
                    RoleUuid = r.Uuid.ToString(),
                    RoleName = r.Name,
                    Scope = r.Scope.ToString(),
                    IsDoctor = r.IsDoctor,
                    Status = r.Status.ToString(),
                    AccountCount = accounts.Count(a => a.DeletedAt == null && a.RoleUuid == r.Uuid && (!hospitalUuid.HasValue || a.HospitalUuid == hospitalUuid.Value)),
                    PermissionCount = distinctPermNames.Count,
                    ActionCount = rPerms.Count,
                    PermissionsSummary = distinctPermNames.Count > 0
                        ? string.Join(", ", distinctPermNames.Take(6)) + (distinctPermNames.Count > 6 ? $" (+{distinctPermNames.Count - 6})" : string.Empty)
                        : "Chưa gán quyền"
                };
            })
            .Where(row => string.IsNullOrEmpty(keyword)
                || row.RoleName.ToLowerInvariant().Contains(keyword)
                || row.PermissionsSummary.ToLowerInvariant().Contains(keyword))
            .OrderByDescending(r => r.AccountCount)
            .ThenBy(r => r.RoleName)
            .ToList();

        var recentActivities = BuildActivityHistory(
            startUtc,
            endUtc,
            hospitalUuid,
            keyword,
            accounts,
            roles,
            hospitals,
            hospitalNameByUuid,
            periodAppointments,
            periodPrescriptions,
            importTickets,
            exportTickets);

        var scopedAccounts = hospitalUuid.HasValue
            ? accounts.Where(a => a.HospitalUuid == hospitalUuid.Value).ToList()
            : accounts;

        var usersAndRoles = new SystemReportUsersAndRolesDto
        {
            TotalAccounts = scopedAccounts.Count(a => a.DeletedAt == null),
            ActiveAccounts = scopedAccounts.Count(a => a.DeletedAt == null && a.Status == BaseStatus.Active),
            InactiveAccounts = scopedAccounts.Count(a => a.DeletedAt == null && a.Status == BaseStatus.InActive),
            DeletedAccounts = scopedAccounts.Count(a => a.DeletedAt != null),
            PatientAccounts = scopedAccounts.Count(a => a.DeletedAt == null && a.RoleUuid == null),
            InternalAccounts = scopedAccounts.Count(a => a.DeletedAt == null && a.RoleUuid != null),
            TotalRoles = roles.Count(r => r.DeletedAt == null),
            ActiveRoles = roles.Count(r => r.DeletedAt == null && r.Status == BaseStatus.Active),
            TotalPermissions = permissions.Count,
            TotalRolePermissionAssignments = rolePermissions.Count,
            RoleBreakdown = roleBreakdown,
            RecentActivities = recentActivities
        };

        // 11. Audit Log, API Errors, Payment Errors & Sync Errors
        var auditAndErrors = BuildAuditAndErrors(
            startUtc,
            endUtc,
            hospitalUuid,
            keyword,
            hospitals,
            hospitalNameByUuid,
            rooms,
            accounts,
            roles,
            doctorProfiles,
            medicines,
            inventories,
            periodAppointments,
            periodPrescriptions);

        return new SystemReportResponse
        {
            Filters = new SystemReportFiltersDto
            {
                From = selectedFrom.ToString("yyyy-MM-dd"),
                To = selectedTo.ToString("yyyy-MM-dd"),
                HospitalUuid = hospitalUuid?.ToString(),
                MedicalServiceUuid = medicalServiceUuid?.ToString(),
                AppointmentStatus = appointmentStatus?.ToString(),
                PrescriptionStatus = prescriptionStatus?.ToString(),
                GroupBy = normalizedGroupBy,
                Search = normalizedSearch
            },
            FilterOptions = new SystemReportFilterOptionsDto
            {
                Hospitals = activeHospitals.Select(h => new FilterOptionDto { Uuid = h.Uuid.ToString(), Name = h.Name }).ToList(),
                MedicalServices = activeMedicalServices.Select(s => new FilterOptionDto { Uuid = s.Uuid.ToString(), Name = s.Name }).ToList()
            },
            Summary = summary,
            ByBranch = byBranch,
            ByService = byService,
            ByTime = byTime,
            ByStatus = byStatus,
            UsersAndRoles = usersAndRoles,
            AuditAndErrors = auditAndErrors,
            GeneratedAt = DateTime.UtcNow
        };
    }

    private static List<TimeSeriesReportRowDto> BuildTimeSeries(
        DateOnly from,
        DateOnly to,
        string groupBy,
        List<Appointment> appointments,
        List<Prescription> prescriptions,
        Dictionary<Guid, long> prescriptionAmounts,
        List<Account> accounts,
        List<ImportTicket> imports,
        Dictionary<Guid, long> importAmounts,
        List<ExportTicket> exports,
        Dictionary<Guid, long> exportAmounts)
    {
        var buckets = new Dictionary<string, TimeSeriesReportRowDto>(StringComparer.Ordinal);

        if (groupBy == "month")
        {
            var cursor = new DateOnly(from.Year, from.Month, 1);
            var endMonth = new DateOnly(to.Year, to.Month, 1);
            while (cursor <= endMonth)
            {
                var key = cursor.ToString("yyyy-MM");
                buckets[key] = new TimeSeriesReportRowDto
                {
                    PeriodKey = key,
                    PeriodLabel = cursor.ToString("MM/yyyy")
                };
                cursor = cursor.AddMonths(1);
            }
        }
        else
        {
            var cursor = from;
            while (cursor <= to)
            {
                var key = cursor.ToString("yyyy-MM-dd");
                buckets[key] = new TimeSeriesReportRowDto
                {
                    PeriodKey = key,
                    PeriodLabel = cursor.ToString("dd/MM/yyyy")
                };
                cursor = cursor.AddDays(1);
            }
        }

        string ToBucketKey(DateTime utcDate)
        {
            var vn = utcDate.AddHours(7);
            return groupBy == "month" ? vn.ToString("yyyy-MM") : vn.ToString("yyyy-MM-dd");
        }

        foreach (var appt in appointments)
        {
            if (!buckets.TryGetValue(ToBucketKey(appt.AppointmentDate), out var row)) continue;
            row.AppointmentCount++;
            if (appt.Status == AppointmentStatus.Done) row.DoneCount++;
            if (appt.Status == AppointmentStatus.Cancelled) row.CancelledCount++;
            var rev = appt.PaidAmount > 0 ? (long)appt.PaidAmount : (appt.IsPaid ? (long)appt.TotalPrice : 0L);
            row.AppointmentRevenue += rev;
            row.TotalRevenue += rev;
        }

        foreach (var rx in prescriptions)
        {
            if (rx.Status != PrescriptionStatus.Paid) continue;
            if (!buckets.TryGetValue(ToBucketKey(rx.CreatedAt), out var row)) continue;
            var amt = prescriptionAmounts.GetValueOrDefault(rx.Uuid, 0L);
            row.PrescriptionRevenue += amt;
            row.TotalRevenue += amt;
        }

        foreach (var acc in accounts)
        {
            if (acc.DeletedAt != null || acc.RoleUuid != null) continue;
            if (!buckets.TryGetValue(ToBucketKey(acc.CreatedAt), out var row)) continue;
            row.NewPatientsCount++;
        }

        foreach (var imp in imports.Where(t => t.Status == ImportTicketStatus.Confirmed))
        {
            if (!buckets.TryGetValue(ToBucketKey(imp.CreatedAt), out var row)) continue;
            row.ImportValue += importAmounts.GetValueOrDefault(imp.Uuid, 0L);
        }

        foreach (var exp in exports.Where(t => t.Status == ExportTicketStatus.Confirmed))
        {
            if (!buckets.TryGetValue(ToBucketKey(exp.CreatedAt), out var row)) continue;
            row.ExportValue += exportAmounts.GetValueOrDefault(exp.Uuid, 0L);
        }

        return buckets.Values.OrderBy(r => r.PeriodKey).ToList();
    }

    private static List<SystemActivityLogDto> BuildActivityHistory(
        DateTime startUtc,
        DateTime endUtc,
        Guid? hospitalUuid,
        string keyword,
        List<Account> accounts,
        List<Role> roles,
        List<Hospital> hospitals,
        Dictionary<Guid, string> hospitalNameByUuid,
        List<Appointment> periodAppointments,
        List<Prescription> periodPrescriptions,
        List<ImportTicket> importTickets,
        List<ExportTicket> exportTickets)
    {
        var roleNameByUuid = roles.ToDictionary(r => r.Uuid, r => r.Name);
        var activities = new List<SystemActivityLogDto>();

        foreach (var acc in accounts.Where(a =>
            (a.CreatedAt >= startUtc && a.CreatedAt < endUtc) ||
            (a.UpdatedAt >= startUtc && a.UpdatedAt < endUtc)))
        {
            if (hospitalUuid.HasValue && acc.HospitalUuid != hospitalUuid.Value) continue;
            var roleName = acc.RoleUuid.HasValue && roleNameByUuid.TryGetValue(acc.RoleUuid.Value, out var rn) ? rn : "Bệnh nhân";
            var hName = acc.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(acc.HospitalUuid.Value, out var hn) ? hn : "Toàn hệ thống";
            var isNew = Math.Abs((acc.UpdatedAt - acc.CreatedAt).TotalSeconds) < 5;
            activities.Add(new SystemActivityLogDto
            {
                Timestamp = acc.UpdatedAt >= acc.CreatedAt ? acc.UpdatedAt : acc.CreatedAt,
                Category = "Tài khoản",
                Action = acc.DeletedAt.HasValue ? "Xóa tài khoản" : (isNew ? "Tạo tài khoản mới" : "Cập nhật tài khoản"),
                Subject = $"{acc.Phone} ({roleName})",
                HospitalName = hName,
                Status = acc.DeletedAt.HasValue ? "Deleted" : acc.Status.ToString(),
                Detail = string.IsNullOrWhiteSpace(acc.Email) ? $"Vai trò: {roleName}" : $"Email: {acc.Email} · Vai trò: {roleName}"
            });
        }

        foreach (var h in hospitals.Where(x =>
            (!hospitalUuid.HasValue || x.Uuid == hospitalUuid.Value) &&
            ((x.CreatedAt >= startUtc && x.CreatedAt < endUtc) ||
             (x.UpdatedAt >= startUtc && x.UpdatedAt < endUtc))))
        {
            activities.Add(new SystemActivityLogDto
            {
                Timestamp = h.UpdatedAt >= h.CreatedAt ? h.UpdatedAt : h.CreatedAt,
                Category = "Cơ sở y tế",
                Action = h.DeletedAt.HasValue ? "Ngưng cơ sở" : "Cập nhật thông tin chi nhánh",
                Subject = h.Name,
                HospitalName = h.Name,
                Status = h.Status.ToString(),
                Detail = h.Address
            });
        }

        foreach (var appt in periodAppointments.OrderByDescending(a => a.UpdatedAt).Take(40))
        {
            var hName = appt.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(appt.HospitalUuid.Value, out var hn) ? hn : "—";
            activities.Add(new SystemActivityLogDto
            {
                Timestamp = appt.UpdatedAt >= appt.CreatedAt ? appt.UpdatedAt : appt.CreatedAt,
                Category = "Lịch khám",
                Action = $"Trạng thái: {GetAppointmentStatusLabel(appt.Status)}",
                Subject = string.IsNullOrWhiteSpace(appt.MedicalCode) ? appt.PatientName : $"{appt.PatientName} ({appt.MedicalCode})",
                HospitalName = hName,
                Status = appt.Status.ToString(),
                Detail = $"Giờ hẹn: {appt.AppointmentDate.AddHours(7):dd/MM/yyyy HH:mm}"
            });
        }

        foreach (var rx in periodPrescriptions.OrderByDescending(p => p.UpdatedAt).Take(25))
        {
            var hName = rx.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(rx.HospitalUuid.Value, out var hn) ? hn : "—";
            activities.Add(new SystemActivityLogDto
            {
                Timestamp = rx.UpdatedAt >= rx.CreatedAt ? rx.UpdatedAt : rx.CreatedAt,
                Category = "Đơn thuốc",
                Action = $"Đơn thuốc ({GetPrescriptionStatusLabel(rx.Status)})",
                Subject = $"RX-{rx.Uuid.ToString("N")[..8].ToUpperInvariant()}",
                HospitalName = hName,
                Status = rx.Status.ToString(),
                Detail = string.IsNullOrWhiteSpace(rx.Note) ? "Kê đơn điều trị" : rx.Note
            });
        }

        foreach (var imp in importTickets.OrderByDescending(t => t.UpdatedAt).Take(20))
        {
            var hName = imp.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(imp.HospitalUuid.Value, out var hn) ? hn : "—";
            activities.Add(new SystemActivityLogDto
            {
                Timestamp = imp.UpdatedAt >= imp.CreatedAt ? imp.UpdatedAt : imp.CreatedAt,
                Category = "Kho thuốc",
                Action = $"Phiếu nhập ({GetTicketStatusLabel(imp.Status.ToString())})",
                Subject = $"IMP-{imp.Uuid.ToString("N")[..8].ToUpperInvariant()}",
                HospitalName = hName,
                Status = imp.Status.ToString(),
                Detail = string.IsNullOrWhiteSpace(imp.Note) ? "Phiếu nhập kho thuốc" : imp.Note
            });
        }

        foreach (var exp in exportTickets.OrderByDescending(t => t.UpdatedAt).Take(20))
        {
            var hName = exp.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(exp.HospitalUuid.Value, out var hn) ? hn : "—";
            activities.Add(new SystemActivityLogDto
            {
                Timestamp = exp.UpdatedAt >= exp.CreatedAt ? exp.UpdatedAt : exp.CreatedAt,
                Category = "Kho thuốc",
                Action = $"Phiếu xuất ({GetTicketStatusLabel(exp.Status.ToString())})",
                Subject = $"EXP-{exp.Uuid.ToString("N")[..8].ToUpperInvariant()}",
                HospitalName = hName,
                Status = exp.Status.ToString(),
                Detail = string.IsNullOrWhiteSpace(exp.Note) ? "Phiếu xuất kho thuốc" : exp.Note
            });
        }

        return activities
            .Where(item => string.IsNullOrEmpty(keyword)
                || item.Category.ToLowerInvariant().Contains(keyword)
                || item.Action.ToLowerInvariant().Contains(keyword)
                || item.Subject.ToLowerInvariant().Contains(keyword)
                || item.HospitalName.ToLowerInvariant().Contains(keyword)
                || item.Detail.ToLowerInvariant().Contains(keyword))
            .OrderByDescending(a => a.Timestamp)
            .Take(150)
            .ToList();
    }

    private SystemReportAuditAndErrorsDto BuildAuditAndErrors(
        DateTime startUtc,
        DateTime endUtc,
        Guid? hospitalUuid,
        string keyword,
        List<Hospital> hospitals,
        Dictionary<Guid, string> hospitalNameByUuid,
        List<Room> rooms,
        List<Account> accounts,
        List<Role> roles,
        List<DoctorProfile> doctorProfiles,
        List<Medicine> medicines,
        List<MedicineInventory> inventories,
        List<Appointment> periodAppointments,
        List<Prescription> periodPrescriptions)
    {
        var logs = new List<SystemAuditErrorItemDto>();
        var accountPhoneByUuid = accounts.ToDictionary(a => a.Uuid.ToString(), a => a.Phone);

        // 1. Live runtime telemetry (Audit / ApiError / PaymentError / SyncError)
        var runtimeEntries = telemetryService.GetEntries(startUtc, endUtc);
        foreach (var entry in runtimeEntries)
        {
            if (hospitalUuid.HasValue && entry.HospitalUuid.HasValue && entry.HospitalUuid.Value != hospitalUuid.Value)
            {
                continue;
            }

            var actorLabel = accountPhoneByUuid.TryGetValue(entry.ActorUuid, out var phone)
                ? $"{phone} ({entry.ActorRole})"
                : $"{entry.ActorUuid} ({entry.ActorRole})";
            var hName = entry.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(entry.HospitalUuid.Value, out var hn)
                ? hn
                : "Toàn hệ thống";

            logs.Add(new SystemAuditErrorItemDto
            {
                Id = entry.Id,
                Timestamp = entry.Timestamp,
                Category = entry.Category,
                Severity = entry.Severity,
                Method = entry.Method,
                Path = entry.Path,
                StatusCode = entry.StatusCode,
                DurationMs = entry.DurationMs,
                Actor = actorLabel,
                HospitalName = hName,
                Message = entry.Message,
                Source = entry.Source
            });
        }

        // 2. Database-derived Payment Anomalies (PaymentError)
        foreach (var appt in periodAppointments)
        {
            var hName = appt.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(appt.HospitalUuid.Value, out var hn) ? hn : "—";
            if (appt.Status == AppointmentStatus.Done && !appt.IsPaid && appt.TotalPrice > 0)
            {
                logs.Add(new SystemAuditErrorItemDto
                {
                    Id = $"PAY-{appt.Uuid.ToString("N")[..8]}",
                    Timestamp = appt.UpdatedAt,
                    Category = "PaymentError",
                    Severity = "error",
                    Method = "CHECK",
                    Path = $"/api/appointments/{appt.Uuid}",
                    StatusCode = 402,
                    DurationMs = 0,
                    Actor = appt.PatientName,
                    HospitalName = hName,
                    Message = $"Lịch khám đã hoàn thành nhưng chưa thanh toán ({appt.TotalPrice:N0} đ).",
                    Source = "DatabaseCheck"
                });
            }
            else if (appt.IsPaid && appt.TotalPrice > 0 && appt.PaidAmount > 0 && appt.PaidAmount < appt.TotalPrice)
            {
                logs.Add(new SystemAuditErrorItemDto
                {
                    Id = $"PAY-{appt.Uuid.ToString("N")[..8]}",
                    Timestamp = appt.UpdatedAt,
                    Category = "PaymentError",
                    Severity = "warning",
                    Method = "CHECK",
                    Path = $"/api/appointments/{appt.Uuid}",
                    StatusCode = 409,
                    DurationMs = 0,
                    Actor = appt.PatientName,
                    HospitalName = hName,
                    Message = $"Thanh toán thiếu so với tổng hóa đơn: đã trả {appt.PaidAmount:N0} đ / {appt.TotalPrice:N0} đ.",
                    Source = "DatabaseCheck"
                });
            }
        }

        foreach (var rx in periodPrescriptions.Where(p => p.Status == PrescriptionStatus.Unpaid && p.CreatedAt < DateTime.UtcNow.AddDays(-3)))
        {
            var hName = rx.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(rx.HospitalUuid.Value, out var hn) ? hn : "—";
            logs.Add(new SystemAuditErrorItemDto
            {
                Id = $"PAYRX-{rx.Uuid.ToString("N")[..6]}",
                Timestamp = rx.UpdatedAt,
                Category = "PaymentError",
                Severity = "warning",
                Method = "CHECK",
                Path = $"/api/prescriptions/{rx.Uuid}",
                StatusCode = 402,
                DurationMs = 0,
                Actor = "Hệ thống",
                HospitalName = hName,
                Message = $"Đơn thuốc quá 3 ngày chưa hoàn tất thanh toán (Mã đơn {rx.Uuid.ToString("N")[..8].ToUpperInvariant()}).",
                Source = "DatabaseCheck"
            });
        }

        // 3. Database-derived Synchronization & Consistency Anomalies (SyncError)
        var activeHospitalSet = hospitals.Where(h => h.DeletedAt == null && h.Status == BaseStatus.Active).Select(h => h.Uuid).ToHashSet();
        var activeRoomSet = rooms.Where(r => r.DeletedAt == null).Select(r => r.Uuid).ToHashSet();
        var activeMedicineSet = medicines.Where(m => m.DeletedAt == null && m.Status == BaseStatus.Active).Select(m => m.Uuid).ToHashSet();
        var activeRoleSet = roles.Where(r => r.DeletedAt == null && r.Status == BaseStatus.Active).Select(r => r.Uuid).ToHashSet();
        var activeAccountSet = accounts.Where(a => a.DeletedAt == null && a.Status == BaseStatus.Active).Select(a => a.Uuid).ToHashSet();

        foreach (var inv in inventories)
        {
            var hName = inv.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(inv.HospitalUuid.Value, out var hn) ? hn : "—";
            if (inv.Quantity < 0)
            {
                logs.Add(new SystemAuditErrorItemDto
                {
                    Id = $"SYNC-{inv.Uuid.ToString("N")[..8]}",
                    Timestamp = inv.UpdatedAt,
                    Category = "SyncError",
                    Severity = "error",
                    Method = "SYNC",
                    Path = "/api/warehouse/inventory",
                    StatusCode = 409,
                    DurationMs = 0,
                    Actor = "Kho thuốc",
                    HospitalName = hName,
                    Message = $"Tồn kho âm ({inv.Quantity}) cần đồng bộ lại phiếu nhập/xuất.",
                    Source = "DatabaseCheck"
                });
            }
            else if (inv.MedicineUuid.HasValue && !activeMedicineSet.Contains(inv.MedicineUuid.Value))
            {
                logs.Add(new SystemAuditErrorItemDto
                {
                    Id = $"SYNC-{inv.Uuid.ToString("N")[..8]}",
                    Timestamp = inv.UpdatedAt,
                    Category = "SyncError",
                    Severity = "warning",
                    Method = "SYNC",
                    Path = "/api/warehouse/inventory",
                    StatusCode = 409,
                    DurationMs = 0,
                    Actor = "Danh mục thuốc",
                    HospitalName = hName,
                    Message = "Bản ghi tồn kho tham chiếu thuốc đã ngừng hoạt động hoặc bị xóa.",
                    Source = "DatabaseCheck"
                });
            }
        }

        foreach (var appt in periodAppointments)
        {
            var hName = appt.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(appt.HospitalUuid.Value, out var hn) ? hn : "—";
            if (appt.HospitalUuid.HasValue && !activeHospitalSet.Contains(appt.HospitalUuid.Value))
            {
                logs.Add(new SystemAuditErrorItemDto
                {
                    Id = $"SYNC-{appt.Uuid.ToString("N")[..8]}",
                    Timestamp = appt.UpdatedAt,
                    Category = "SyncError",
                    Severity = "warning",
                    Method = "SYNC",
                    Path = $"/api/appointments/{appt.Uuid}",
                    StatusCode = 409,
                    DurationMs = 0,
                    Actor = appt.PatientName,
                    HospitalName = hName,
                    Message = "Lịch khám gắn với chi nhánh không còn hoạt động.",
                    Source = "DatabaseCheck"
                });
            }
            else if (appt.RoomUuid.HasValue && !activeRoomSet.Contains(appt.RoomUuid.Value))
            {
                logs.Add(new SystemAuditErrorItemDto
                {
                    Id = $"SYNC-{appt.Uuid.ToString("N")[..8]}",
                    Timestamp = appt.UpdatedAt,
                    Category = "SyncError",
                    Severity = "warning",
                    Method = "SYNC",
                    Path = $"/api/appointments/{appt.Uuid}",
                    StatusCode = 409,
                    DurationMs = 0,
                    Actor = appt.PatientName,
                    HospitalName = hName,
                    Message = "Lịch khám tham chiếu phòng khám đã bị xóa.",
                    Source = "DatabaseCheck"
                });
            }
        }

        foreach (var doc in doctorProfiles.Where(d => d.DeletedAt == null && (!hospitalUuid.HasValue || d.HospitalUuid == hospitalUuid.Value)))
        {
            if (doc.AccountUuid.HasValue && !activeAccountSet.Contains(doc.AccountUuid.Value))
            {
                var hName = doc.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(doc.HospitalUuid.Value, out var hn) ? hn : "—";
                logs.Add(new SystemAuditErrorItemDto
                {
                    Id = $"SYNCD-{doc.Uuid.ToString("N")[..7]}",
                    Timestamp = doc.UpdatedAt,
                    Category = "SyncError",
                    Severity = "warning",
                    Method = "SYNC",
                    Path = $"/api/doctors/{doc.Uuid}",
                    StatusCode = 409,
                    DurationMs = 0,
                    Actor = doc.Name,
                    HospitalName = hName,
                    Message = $"Hồ sơ bác sĩ '{doc.Name}' đang liên kết với tài khoản bị khóa hoặc đã xóa.",
                    Source = "DatabaseCheck"
                });
            }
        }

        foreach (var acc in accounts.Where(a => a.DeletedAt == null && a.RoleUuid.HasValue && (!hospitalUuid.HasValue || a.HospitalUuid == hospitalUuid.Value)))
        {
            if (!activeRoleSet.Contains(acc.RoleUuid!.Value))
            {
                var hName = acc.HospitalUuid.HasValue && hospitalNameByUuid.TryGetValue(acc.HospitalUuid.Value, out var hn) ? hn : "Toàn hệ thống";
                logs.Add(new SystemAuditErrorItemDto
                {
                    Id = $"SYNCA-{acc.Uuid.ToString("N")[..7]}",
                    Timestamp = acc.UpdatedAt,
                    Category = "SyncError",
                    Severity = "warning",
                    Method = "SYNC",
                    Path = $"/api/admin/accounts/{acc.Uuid}",
                    StatusCode = 409,
                    DurationMs = 0,
                    Actor = acc.Phone,
                    HospitalName = hName,
                    Message = $"Tài khoản {acc.Phone} đang gán vai trò không hoạt động hoặc đã xóa.",
                    Source = "DatabaseCheck"
                });
            }
        }

        var filteredLogs = logs
            .Where(item => string.IsNullOrEmpty(keyword)
                || item.Category.ToLowerInvariant().Contains(keyword)
                || item.Method.ToLowerInvariant().Contains(keyword)
                || item.Path.ToLowerInvariant().Contains(keyword)
                || item.Actor.ToLowerInvariant().Contains(keyword)
                || item.HospitalName.ToLowerInvariant().Contains(keyword)
                || item.Message.ToLowerInvariant().Contains(keyword))
            .OrderByDescending(item => item.Timestamp)
            .Take(200)
            .ToList();

        return new SystemReportAuditAndErrorsDto
        {
            TotalAuditLogs = filteredLogs.Count(x => x.Category == "Audit"),
            ApiErrorsCount = filteredLogs.Count(x => x.Category == "ApiError"),
            PaymentErrorsCount = filteredLogs.Count(x => x.Category == "PaymentError"),
            SyncErrorsCount = filteredLogs.Count(x => x.Category == "SyncError"),
            Logs = filteredLogs
        };
    }

    private static string GetAppointmentStatusLabel(AppointmentStatus status) => status switch
    {
        AppointmentStatus.Pending => "Chờ duyệt",
        AppointmentStatus.Approved => "Đã xác nhận",
        AppointmentStatus.CheckedIn => "Đã check-in",
        AppointmentStatus.InProgress => "Đang khám",
        AppointmentStatus.Done => "Hoàn thành",
        AppointmentStatus.Cancelled => "Đã hủy",
        AppointmentStatus.Unconfirmed => "Không xác nhận",
        _ => status.ToString()
    };

    private static string GetPrescriptionStatusLabel(PrescriptionStatus status) => status switch
    {
        PrescriptionStatus.Unpaid => "Chưa thanh toán",
        PrescriptionStatus.Paid => "Đã thanh toán",
        PrescriptionStatus.Cancelled => "Đã hủy",
        _ => status.ToString()
    };

    private static string GetTicketStatusLabel(string status) => status switch
    {
        "Pending" => "Chờ duyệt",
        "Confirmed" => "Đã xác nhận",
        "Cancelled" => "Đã hủy",
        "Rejected" => "Đã từ chối",
        _ => status
    };
}

