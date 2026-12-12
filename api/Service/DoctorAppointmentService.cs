using Microsoft.EntityFrameworkCore;
using api.Contract.Clinical;
using api.Lib;
using api.Model.Enum;

namespace api.Service;

public class DoctorAppointmentService(
    DBContext dbContext,
    HospitalPaymentService hospitalPaymentService)
{
    public async Task<List<ClinicalAppointmentResponse>> GetAppointmentsAsync(
        Guid doctorUuid,
        string? keyword,
        DateOnly? from,
        DateOnly? to,
        AppointmentStatus? status,
        CancellationToken cancellationToken)
    {
        var vietnamToday = DateOnly.FromDateTime(DateTime.UtcNow.AddHours(7));
        var selectedFrom = from ?? vietnamToday;
        var selectedTo = to ?? selectedFrom;
        var query = dbContext.Appointments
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

        var startOfDayUtc = new DateTimeOffset(
            selectedFrom.ToDateTime(TimeOnly.MinValue),
            TimeSpan.FromHours(7)).UtcDateTime;
        var endOfDayUtc = new DateTimeOffset(
            selectedTo.AddDays(1).ToDateTime(TimeOnly.MinValue),
            TimeSpan.FromHours(7)).UtcDateTime;

        query = query.Where(x =>
            x.AppointmentDate >= startOfDayUtc &&
            x.AppointmentDate < endOfDayUtc);

        if (!string.IsNullOrWhiteSpace(keyword))
        {
            var normalizedKeyword = keyword.Trim().ToLower();
            query = query.Where(x =>
                x.PatientName.ToLower().Contains(normalizedKeyword) ||
                x.MedicalCode.ToLower().Contains(normalizedKeyword));
        }

        if (status.HasValue)
        {
            query = query.Where(x => x.Status == status.Value);
        }

        var items = await query
            .OrderBy(x => x.AppointmentDate)
            .Select(x => new ClinicalAppointmentResponse
            {
                Uuid = x.Uuid.ToString(),
                PatientName = x.PatientName,
                PatientPhone = x.PatientPhone,
                PatientBirthdate = x.PatientBirthdate,
                Gender = x.Gender.ToString(),
                MedicalCode = x.MedicalCode,
                Note = x.Note,
                AppointmentAt = x.AppointmentDate,
                RoomName = dbContext.Rooms
                    .Where(r => r.Uuid == x.RoomUuid && r.DeletedAt == null)
                    .Select(r => r.Name)
                    .FirstOrDefault() ?? string.Empty,
                Status = x.Status.ToString(),
                DoctorNote = x.DoctorNote
            })
            .ToListAsync(cancellationToken);

        return items;
    }

    public async Task<ClinicalCaseDetailResponse?> GetAppointmentDetailAsync(
        Guid doctorUuid, Guid appointmentUuid, CancellationToken cancellationToken)
    {
        var appointment = await dbContext.Appointments
            .Where(x => x.Uuid == appointmentUuid && x.DeletedAt == null)
            .FirstOrDefaultAsync(cancellationToken);

        if (appointment is null || (appointment.DoctorUuid != doctorUuid
            && !(appointment.DoctorUuid is null && appointment.Status == AppointmentStatus.CheckedIn
                && await IsDoctorScheduledForAppointmentAsync(doctorUuid, appointment, cancellationToken)))) return null;

        var medicalServices = await dbContext.AppointmentMedicalServices
            .Where(x => x.AppointmentUuid == appointmentUuid)
            .Join(dbContext.MedicalServices.Where(m => m.Status == BaseStatus.Active),
                ams => ams.MedicalServiceUuid,
                ms => ms.Uuid,
                (ams, ms) => new ClinicalMedicalServiceResponse
                {
                    Uuid = ams.Uuid.ToString(),
                    AppointmentUuid = ams.AppointmentUuid.HasValue ? ams.AppointmentUuid.Value.ToString() : string.Empty,
                    MedicalServiceUuid = ams.MedicalServiceUuid.HasValue ? ams.MedicalServiceUuid.Value.ToString() : string.Empty,
                    Name = ms.Name,
                    Price = ams.Price,
                    Description = ams.Description ?? string.Empty,
                    Status = ams.Status.ToString()
                })
            .ToListAsync(cancellationToken);

        var availableMedicalServices = await dbContext.HospitalMedicalServices
            .Where(x => x.HospitalUuid == appointment.HospitalUuid)
            .Join(dbContext.MedicalServices,
                hms => hms.MedicalServiceUuid,
                ms => ms.Uuid,
                (hms, ms) => new ClinicalServiceOptionResponse
                {
                    Uuid = ms.Uuid.ToString(),
                    Name = ms.Name,
                    Price = ms.Price
                })
            .ToListAsync(cancellationToken);

        var medicineOptions = await dbContext.Medicines
            .Where(x => x.Status == BaseStatus.Active && x.DeletedAt == null)
            .Take(10)
            .Select(x => new
            {
                Uuid = x.Uuid.ToString(),
                Name = x.Name,
                Unit = x.Unit.ToString()
            })
            .ToListAsync(cancellationToken);
        var medicineUuids = medicineOptions.Select(item => Guid.Parse(item.Uuid)).ToArray();
        var inventory = await dbContext.MedicineInventories
            .Where(item => item.HospitalUuid == appointment.HospitalUuid && item.DeletedAt == null
                && item.MedicineUuid.HasValue && medicineUuids.Contains(item.MedicineUuid.Value))
            .ToDictionaryAsync(item => item.MedicineUuid!.Value, item => (int?)item.Quantity, cancellationToken);
        var availableMedicines = medicineOptions.Select(item => new ClinicalMedicineOptionResponse
        {
            Uuid = item.Uuid,
            Name = item.Name,
            Unit = item.Unit,
            InventoryQuantity = inventory.GetValueOrDefault(Guid.Parse(item.Uuid))
        }).ToList();

        var roomName = await dbContext.Rooms
            .Where(r => r.Uuid == appointment.RoomUuid && r.DeletedAt == null)
            .Select(r => r.Name)
            .FirstOrDefaultAsync(cancellationToken);

        // Lấy thông tin đơn thuốc nếu có
        var prescription = await dbContext.Prescriptions
            .Where(p => p.AppointmentUuid == appointmentUuid && p.DeletedAt == null)
            .Select(p => new PrescriptionResponse
            {
                Uuid = p.Uuid.ToString(),
                Status = p.Status.ToString(),
                Note = p.Note,
                Details = dbContext.PrescriptionDetails
                    .Where(pd => pd.PrescriptionUuid == p.Uuid)
                    .Join(dbContext.Medicines,
                        pd => pd.MedicineUuid,
                        m => m.Uuid,
                        (pd, m) => new PrescriptionDetailResponse
                        {
                            Uuid = pd.Uuid.ToString(),
                            MedicineUuid = m.Uuid.ToString(),
                            MedicineName = m.Name,
                            Unit = m.Unit.ToString(),
                            Quantity = pd.Quantity,
                            QuantityPerDose = pd.QuantityPerDose,
                             DosesPerDay = pd.DosesPerDay,
                             Duration = pd.Duration,
                             Note = pd.Note,
                             IsExternal = pd.IsExternal
                         })
                    .ToList()
            })
            .FirstOrDefaultAsync(cancellationToken);

        var response = new ClinicalCaseDetailResponse
        {
            Uuid = appointment.Uuid.ToString(),
            PatientName = appointment.PatientName,
            PatientPhone = appointment.PatientPhone,
            PatientBirthdate = appointment.PatientBirthdate,
            Gender = appointment.Gender.ToString(),
            MedicalCode = appointment.MedicalCode,
            Note = appointment.Note,
            AppointmentAt = appointment.AppointmentDate,
            RoomName = roomName ?? string.Empty,
            Status = appointment.Status.ToString(),
            DoctorNote = appointment.DoctorNote,
            MedicalServices = medicalServices,
            AvailableMedicalServices = availableMedicalServices,
            AvailableMedicines = availableMedicines,
            Prescription = prescription
        };

        return response;
    }

    /// <summary>
    /// Cập nhật trạng thái ca khám. 
    /// Trả về chuỗi thông báo lỗi (string) nếu thất bại, hoặc null nếu thành công.
    /// </summary>
    public async Task<string?> UpdateAppointmentStatusAsync(
        Guid doctorUuid, Guid appointmentUuid, string newStatus, CancellationToken cancellationToken)
    {
        var appointment = await dbContext.Appointments
            .FirstOrDefaultAsync(x => x.Uuid == appointmentUuid && x.DeletedAt == null, cancellationToken);

        if (appointment is null) return "Không tìm thấy ca khám.";

        if (!Enum.TryParse<AppointmentStatus>(newStatus, out var status))
        {
            return "Trạng thái không hợp lệ.";
        }

        if (status == AppointmentStatus.InProgress)
        {
            if (appointment.Status != AppointmentStatus.CheckedIn)
                return "Chỉ có thể bắt đầu ca đã được quầy tiếp nhận check-in.";

            if (appointment.DoctorUuid.HasValue && appointment.DoctorUuid != doctorUuid)
                return "Ca khám đã được đặt riêng với bác sĩ khác.";

            if (!appointment.DoctorUuid.HasValue)
            {
                var worksInRoom = appointment.RoomUuid.HasValue && appointment.TimeSlot.HasValue
                    && await IsDoctorScheduledForAppointmentAsync(doctorUuid, appointment, cancellationToken);
                if (!worksInRoom)
                    return "Bạn không được xếp làm tại phòng và ca của lượt khám này.";
                appointment.DoctorUuid = doctorUuid;
            }
        }
        else if (appointment.DoctorUuid != doctorUuid)
        {
            return "Ca khám chưa được phân công cho bạn.";
        }

        // Nghiệp vụ kiểm tra khi hoàn thành ca khám
        if (status == AppointmentStatus.Done)
        {
            if (appointment.Status != AppointmentStatus.InProgress)
                return "Ca khám chưa được bắt đầu.";
            if (string.IsNullOrWhiteSpace(appointment.DoctorNote))
            {
                return "Vui lòng nhập thông tin chẩn đoán trước khi hoàn thành ca khám.";
            }

            var services = await dbContext.AppointmentMedicalServices
                .Where(x => x.AppointmentUuid == appointmentUuid)
                .ToListAsync(cancellationToken);

            var allCompleted = services.All(s => s.Status == AppointmentMedicalServiceStatus.Completed && !string.IsNullOrWhiteSpace(s.Description));
            if (!allCompleted)
            {
                return "Tất cả dịch vụ chỉ định phải ở trạng thái hoàn thành và có đầy đủ kết quả.";
            }

            await hospitalPaymentService.RecalculateAppointmentTotalPriceAsync(
                appointment.Uuid,
                cancellationToken);
        }

        appointment.Status = status;
        appointment.UpdatedAt = DateTime.UtcNow;
        dbContext.Appointments.Update(appointment);
        await dbContext.SaveChangesAsync(cancellationToken);

        return null; // Thành công không có lỗi
    }

    private async Task<bool> IsDoctorScheduledForAppointmentAsync(
        Guid doctorUuid, api.Model.Appointment appointment, CancellationToken cancellationToken)
    {
        if (!appointment.RoomUuid.HasValue || !appointment.TimeSlot.HasValue) return false;
        var localDate = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(
            DateTime.SpecifyKind(appointment.AppointmentDate, DateTimeKind.Utc), GetVietnamTimeZone()));
        return await (from working in dbContext.DoctorWorkingHours.AsNoTracking()
                      join schedule in dbContext.DoctorSchedules.AsNoTracking()
                          on working.DoctorScheduleUuid equals schedule.Uuid
                      where schedule.DoctorUuid == doctorUuid
                          && working.RoomUuid == appointment.RoomUuid
                          && working.WorkingHourUuid == appointment.TimeSlot
                      select working).AnyAsync(cancellationToken);
    }

    private static TimeZoneInfo GetVietnamTimeZone()
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById("Asia/Ho_Chi_Minh"); }
        catch (TimeZoneNotFoundException) { return TimeZoneInfo.CreateCustomTimeZone("UTC+7", TimeSpan.FromHours(7), "UTC+7", "UTC+7"); }
    }
}
