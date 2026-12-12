using System.Text.RegularExpressions;
using api.Contract;
using api.Contract.Hospital;
using api.Lib;
using api.Lib.Setting;
using api.Lib.Type;
using api.Model;
using api.Model.Enum;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace api.Service;

[NonController]
public sealed class HospitalPaymentService(
    DBContext dbContext,
    IOptions<InsuranceBenefitSettings> insuranceOptions,
    Sepay sepay,
    Insurance insurance) : ControllerBase
{
    private readonly InsuranceBenefitSettings _insurance = insuranceOptions.Value;
    private readonly Insurance _insuranceValidator = insurance;

    public async Task<IActionResult> CreateCashPayment(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CancellationToken cancellationToken)
    {
        if (!await dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Update, cancellationToken, "thanh-toan-cap-thuoc"))
            return Forbid();

        var appointment = await dbContext.Appointments.FirstOrDefaultAsync(item =>
            item.Uuid == appointmentUuid && item.HospitalUuid == hospitalUuid && item.DeletedAt == null,
            cancellationToken);
        if (appointment is null) return NotFound(new { message = "Không tìm thấy lịch hẹn." });

        var calculation = await CalculateServicePaymentAsync(appointment, cancellationToken);
        if (calculation.Due <= 0)
            return Conflict(new { message = "Lịch hẹn này đã được thanh toán đủ." });

        var transaction = CreateTransaction(
            appointmentUuid,
            null,
            PaymentMethod.Cash,
            PaymentTransactionStatus.Paid,
            calculation.RoundedDue,
            CreateTransactionCode());
        transaction.PaidAt = DateTime.UtcNow;
        dbContext.PaymentTransactions.Add(transaction);
        appointment.PaidAmount += calculation.RoundedDue;
        appointment.IsPaid = true;
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);

        return Ok(new
        {
            message = "Đã ghi nhận thanh toán tiền mặt.",
            data = new PaymentEndpointResponse
            {
                TransactionUuid = transaction.Uuid,
                Code = transaction.Code,
                Amount = transaction.Amount,
                Method = transaction.Method.ToString()
            }
        });
    }

    public async Task<IActionResult> CreateTransferPayment(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CancellationToken cancellationToken)
    {
        if (!await dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Update, cancellationToken, "thanh-toan-cap-thuoc"))
            return Forbid();

        var appointment = await dbContext.Appointments.AsNoTracking().SingleOrDefaultAsync(item =>
            item.Uuid == appointmentUuid && item.HospitalUuid == hospitalUuid && item.DeletedAt == null,
            cancellationToken);
        if (appointment is null) return NotFound(new { message = "Không tìm thấy lịch hẹn." });
        var existingTransaction = await dbContext.PaymentTransactions
            .FirstOrDefaultAsync(item =>
                item.AppointmentUuid == appointmentUuid &&
                item.Purpose != PaymentTransactionPurpose.Deposit &&
                item.Status == PaymentTransactionStatus.Pending,
                cancellationToken);

        if (existingTransaction is not null)
        {
            var existingEndpoint = sepay.CreateEndpoint(
                existingTransaction.Uuid,
                existingTransaction.Code,
                existingTransaction.Amount);

            return Ok(new
            {
                message = "Đã tạo lại liên kết thanh toán đang chờ.",
                data = new PaymentEndpointResponse
                {
                    TransactionUuid = existingTransaction.Uuid,
                    Code = existingTransaction.Code,
                    Amount = existingTransaction.Amount,
                    Endpoint = existingEndpoint.Endpoint,
                    Method = existingTransaction.Method.ToString()
                }
            });
        }

        var calculation = await CalculateServicePaymentAsync(appointment, cancellationToken);
        var transaction = CreateTransaction(
            appointmentUuid,
            null,
            PaymentMethod.Transfer,
            PaymentTransactionStatus.Pending,
            calculation.RoundedDue,
            CreateTransactionCode());
        dbContext.PaymentTransactions.Add(transaction);
        await dbContext.SaveChangesAsync(cancellationToken);

        var endpoint = sepay.CreateEndpoint(
            transaction.Uuid,
            transaction.Code,
            transaction.Amount);
        return Ok(new
        {
            message = "Đã tạo giao dịch chuyển khoản.",
            data = new PaymentEndpointResponse
            {
                TransactionUuid = transaction.Uuid,
                Code = transaction.Code,
                Amount = transaction.Amount,
                Endpoint = endpoint.Endpoint,
                Method = transaction.Method.ToString()
            }
        });
    }

    public async Task<IActionResult> CreateCashPrescriptionPayment(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CancellationToken cancellationToken)
    {
        if (!await dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Update, cancellationToken, "thanh-toan-cap-thuoc"))
            return Forbid();

        var prescription = await dbContext.Prescriptions.FirstOrDefaultAsync(item =>
            item.AppointmentUuid == appointmentUuid &&
            item.HospitalUuid == hospitalUuid &&
            item.DeletedAt == null,
            cancellationToken);
        if (prescription is null) return NotFound(new { message = "Lịch hẹn chưa có đơn thuốc." });
        if (prescription.Status == PrescriptionStatus.Paid)
            return Conflict(new { message = "Đơn thuốc này đã được thanh toán." });
        if (prescription.Status == PrescriptionStatus.Cancelled)
            return Conflict(new { message = "Đơn thuốc đã bị hủy." });
        if (await HasPrescriptionTransactionAsync(prescription.Uuid, cancellationToken))
            return Conflict(new { message = "Đơn thuốc này đã có giao dịch thanh toán hoặc đang chờ xác nhận." });

        var amount = await ApplyPrescriptionPaymentAsync(hospitalUuid, prescription, cancellationToken);
        var transaction = CreateTransaction(
            null,
            prescription.Uuid,
            PaymentMethod.Cash,
            PaymentTransactionStatus.Paid,
            amount,
            CreateTransactionCode());
        transaction.PaidAt = DateTime.UtcNow;
        dbContext.PaymentTransactions.Add(transaction);
        await dbContext.SaveChangesAsync(cancellationToken);

        return Ok(new
        {
            message = "Đã ghi nhận thanh toán đơn thuốc.",
            data = new PaymentEndpointResponse
            {
                TransactionUuid = transaction.Uuid,
                Code = transaction.Code,
                Amount = transaction.Amount,
                Method = transaction.Method.ToString()
            }
        });
    }

    public async Task<IActionResult> CreateTransferPrescriptionPayment(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CancellationToken cancellationToken)
    {
        if (!await dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Update, cancellationToken, "thanh-toan-cap-thuoc"))
            return Forbid();

        var prescription = await dbContext.Prescriptions.AsNoTracking().SingleOrDefaultAsync(item =>
            item.AppointmentUuid == appointmentUuid &&
            item.HospitalUuid == hospitalUuid &&
            item.DeletedAt == null,
            cancellationToken);
        if (prescription is null) return NotFound(new { message = "Lịch hẹn chưa có đơn thuốc." });
        if (prescription.Status == PrescriptionStatus.Paid)
            return Conflict(new { message = "Đơn thuốc này đã được thanh toán." });
        if (prescription.Status == PrescriptionStatus.Cancelled)
            return Conflict(new { message = "Đơn thuốc đã bị hủy." });

        var existingTransaction = await dbContext.PaymentTransactions.FirstOrDefaultAsync(item =>
            item.PrescriptionUuid == prescription.Uuid &&
            item.Status != PaymentTransactionStatus.Failed,
            cancellationToken);
        if (existingTransaction is not null)
        {
            var existingEndpoint = sepay.CreateEndpoint(existingTransaction.Uuid, existingTransaction.Code, existingTransaction.Amount);
            return Ok(new
            {
                message = "Đã tạo lại liên kết thanh toán đang chờ.",
                data = new PaymentEndpointResponse
                {
                    TransactionUuid = existingTransaction.Uuid,
                    Code = existingTransaction.Code,
                    Amount = existingTransaction.Amount,
                    Endpoint = existingEndpoint.Endpoint,
                    Method = existingTransaction.Method.ToString()
                }
            });
        }

        var amount = await GetPrescriptionAmountAsync(prescription.Uuid, cancellationToken);
        var transaction = CreateTransaction(
            null,
            prescription.Uuid,
            PaymentMethod.Transfer,
            PaymentTransactionStatus.Pending,
            amount,
            CreateTransactionCode());
        dbContext.PaymentTransactions.Add(transaction);
        await dbContext.SaveChangesAsync(cancellationToken);

        var endpoint = sepay.CreateEndpoint(transaction.Uuid, transaction.Code, transaction.Amount);
        return Ok(new
        {
            message = "Đã tạo giao dịch thanh toán đơn thuốc.",
            data = new PaymentEndpointResponse
            {
                TransactionUuid = transaction.Uuid,
                Code = transaction.Code,
                Amount = transaction.Amount,
                Endpoint = endpoint.Endpoint,
                Method = transaction.Method.ToString()
            }
        });
    }

    public async Task<IActionResult> ReceiveSepayNotification(
        SepayType.IPNResponse notification,
        CancellationToken cancellationToken)
    {
        var code = notification.content?.Trim() ?? string.Empty;
        var transaction = await dbContext.PaymentTransactions.FirstOrDefaultAsync(item =>
            item.Method == PaymentMethod.Transfer &&
            item.Status == PaymentTransactionStatus.Pending &&
            code.Contains(item.Code), cancellationToken);
        if (transaction is null)
            return NotFound(new { message = "Không tìm thấy giao dịch chuyển khoản đang chờ." });
        if (notification.transferAmount < transaction.Amount)
            return BadRequest(new { message = "Số tiền chuyển khoản chưa đủ." });

        transaction.Status = PaymentTransactionStatus.Paid;
        transaction.ReferenceCode = notification.referenceCode;
        transaction.PaidAt = DateTime.UtcNow;
        if (transaction.PrescriptionUuid.HasValue)
        {
            var prescription = await dbContext.Prescriptions.FirstOrDefaultAsync(item =>
                item.Uuid == transaction.PrescriptionUuid.Value && item.DeletedAt == null,
                cancellationToken);
            if (prescription is null)
                return NotFound(new { message = "Không tìm thấy đơn thuốc của giao dịch." });

            try
            {
                await ApplyPrescriptionPaymentAsync(
                    prescription.HospitalUuid ?? Guid.Empty,
                    prescription,
                    cancellationToken);
            }
            catch (InvalidOperationException exception)
            {
                transaction.Status = PaymentTransactionStatus.Failed;
                await dbContext.SaveChangesAsync(cancellationToken);
                return BadRequest(new { message = exception.Message });
            }
        }
        if (transaction.AppointmentUuid.HasValue)
        {
            var appointment = await dbContext.Appointments.FirstOrDefaultAsync(item =>
                item.Uuid == transaction.AppointmentUuid.Value && item.DeletedAt == null,
                cancellationToken);
            if (appointment is not null)
            {
                appointment.PaidAmount += transaction.Amount;
                if (transaction.Purpose == PaymentTransactionPurpose.Deposit)
                {
                    appointment.Status = AppointmentStatus.Approved;
                }
                appointment.UpdatedAt = DateTime.UtcNow;
            }
        }
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Đã ghi nhận giao dịch chuyển khoản." });
    }

    public async Task<IActionResult> GetAppointments(
        Guid hospitalUuid,
        string? search,
        string? room,
        AppointmentStatus? status,
        bool? isPaid,
        CancellationToken cancellationToken)
    {
        if (!await dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Read, cancellationToken, "thanh-toan-cap-thuoc"))
            return Forbid();

        var query = dbContext.Appointments
            .AsNoTracking()
            .Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null);

        // The dispensing/payment screen is only for appointments whose examination is complete.
        query = query.Where(item => item.Status == AppointmentStatus.Done);
        var appointments = await query
            .OrderByDescending(item => item.AppointmentDate)
            .Take(500)
            .ToListAsync(cancellationToken);

        var result = new List<PaymentAppointmentSummary>();
        foreach (var appointment in appointments)
        {
            appointment.MedicalCode = ResolveMedicalCode(appointment.MedicalCode);
            var roomName = appointment.RoomUuid.HasValue
                ? await dbContext.Rooms.AsNoTracking()
                    .Where(item => item.Uuid == appointment.RoomUuid.Value && item.DeletedAt == null)
                    .Select(item => item.Name)
                    .SingleOrDefaultAsync(cancellationToken) ?? "Chưa xếp phòng"
                : "Chưa xếp phòng";

            var prescriptionExists = await dbContext.Prescriptions.AsNoTracking()
                .AnyAsync(item => item.AppointmentUuid == appointment.Uuid && item.DeletedAt == null, cancellationToken);
            var doctorName = await ResolveDoctorNameAsync(appointment, cancellationToken);
            var hasPaidTransaction = await HasPaidTransactionAsync(appointment.Uuid, cancellationToken);

            if (!string.IsNullOrWhiteSpace(room) &&
                !roomName.Contains(room.Trim(), StringComparison.OrdinalIgnoreCase))
                continue;

            if (!string.IsNullOrWhiteSpace(search) &&
                !appointment.PatientName.Contains(search.Trim(), StringComparison.OrdinalIgnoreCase) &&
                !appointment.MedicalCode.Contains(search.Trim(), StringComparison.OrdinalIgnoreCase))
                continue;

            result.Add(await BuildSummaryAsync(
                appointment,
                roomName,
                doctorName,
                prescriptionExists,
                GetInsuranceCardCode(appointment.MedicalCode),
                hasPaidTransaction,
                cancellationToken));
        }

        if (isPaid.HasValue)
            result = result
                .Where(item => (item.ServicePaymentStatus == "Paid") == isPaid.Value)
                .ToList();

        return Ok(new { message = "Lấy danh sách thanh toán thành công.", data = result });
    }

    public async Task<int?> RecalculateAppointmentTotalPriceAsync(
        Guid appointmentUuid,
        CancellationToken cancellationToken)
    {
        var appointment = await dbContext.Appointments.FirstOrDefaultAsync(item =>
            item.Uuid == appointmentUuid && item.DeletedAt == null,
            cancellationToken);
        if (appointment is null) return null;

        var calculation = await CalculateServicePaymentAsync(appointment, cancellationToken);
        appointment.TotalPrice = calculation.Services.Sum(item => item.PatientAmount);
        appointment.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return appointment.TotalPrice;
    }

    public async Task<IActionResult> GetDetail(
        Guid hospitalUuid,
        Guid appointmentUuid,
        CancellationToken cancellationToken)
    {
        if (!await dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Read, cancellationToken, "thanh-toan-cap-thuoc"))
            return Forbid();

        var appointment = await dbContext.Appointments.AsNoTracking().SingleOrDefaultAsync(item =>
            item.Uuid == appointmentUuid &&
            item.HospitalUuid == hospitalUuid &&
            item.DeletedAt == null, cancellationToken);

        if (appointment is null) return NotFound(new { message = "Không tìm thấy lịch hẹn." });

        appointment.MedicalCode = ResolveMedicalCode(appointment.MedicalCode);
        var roomName = appointment.RoomUuid.HasValue
            ? await dbContext.Rooms.AsNoTracking()
                .Where(item => item.Uuid == appointment.RoomUuid.Value && item.DeletedAt == null)
                .Select(item => item.Name)
                .SingleOrDefaultAsync(cancellationToken) ?? "Chưa xếp phòng"
            : "Chưa xếp phòng";
        var doctorName = await ResolveDoctorNameAsync(appointment, cancellationToken);

        var calculation = await CalculateServicePaymentAsync(appointment, cancellationToken);
        var hasPaidTransaction = await HasPaidTransactionAsync(appointment.Uuid, cancellationToken);
        var insurance = TryValidateInsurance(appointment.MedicalCode);
        var benefit = calculation.Benefit;
        var services = calculation.Services;

        var prescription = await BuildPrescriptionAsync(appointmentUuid, cancellationToken);
        var summary = BuildSummary(
            appointment,
            roomName,
            doctorName,
            benefit,
            services.Sum(item => item.Price),
            prescription is not null,
            services.Count,
            prescription?.Status ?? "None",
            prescription?.Medicines.Count ?? 0,
            GetInsuranceCardCode(appointment.MedicalCode),
            hasPaidTransaction,
            GetServicePaymentStatus(calculation, appointment.PaidAmount, hasPaidTransaction));
        return Ok(new
        {
            message = "Lấy chi tiết thanh toán thành công.",
            data = new PaymentAppointmentDetail
            {
                Uuid = summary.Uuid,
                PatientName = summary.PatientName,
                MedicalCode = summary.MedicalCode,
                RawMedicalCode = appointment.MedicalCode,
                Insurance = insurance,
                DoctorName = summary.DoctorName,
                RoomName = summary.RoomName,
                AppointmentDate = summary.AppointmentDate,
                Status = summary.Status,
                HasInsurance = summary.HasInsurance,
                BenefitLevel = summary.BenefitLevel,
                BenefitRate = summary.BenefitRate,
                ServiceTotal = summary.ServiceTotal,
                ServiceCount = summary.ServiceCount,
                PrescriptionMedicineCount = summary.PrescriptionMedicineCount,
                ServicePaymentStatus = summary.ServicePaymentStatus,
                PrescriptionStatus = summary.PrescriptionStatus,
                IsPaid = summary.IsPaid,
                PaymentStatus = summary.PaymentStatus,
                PaidAmount = appointment.PaidAmount,
                PaymentAmount = calculation.Due,
                RoundedPaymentAmount = calculation.RoundedDue,
                HasPrescription = summary.HasPrescription,
                Note = appointment.Note,
                DoctorNote = appointment.DoctorNote,
                Services = services,
                Prescription = prescription,
                ServiceInsuranceAmount = services.Sum(item => item.InsuranceAmount),
                ServicePatientAmount = services.Sum(item => item.PatientAmount)
            }
        });
    }

    private async Task<PaymentAppointmentSummary> BuildSummaryAsync(
        Appointment appointment,
        string roomName,
        string? doctorName,
        bool hasPrescription,
        string medicalCode,
        bool hasPaidTransaction,
        CancellationToken cancellationToken)
    {
        var servicesTotal = await dbContext.AppointmentMedicalServices.AsNoTracking()
            .Where(item => item.AppointmentUuid == appointment.Uuid)
            .SumAsync(item => (int?)item.Price, cancellationToken) ?? 0;
        var calculation = await CalculateServicePaymentAsync(appointment, cancellationToken);
        var prescription = await dbContext.Prescriptions.AsNoTracking()
            .Where(item => item.AppointmentUuid == appointment.Uuid && item.DeletedAt == null)
            .Select(item => new
            {
                Status = item.Status.ToString(),
                MedicineCount = dbContext.PrescriptionDetails.Count(detail => detail.PrescriptionUuid == item.Uuid)
            })
            .SingleOrDefaultAsync(cancellationToken);
        return BuildSummary(
            appointment,
            roomName,
            doctorName,
            ResolveBenefit(appointment.MedicalCode),
            servicesTotal,
            calculation.Services.Count > 0 || hasPrescription,
            calculation.Services.Count,
            prescription?.Status ?? "None",
            prescription?.MedicineCount ?? 0,
            medicalCode,
            hasPaidTransaction,
            GetServicePaymentStatus(calculation, appointment.PaidAmount, hasPaidTransaction));
    }

    private async Task<ServicePaymentCalculation> CalculateServicePaymentAsync(
        Appointment appointment,
        CancellationToken cancellationToken)
    {
        var benefit = ResolveBenefit(appointment.MedicalCode);
        var serviceRows = await (
            from detail in dbContext.AppointmentMedicalServices.AsNoTracking()
            join service in dbContext.MedicalServices.AsNoTracking()
                on detail.MedicalServiceUuid equals service.Uuid into joined
            from service in joined.DefaultIfEmpty()
            where detail.AppointmentUuid == appointment.Uuid
            select new { detail, service }
        ).ToListAsync(cancellationToken);
        var services = serviceRows.Select(row =>
        {
            var price = Math.Max(0, row.detail.Price);
            var serviceMax = NormalizeRate(row.service?.InsuranceCap ?? 0);
            var appliedRate = benefit is null || row.service?.IsInsured != true
                ? 0m
                : Math.Min(benefit.Value.Rate, serviceMax);
            var insuranceAmount = RoundMoney(price * appliedRate);
            return new PaymentServiceLine
            {
                Uuid = row.detail.Uuid,
                Name = row.service?.Name ?? "Dịch vụ đã xóa",
                Description = row.detail.Description,
                Price = price,
                IsInsured = row.service?.IsInsured == true,
                ServiceMaxRate = serviceMax,
                AppliedRate = appliedRate,
                InsuranceAmount = insuranceAmount,
                PatientAmount = price - insuranceAmount,
                Status = row.detail.Status.ToString()
            };
        }).ToList();
        var due = Math.Max(0, services.Sum(item => item.PatientAmount) - appointment.PaidAmount);
        return new ServicePaymentCalculation(
            benefit,
            services,
            due,
            RoundUpToThousand(due));
    }

    private async Task<bool> HasAppointmentTransactionAsync(Guid appointmentUuid, CancellationToken cancellationToken) =>
        await dbContext.PaymentTransactions.AnyAsync(item =>
            item.AppointmentUuid == appointmentUuid &&
            item.Purpose != PaymentTransactionPurpose.Deposit &&
            item.Status != PaymentTransactionStatus.Failed,
            cancellationToken);

    private async Task<bool> HasPrescriptionTransactionAsync(Guid prescriptionUuid, CancellationToken cancellationToken) =>
        await dbContext.PaymentTransactions.AnyAsync(item =>
            item.PrescriptionUuid == prescriptionUuid &&
            item.Status != PaymentTransactionStatus.Failed,
            cancellationToken);

    private async Task<int> GetPrescriptionAmountAsync(
        Guid prescriptionUuid,
        CancellationToken cancellationToken) =>
        await dbContext.PrescriptionDetails.AsNoTracking()
            .Where(item => item.PrescriptionUuid == prescriptionUuid && !item.IsExternal)
            .SumAsync(item => item.Quantity * item.Price, cancellationToken);

    private async Task<int> ApplyPrescriptionPaymentAsync(
        Guid hospitalUuid,
        Prescription prescription,
        CancellationToken cancellationToken)
    {
        var details = await dbContext.PrescriptionDetails
            .Where(item => item.PrescriptionUuid == prescription.Uuid && !item.IsExternal)
            .ToListAsync(cancellationToken);
        var required = details
            .Where(item => item.MedicineUuid.HasValue)
            .GroupBy(item => item.MedicineUuid!.Value)
            .ToDictionary(group => group.Key, group => group.Sum(item => item.Quantity));
        var inventories = await dbContext.MedicineInventories
            .Where(item => item.HospitalUuid == hospitalUuid &&
                           item.DeletedAt == null &&
                           item.MedicineUuid.HasValue &&
                           required.Keys.Contains(item.MedicineUuid.Value))
            .ToListAsync(cancellationToken);

        foreach (var item in required)
        {
            var inventory = inventories.SingleOrDefault(stock => stock.MedicineUuid == item.Key);
            if (inventory is null || inventory.Quantity < item.Value)
                throw new InvalidOperationException("Tồn kho không đủ để cấp thuốc. Vui lòng kiểm tra lại trước khi thanh toán.");
        }

        foreach (var item in required)
        {
            var inventory = inventories.Single(stock => stock.MedicineUuid == item.Key);
            inventory.Quantity -= item.Value;
            inventory.UpdatedAt = DateTime.UtcNow;
        }

        prescription.Status = PrescriptionStatus.Paid;
        prescription.UpdatedAt = DateTime.UtcNow;
        return details.Sum(item => item.Quantity * item.Price);
    }

    private static PaymentTransaction CreateTransaction(
        Guid? appointmentUuid,
        Guid? prescriptionUuid,
        PaymentMethod method,
        PaymentTransactionStatus status,
        int amount,
        string code) => new()
        {
            Uuid = Guid.NewGuid(),
            AppointmentUuid = appointmentUuid,
            PrescriptionUuid = prescriptionUuid,
            Purpose = prescriptionUuid.HasValue
                ? PaymentTransactionPurpose.Prescription
                : PaymentTransactionPurpose.Service,
            Method = method,
            Status = status,
            Amount = amount,
            Code = code,
            CreatedAt = DateTime.UtcNow
        };

    private static string CreateTransactionCode() =>
        Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();

    private static PaymentAppointmentSummary BuildSummary(
        Appointment appointment,
        string roomName,
        string? doctorName,
        (int Level, decimal Rate)? benefit,
        int servicesTotal,
        bool hasPrescription,
        int serviceCount,
        string prescriptionStatus,
        int prescriptionMedicineCount,
        string medicalCode,
        bool hasPaidTransaction,
        string servicePaymentStatus) => new()
        {
            Uuid = appointment.Uuid,
            PatientName = appointment.PatientName,
            MedicalCode = medicalCode,
            DoctorName = doctorName,
            RoomName = roomName,
            AppointmentDate = appointment.AppointmentDate,
            Status = appointment.Status.ToString(),
            HasInsurance = benefit is not null,
            BenefitLevel = benefit?.Level,
            BenefitRate = benefit?.Rate ?? 0,
            ServiceTotal = servicesTotal,
            HasPrescription = hasPrescription,
            ServiceCount = serviceCount,
            PrescriptionMedicineCount = prescriptionMedicineCount,
            ServicePaymentStatus = servicePaymentStatus,
            PrescriptionStatus = prescriptionStatus,
            IsPaid = servicePaymentStatus == "Paid",
            PaidAmount = appointment.PaidAmount,
            PaymentStatus = servicePaymentStatus
        };

    private static string GetServicePaymentStatus(
        ServicePaymentCalculation calculation,
        int paidAmount,
        bool hasPaidTransaction)
    {
        if (calculation.Services.Count == 0) return hasPaidTransaction ? "Paid" : "None";
        if (calculation.Due <= 0 && (paidAmount > 0 || hasPaidTransaction)) return "Paid";
        if (paidAmount > 0) return "Deposited";
        return "Unpaid";
    }

    private async Task<bool> HasPaidTransactionAsync(
        Guid appointmentUuid,
        CancellationToken cancellationToken) =>
        await dbContext.PaymentTransactions.AsNoTracking().AnyAsync(item =>
            item.AppointmentUuid == appointmentUuid &&
            item.Purpose != PaymentTransactionPurpose.Deposit &&
            item.Status == PaymentTransactionStatus.Paid,
            cancellationToken);

    private async Task<PaymentPrescriptionDetail?> BuildPrescriptionAsync(
        Guid appointmentUuid,
        CancellationToken cancellationToken)
    {
        var prescription = await dbContext.Prescriptions.AsNoTracking().SingleOrDefaultAsync(item =>
            item.AppointmentUuid == appointmentUuid && item.DeletedAt == null, cancellationToken);
        if (prescription is null) return null;

        var medicines = await (
            from detail in dbContext.PrescriptionDetails.AsNoTracking()
            join medicine in dbContext.Medicines.AsNoTracking()
                on detail.MedicineUuid equals medicine.Uuid into joined
            from medicine in joined.DefaultIfEmpty()
            where detail.PrescriptionUuid == prescription.Uuid
            select new PaymentMedicineLine
            {
                Uuid = detail.Uuid,
                Name = medicine == null ? "Thuốc không xác định" : medicine.Name,
                Unit = medicine == null ? "Other" : medicine.Unit.ToString(),
                Quantity = detail.Quantity,
                QuantityPerDose = detail.QuantityPerDose,
                DosesPerDay = detail.DosesPerDay,
                Duration = detail.Duration,
                 Price = detail.IsExternal ? 0 : detail.Price,
                 GrossAmount = detail.IsExternal ? 0 : detail.Quantity * detail.Price,
                IsExternal = detail.IsExternal,
                IsInsured = medicine != null && medicine.IsInsured,
                MedicineMaxRate = NormalizeRate(medicine == null ? 0m : (decimal)medicine.InsuranceCap),
                Note = detail.Note
            }).ToListAsync(cancellationToken);

        return new PaymentPrescriptionDetail
        {
            Uuid = prescription.Uuid,
            Status = prescription.Status.ToString(),
            Note = prescription.Note,
            Medicines = medicines,
            GrossTotal = medicines.Sum(item => item.GrossAmount)
        };
    }

    private async Task<string?> ResolveDoctorNameAsync(
        Appointment appointment,
        CancellationToken cancellationToken)
    {
        if (appointment.DoctorUuid.HasValue)
        {
            return await dbContext.DoctorProfiles.AsNoTracking()
                .Where(item => item.Uuid == appointment.DoctorUuid.Value && item.DeletedAt == null)
                .Select(item => item.Name)
                .SingleOrDefaultAsync(cancellationToken);
        }

        if (!appointment.RoomUuid.HasValue || !appointment.TimeSlot.HasValue)
            return null;

        return await (
            from working in dbContext.DoctorWorkingHours.AsNoTracking()
            join schedule in dbContext.DoctorSchedules.AsNoTracking()
                on working.DoctorScheduleUuid equals schedule.Uuid
            join doctor in dbContext.DoctorProfiles.AsNoTracking()
                on schedule.DoctorUuid equals doctor.Uuid
            where working.RoomUuid == appointment.RoomUuid.Value
                && working.WorkingHourUuid == appointment.TimeSlot.Value
                && doctor.HospitalUuid == appointment.HospitalUuid
                && doctor.DeletedAt == null
            orderby doctor.Name
            select doctor.Name
        ).FirstOrDefaultAsync(cancellationToken);
    }

    private (int Level, decimal Rate)? ResolveBenefit(string? medicalCode)
    {
        if (string.IsNullOrWhiteSpace(medicalCode)) return null;

        IdentityInsurance identity;
        try
        {
            identity = _insuranceValidator.ValidateIdentity(medicalCode);
        }
        catch (InvalidException)
        {
            return null;
        }

        var card = identity.Medical.InsuranceCardCode.Trim().ToUpperInvariant();
        var match = Regex.Match(card, @"^[A-Z]{2}([1-5])\d{12}$");
        if (!match.Success || !int.TryParse(match.Groups[1].Value, out var level)) return null;
        return _insurance.Levels.TryGetValue(level.ToString(), out var setting)
            ? (level, setting.CoverageRate)
            : null;
    }

    private string ResolveMedicalCode(string? medicalCode)
    {
        return IsValidInsuranceCode(medicalCode) ? medicalCode!.Trim() : string.Empty;
    }

    private string GetInsuranceCardCode(string? medicalCode)
    {
        if (!IsValidInsuranceCode(medicalCode))
            return string.Empty;

        return medicalCode!.Trim().Split('|')[0].Trim().ToUpperInvariant();
    }

    private bool IsValidInsuranceCode(string? medicalCode)
    {
        return TryValidateInsurance(medicalCode) is not null;
    }

    private IdentityInsurance? TryValidateInsurance(string? medicalCode)
    {
        if (string.IsNullOrWhiteSpace(medicalCode))
            return null;

        try
        {
            return _insuranceValidator.ValidateIdentity(medicalCode);
        }
        catch (InvalidException)
        {
            return null;
        }
    }

    private static decimal NormalizeRate(decimal value) => value > 1 ? value / 100m : Math.Clamp(value, 0, 1);
    private static int RoundMoney(decimal value) => (int)Math.Round(value, MidpointRounding.AwayFromZero);
    private static int RoundUpToThousand(int value) => value <= 0 ? 0 : ((value + 999) / 1000) * 1000;

    private sealed record ServicePaymentCalculation(
        (int Level, decimal Rate)? Benefit,
        List<PaymentServiceLine> Services,
        int Due,
        int RoundedDue);
}
