using System.Data;
using api.Contract.SystemOverview;
using api.Lib;
using api.Model.Enum;
using Microsoft.EntityFrameworkCore;

namespace api.Service;

public sealed class SystemOverviewService(DBContext db)
{
    public Task<bool> CanReadAsync(Guid accountUuid, CancellationToken cancellationToken)
    {
        return (
            from account in db.Accounts
            join role in db.Roles on account.RoleUuid equals role.Uuid
            join grant in db.RolePermissions on role.Uuid equals grant.RoleUuid
            join permission in db.Permissions on grant.PermissionUuid equals permission.Uuid
            where account.Uuid == accountUuid && account.DeletedAt == null &&
                  account.Status == BaseStatus.Active && role.DeletedAt == null &&
                  role.Status == BaseStatus.Active && role.Scope == AccessScope.System &&
                  grant.Action == PermissionAction.Read &&
                  permission.Slug == "tong-quan-he-thong"
            select account.Uuid
        ).AnyAsync(cancellationToken);
    }

    public async Task<SystemOverviewResponse> GetAsync(CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(
            IsolationLevel.RepeatableRead, cancellationToken);

        var hospitals = db.Hospitals.Where(hospital => hospital.DeletedAt == null);
        var branches = await hospitals.OrderBy(hospital => hospital.Name)
            .Select(hospital => new { hospital.Uuid, hospital.Name })
            .ToListAsync(cancellationToken);

        var accounts = await CountByBranchAsync(db.Accounts
            .Where(account => account.DeletedAt == null)
            .Select(account => account.HospitalUuid), cancellationToken);
        var doctors = await CountByBranchAsync(db.DoctorProfiles
            .Where(doctor => doctor.DeletedAt == null)
            .Select(doctor => doctor.HospitalUuid), cancellationToken);
        var rooms = await CountByBranchAsync(db.Rooms.Select(room => room.HospitalUuid), cancellationToken);
        var departments = await CountByBranchAsync(db.HospitalDepartments
            .Where(item => item.DepartmentUuid != null)
            .Select(item => new { item.HospitalUuid, item.DepartmentUuid }).Distinct()
            .Select(item => item.HospitalUuid), cancellationToken);
        var services = await CountByBranchAsync((
            from item in db.HospitalMedicalServices
            join service in db.MedicalServices on item.MedicalServiceUuid equals service.Uuid
            where service.DeletedAt == null
            select new { item.HospitalUuid, item.MedicalServiceUuid }
        ).Distinct().Select(item => item.HospitalUuid), cancellationToken);

        var appointments = await db.Appointments
            .Where(appointment => appointment.DeletedAt == null)
            .Select(appointment => new
            {
                appointment.HospitalUuid,
                appointment.PatientUuid,
                Collected = appointment.PaidAmount > 0 ? appointment.PaidAmount
                    : appointment.IsPaid ? appointment.TotalPrice : 0
            })
            .GroupBy(appointment => appointment.HospitalUuid)
            .Select(group => new
            {
                HospitalUuid = group.Key,
                Count = group.Count(),
                PatientCount = group.Where(item => item.PatientUuid != null)
                    .Select(item => item.PatientUuid).Distinct().Count(),
                Revenue = group.Sum(item => (long)item.Collected),
                PaymentCount = group.Count(item => item.Collected > 0)
            })
            .ToListAsync(cancellationToken);

        var paidPrescriptions =
            from prescription in db.Prescriptions
            join detail in db.PrescriptionDetails on prescription.Uuid equals detail.PrescriptionUuid
            where prescription.DeletedAt == null && prescription.Status == PrescriptionStatus.Paid &&
                  !detail.IsExternal
            group detail by new { prescription.Uuid, prescription.HospitalUuid } into details
            select new
            {
                details.Key.HospitalUuid,
                Collected = details.Sum(detail => (long)detail.Quantity * detail.Price)
            };
        var prescriptionPayments = await paidPrescriptions
            .GroupBy(prescription => prescription.HospitalUuid)
            .Select(group => new
            {
                HospitalUuid = group.Key,
                Revenue = group.Sum(item => item.Collected),
                PaymentCount = group.Count(item => item.Collected > 0)
            })
            .ToListAsync(cancellationToken);

        var imports = await CountByBranchAsync(db.ImportTickets
            .Where(ticket => ticket.DeletedAt == null && ticket.Status == ImportTicketStatus.Confirmed)
            .Select(ticket => ticket.HospitalUuid), cancellationToken);
        var exports = await CountByBranchAsync(db.ExportTickets
            .Where(ticket => ticket.DeletedAt == null && ticket.Status == ExportTicketStatus.Confirmed)
            .Select(ticket => ticket.HospitalUuid), cancellationToken);

        var inventory = await (
            from stock in db.MedicineInventories
            join medicine in db.Medicines on stock.MedicineUuid equals medicine.Uuid
            join hospital in hospitals on stock.HospitalUuid equals hospital.Uuid
            where stock.DeletedAt == null && medicine.DeletedAt == null && stock.Quantity > 0
            group new { stock, medicine } by hospital.Uuid into items
            select new
            {
                HospitalUuid = items.Key,
                MedicineCount = items.Select(item => item.medicine.Uuid).Distinct().Count(),
                Quantity = items.Sum(item => (long)item.stock.Quantity),
                Value = items.Sum(item => (long)item.stock.Quantity * item.medicine.Price)
            }
        ).ToDictionaryAsync(item => item.HospitalUuid, cancellationToken);

        var appointmentLookup = appointments.ToLookup(item => item.HospitalUuid);
        var prescriptionLookup = prescriptionPayments.ToLookup(item => item.HospitalUuid);
        var branchRows = branches.Select(branch =>
        {
            var uuid = branch.Uuid;
            var appointment = appointmentLookup[uuid].SingleOrDefault();
            var prescription = prescriptionLookup[uuid].SingleOrDefault();
            var stock = inventory.GetValueOrDefault(uuid);

            return new SystemOverviewBranch(
                uuid, branch.Name, accounts.ByBranch[uuid].SingleOrDefault(),
                doctors.ByBranch[uuid].SingleOrDefault(), appointment?.PatientCount ?? 0,
                appointment?.Count ?? 0, stock?.MedicineCount ?? 0,
                departments.ByBranch[uuid].SingleOrDefault(), rooms.ByBranch[uuid].SingleOrDefault(),
                services.ByBranch[uuid].SingleOrDefault(), stock?.Quantity ?? 0, stock?.Value ?? 0,
                (appointment?.Revenue ?? 0) + (prescription?.Revenue ?? 0),
                (appointment?.PaymentCount ?? 0) + (prescription?.PaymentCount ?? 0) +
                    imports.ByBranch[uuid].SingleOrDefault() + exports.ByBranch[uuid].SingleOrDefault());
        }).ToList();

        var response = new SystemOverviewResponse(
            branches.Count, accounts.Total, doctors.Total,
            await db.PatientProfiles.CountAsync(cancellationToken),
            appointments.Sum(item => item.Count),
            await db.Medicines.CountAsync(item => item.DeletedAt == null, cancellationToken),
            await db.Departments.CountAsync(cancellationToken),
            rooms.Total,
            await db.MedicalServices.CountAsync(item => item.DeletedAt == null, cancellationToken),
            inventory.Values.Sum(item => item.Quantity), inventory.Values.Sum(item => item.Value),
            appointments.Sum(item => item.Revenue), prescriptionPayments.Sum(item => item.Revenue),
            appointments.Sum(item => item.PaymentCount) + prescriptionPayments.Sum(item => item.PaymentCount),
            imports.Total, exports.Total, branchRows);

        await transaction.CommitAsync(cancellationToken);
        return response;
    }

    private static async Task<(int Total, ILookup<Guid?, int> ByBranch)> CountByBranchAsync(
        IQueryable<Guid?> hospitalUuids, CancellationToken cancellationToken)
    {
        var counts = await hospitalUuids.GroupBy(uuid => uuid)
            .Select(group => new { Uuid = group.Key, Count = group.Count() })
            .ToListAsync(cancellationToken);

        return (counts.Sum(item => item.Count), counts.ToLookup(item => item.Uuid, item => item.Count));
    }
}
