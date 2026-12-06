using System.Text.RegularExpressions;
using api.Contract.Prescription;
using api.Lib;
using api.Model.Enum;
using Microsoft.EntityFrameworkCore;

namespace api.Service;

public class PrescriptionService
{
	private readonly DBContext _context;

	public PrescriptionService(DBContext context)
	{
		_context = context;
	}

	private static string? ExtractInsuranceCode(string? medicalCode)
	{
		if (string.IsNullOrWhiteSpace(medicalCode))
		{
			return null;
		}

		var trimmed = medicalCode.Trim();
		if (trimmed.StartsWith("APT-", StringComparison.OrdinalIgnoreCase))
		{
			return null;
		}

		var parts = trimmed.Split('|');
		if (parts.Length == 15 && parts[^1] == "$")
		{
			var cardCode = parts[0].Trim().ToUpperInvariant();
			return string.IsNullOrWhiteSpace(cardCode) ? null : cardCode;
		}

		var normalized = trimmed.ToUpperInvariant();
		if (Regex.IsMatch(normalized, @"^(?:[A-Z]{2}[1-5]\d{12}|\d{10})$"))
		{
			return normalized;
		}

		return null;
	}

	public async Task<Guid?> ResolveDoctorProfileUuidAsync(Guid accountUuid, CancellationToken cancellationToken = default)
	{
		return await _context.DoctorProfiles
			.AsNoTracking()
			.Where(d => d.AccountUuid == accountUuid && d.DeletedAt == null)
			.Select(d => (Guid?)d.Uuid)
			.SingleOrDefaultAsync(cancellationToken);
	}

	public async Task<PrescriptionMetricsResponse> GetMetricsAsync(Guid doctorUuid, DateTime? targetDate, CancellationToken cancellationToken = default)
	{
		var vnNow = DateTime.UtcNow.AddHours(7);
		var referenceDate = targetDate ?? vnNow;
		var startOfMonthVn = new DateTime(referenceDate.Year, referenceDate.Month, 1, 0, 0, 0);
		var startOfMonth = new DateTimeOffset(startOfMonthVn, TimeSpan.FromHours(7)).UtcDateTime;
		var endOfMonth = new DateTimeOffset(startOfMonthVn.AddMonths(1), TimeSpan.FromHours(7)).UtcDateTime;

		var startOfLastMonth = new DateTimeOffset(startOfMonthVn.AddMonths(-1), TimeSpan.FromHours(7)).UtcDateTime;
		var endOfLastMonth = startOfMonth;

		var baseQuery = _context.Prescriptions
			.AsNoTracking()
			.Where(p => p.DoctorProfileUuid == doctorUuid && p.DeletedAt == null);

		var monthlyCount = await baseQuery.CountAsync(p => p.CreatedAt >= startOfMonth && p.CreatedAt < endOfMonth, cancellationToken);
		var lastMonthCount = await baseQuery.CountAsync(p => p.CreatedAt >= startOfLastMonth && p.CreatedAt < endOfLastMonth, cancellationToken);

		var statusCounts = await baseQuery
			.Where(p => p.CreatedAt >= startOfMonth && p.CreatedAt < endOfMonth)
			.GroupBy(p => p.Status)
			.Select(g => new { Status = g.Key, Count = g.Count() })
			.ToDictionaryAsync(g => g.Status, g => g.Count, cancellationToken);

		return new PrescriptionMetricsResponse
		{
			MonthlyCount = monthlyCount,
			MonthlyDiffFromLastMonth = monthlyCount - lastMonthCount,
			UnpaidCount = statusCounts.GetValueOrDefault(PrescriptionStatus.Unpaid, 0),
			PaidCount = statusCounts.GetValueOrDefault(PrescriptionStatus.Paid, 0),
			CancelledCount = statusCounts.GetValueOrDefault(PrescriptionStatus.Cancelled, 0)
		};
	}

	public async Task<PagedResponse<PrescriptionListResponse>> GetListAsync(Guid doctorUuid, PrescriptionQuery query, CancellationToken cancellationToken = default)
	{
		var page = Math.Max(1, query.Page);
		var pageSize = query.PageSize > 0 ? query.PageSize : 10;

		// Sử dụng LINQ Join để kết nối Prescription và PatientProfile
		var q = from p in _context.Prescriptions.AsNoTracking()
				join pat in _context.PatientProfiles on p.PatientProfileUuid equals pat.Uuid
				where p.DoctorProfileUuid == doctorUuid && p.DeletedAt == null
				select new { p, pat };

		if (query.FromDate.HasValue)
		{
			var fromUtc = new DateTimeOffset(query.FromDate.Value.ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(7)).UtcDateTime;
			q = q.Where(x => x.p.CreatedAt >= fromUtc);
		}

		if (query.ToDate.HasValue)
		{
			var toUtc = new DateTimeOffset(query.ToDate.Value.AddDays(1).ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(7)).UtcDateTime;
			q = q.Where(x => x.p.CreatedAt < toUtc);
		}

		if (query.Status.HasValue)
		{
			q = q.Where(x => x.p.Status == query.Status.Value);
		}

		if (!string.IsNullOrWhiteSpace(query.Search))
		{
			var search = query.Search.ToLower().Trim();
			var rxSuffix = search.StartsWith("rx-") ? search.Split('-').LastOrDefault() : null;
			q = q.Where(x => x.pat.Name.ToLower().Contains(search) ||
							 x.pat.MedicalCode.ToLower().Contains(search) ||
							 x.p.Uuid.ToString().ToLower().Contains(search) ||
							 (!string.IsNullOrEmpty(rxSuffix) && x.p.Uuid.ToString().ToLower().StartsWith(rxSuffix)));
		}

		var totalItems = await q.CountAsync(cancellationToken);
		var totalPages = Math.Max(1, (int)Math.Ceiling((double)totalItems / pageSize));
		var safePage = Math.Min(page, totalPages);

		var prescriptionsList = await q
			.OrderByDescending(x => x.p.CreatedAt)
			.Skip((safePage - 1) * pageSize)
			.Take(pageSize)
			.ToListAsync(cancellationToken);

		var prescriptionUuids = prescriptionsList.Select(x => x.p.Uuid).ToList();
		var appointmentUuids = prescriptionsList
			.Where(x => x.p.AppointmentUuid.HasValue)
			.Select(x => x.p.AppointmentUuid!.Value)
			.Distinct()
			.ToList();

		var appointmentMedicalCodes = appointmentUuids.Count > 0
			? await _context.Appointments
				.AsNoTracking()
				.Where(a => appointmentUuids.Contains(a.Uuid) && a.DeletedAt == null)
				.ToDictionaryAsync(a => a.Uuid, a => a.MedicalCode, cancellationToken)
			: new Dictionary<Guid, string>();

		var detailsByPrescription = await _context.PrescriptionDetails
			.AsNoTracking()
			.Where(pd => pd.PrescriptionUuid.HasValue && prescriptionUuids.Contains(pd.PrescriptionUuid.Value))
			.GroupBy(pd => pd.PrescriptionUuid!.Value)
			.Select(g => new
			{
				PrescriptionUuid = g.Key,
				MedicineCount = g.Count(),
				TotalQuantity = g.Sum(d => d.Quantity),
				TotalAmount = g.Where(d => !d.IsExternal).Sum(d => d.Quantity * d.Price)
			})
			.ToDictionaryAsync(x => x.PrescriptionUuid, cancellationToken);

		var resultItems = prescriptionsList.Select(item =>
		{
			var summary = detailsByPrescription.GetValueOrDefault(item.p.Uuid);
			var appointmentMedicalCode = item.p.AppointmentUuid.HasValue
				? appointmentMedicalCodes.GetValueOrDefault(item.p.AppointmentUuid.Value)
				: null;
			var insuranceCode = ExtractInsuranceCode(appointmentMedicalCode)
				?? ExtractInsuranceCode(item.pat.MedicalCode);

			return new PrescriptionListResponse
			{
				Uuid = item.p.Uuid,
				RxCode = item.p.Uuid.ToString(),
				PatientName = item.pat.Name,
				PatientMedicalCode = item.pat.MedicalCode,
				InsuranceCode = insuranceCode,
				Note = item.p.Note,
				CreatedAt = item.p.CreatedAt,
				MedicineCount = summary?.MedicineCount ?? 0,
				TotalQuantity = summary?.TotalQuantity ?? 0,
				TotalAmount = summary?.TotalAmount ?? 0,
				Status = item.p.Status.ToString()
			};
		}).ToList();

		return new PagedResponse<PrescriptionListResponse>
		{
			Items = resultItems,
			TotalItems = totalItems,
			Page = safePage,
			PageSize = pageSize
		};
	}

	public async Task<PrescriptionDetailResponse?> GetDetailAsync(Guid uuid, CancellationToken cancellationToken = default)
	{
		var prescriptionData = await (from p in _context.Prescriptions.AsNoTracking()
									  join pat in _context.PatientProfiles.AsNoTracking() on p.PatientProfileUuid equals pat.Uuid
									  where p.Uuid == uuid && p.DeletedAt == null
									  select new { p, pat }).FirstOrDefaultAsync(cancellationToken);

		if (prescriptionData == null) return null;

		var detailItems = await (from pd in _context.PrescriptionDetails.AsNoTracking()
								 join m in _context.Medicines.AsNoTracking() on pd.MedicineUuid equals m.Uuid into medGroup
								 from m in medGroup.DefaultIfEmpty() // Left join phòng trường hợp mất id thuốc
								 where pd.PrescriptionUuid == uuid
								 select new PrescriptionDetailItemResponse
								 {
									 MedicineUuid = pd.MedicineUuid ?? Guid.Empty,
									 MedicineName = m != null ? m.Name : "Thuốc không xác định",
									 Unit = m != null ? m.Unit.ToString() : "Other",
									 Quantity = pd.Quantity,
									 QuantityPerDose = pd.QuantityPerDose,
									 DosesPerDay = pd.DosesPerDay,
									 Duration = pd.Duration,
									 Price = pd.Price,
									 IsExternal = pd.IsExternal,
									 IsInsured = m != null && m.IsInsured,
									 InsuranceCap = m != null ? m.InsuranceCap : 0,
									 Note = pd.Note
								 }).ToListAsync(cancellationToken);

		PrescriptionAppointmentInfoResponse? appointmentInfo = null;
		string? appointmentMedicalCode = null;
		if (prescriptionData.p.AppointmentUuid.HasValue)
		{
			var appointment = await _context.Appointments
				.AsNoTracking()
				.Where(a => a.Uuid == prescriptionData.p.AppointmentUuid.Value && a.DeletedAt == null)
				.FirstOrDefaultAsync(cancellationToken);

			if (appointment != null)
			{
				appointmentMedicalCode = appointment.MedicalCode;
				var roomName = appointment.RoomUuid.HasValue
					? await _context.Rooms
						.AsNoTracking()
						.Where(r => r.Uuid == appointment.RoomUuid.Value && r.DeletedAt == null)
						.Select(r => r.Name)
						.FirstOrDefaultAsync(cancellationToken)
					: null;

				var vnTime = new DateTimeOffset(DateTime.SpecifyKind(appointment.AppointmentDate, DateTimeKind.Utc)).ToOffset(TimeSpan.FromHours(7));
				appointmentInfo = new PrescriptionAppointmentInfoResponse
				{
					Uuid = appointment.Uuid,
					Code = $"CK-{appointment.Uuid.ToString()[..6].ToUpper()}",
					Type = "Khám theo lịch",
					Time = vnTime.ToString("dd/MM/yyyy HH:mm"),
					RoomName = string.IsNullOrWhiteSpace(roomName) ? "Chưa xếp phòng" : roomName,
					DoctorNote = appointment.DoctorNote
				};
			}
		}

		var age = DateTime.UtcNow.Year - prescriptionData.pat.Birthdate.Year;
		var insuranceCode = ExtractInsuranceCode(appointmentMedicalCode)
			?? ExtractInsuranceCode(prescriptionData.pat.MedicalCode);

		return new PrescriptionDetailResponse
		{
			Uuid = prescriptionData.p.Uuid,
			RxCode = prescriptionData.p.Uuid.ToString(),
			CreatedAt = prescriptionData.p.CreatedAt,
			Status = prescriptionData.p.Status.ToString(),
			Note = prescriptionData.p.Note,
			Patient = new PatientInfo
			{
				Uuid = prescriptionData.pat.Uuid,
				PatientCode = $"BN-{prescriptionData.pat.Uuid.ToString()[..8].ToUpper()}",
				MedicalCode = prescriptionData.pat.MedicalCode,
				InsuranceCode = insuranceCode,
				Name = prescriptionData.pat.Name,
				Gender = prescriptionData.pat.Gender.ToString(),
				Birthdate = $"{prescriptionData.pat.Birthdate:dd/MM/yyyy} ({age} tuổi)",
				Email = prescriptionData.pat.Email
			},
			Appointment = appointmentInfo,
			Details = detailItems
		};
	}

	public async Task<bool> CancelAsync(Guid uuid, Guid doctorUuid, CancelPrescriptionRequest request, CancellationToken cancellationToken = default)
	{
		var prescription = await _context.Prescriptions
			.FirstOrDefaultAsync(p => p.Uuid == uuid && p.DoctorProfileUuid == doctorUuid && p.DeletedAt == null, cancellationToken);

		// Chỉ cho phép hủy khi đang ở trạng thái Unpaid (Chưa thanh toán)
		if (prescription == null || prescription.Status != PrescriptionStatus.Unpaid)
		{
			return false;
		}

		prescription.Status = PrescriptionStatus.Cancelled;

		// Ghi nối tiếp lý do hủy vào Ghi chú hiện tại
		var cancelNote = $"[ĐÃ HỦY: {request.Reason}]";
		prescription.Note = string.IsNullOrWhiteSpace(prescription.Note)
			? cancelNote
			: $"{prescription.Note} | {cancelNote}";

		prescription.UpdatedAt = DateTime.UtcNow;

		await _context.SaveChangesAsync(cancellationToken);
		return true;
	}
}
