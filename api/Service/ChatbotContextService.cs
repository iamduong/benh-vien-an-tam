using System.Text.Json;
using api.Lib;
using Microsoft.EntityFrameworkCore;

namespace api.Service;

public sealed class ChatbotContextService(DBContext dbContext)
{
    public async Task<string?> GetPrivateContextAsync(
        Guid accountUuid,
        Guid? appointmentUuid,
        Guid? prescriptionUuid,
        CancellationToken cancellationToken)
    {
        if (!appointmentUuid.HasValue && !prescriptionUuid.HasValue)
        {
            return null;
        }

        var patientUuid = await dbContext.PatientAccounts()
            .AsNoTracking()
            .Where(item => item.AccountUuid == accountUuid)
            .Select(item => (Guid?)item.Uuid)
            .FirstOrDefaultAsync(cancellationToken);

        if (!patientUuid.HasValue)
        {
            return null;
        }

        object? context = null;
        if (appointmentUuid.HasValue)
        {
            var appointment = await dbContext.Appointments
                .AsNoTracking()
                .Where(item =>
                    item.Uuid == appointmentUuid.Value &&
                    item.PatientUuid == patientUuid.Value &&
                    item.DeletedAt == null)
                .Select(item => new
                {
                    item.Uuid,
                    item.AppointmentDate,
                    item.Status,
                    item.PatientName,
                    item.Note,
                    item.DoctorNote,
                    item.HospitalUuid,
                    item.DoctorUuid,
                    item.RoomUuid
                })
                .SingleOrDefaultAsync(cancellationToken);

            if (appointment is null)
            {
                return null;
            }

            var hospitalName = appointment.HospitalUuid.HasValue
                ? await dbContext.Hospitals.AsNoTracking()
                    .Where(item => item.Uuid == appointment.HospitalUuid.Value)
                    .Select(item => item.Name)
                    .SingleOrDefaultAsync(cancellationToken)
                : null;
            var doctorName = appointment.DoctorUuid.HasValue
                ? await dbContext.DoctorProfiles.AsNoTracking()
                    .Where(item => item.Uuid == appointment.DoctorUuid.Value)
                    .Select(item => item.Name)
                    .SingleOrDefaultAsync(cancellationToken)
                : null;
            var roomName = appointment.RoomUuid.HasValue
                ? await dbContext.Rooms.AsNoTracking()
                    .Where(item => item.Uuid == appointment.RoomUuid.Value)
                    .Select(item => item.Name)
                    .SingleOrDefaultAsync(cancellationToken)
                : null;

            context = new
            {
                type = "appointment",
                appointment = new
                {
                    appointment.Uuid,
                    appointment.AppointmentDate,
                    appointment.Status,
                    appointment.PatientName,
                    appointment.Note,
                    appointment.DoctorNote,
                    hospitalName,
                    doctorName,
                    roomName
                }
            };
        }

        if (prescriptionUuid.HasValue)
        {
            var prescription = await dbContext.Prescriptions
                .AsNoTracking()
                .Where(item =>
                    item.Uuid == prescriptionUuid.Value &&
                    item.PatientProfileUuid == patientUuid.Value &&
                    item.DeletedAt == null)
                .Select(item => new
                {
                    item.Uuid,
                    item.Status,
                    item.Note,
                    item.CreatedAt,
                    item.DoctorProfileUuid,
                    item.HospitalUuid
                })
                .SingleOrDefaultAsync(cancellationToken);

            if (prescription is null)
            {
                return null;
            }

            var details = await (
                from detail in dbContext.PrescriptionDetails.AsNoTracking()
                join medicine in dbContext.Medicines.AsNoTracking()
                    on detail.MedicineUuid equals medicine.Uuid
                where detail.PrescriptionUuid == prescriptionUuid.Value
                select new
                {
                    medicine.Name,
                    detail.Quantity,
                    detail.QuantityPerDose,
                    detail.DosesPerDay,
                    detail.Duration,
                    detail.Note
                })
                .ToListAsync(cancellationToken);

            context = new
            {
                type = "prescription",
                prescription = new
                {
                    prescription.Uuid,
                    prescription.Status,
                    prescription.Note,
                    prescription.CreatedAt,
                    details
                }
            };
        }

        return JsonSerializer.Serialize(context);
    }
}
