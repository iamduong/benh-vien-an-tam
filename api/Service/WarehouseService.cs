using api.Contract.Warehouse;
using api.Lib;
using api.Model;
using api.Model.Enum;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace api.Service;

[NonController]
public sealed class WarehouseService(DBContext dbContext) : ControllerBase
{
    public async Task<IActionResult> GetProviders(bool includeDeleted, CancellationToken cancellationToken)
    {
        var hospitalUuid = GetHospitalUuid();
        var items = await dbContext.Providers.AsNoTracking()
            .Where(item => includeDeleted || item.DeletedAt == null)
            .OrderBy(item => item.Name)
            .Select(item => new
            {
                item.Uuid,
                item.Name,
                item.Address,
                item.Hotline,
                item.Status,
                item.CreatedAt,
                item.UpdatedAt,
                item.DeletedAt,
                InvoiceCount = hospitalUuid.HasValue
                    ? dbContext.ImportTickets.Count(ticket =>
                        ticket.ProviderUuid == item.Uuid &&
                        ticket.HospitalUuid == hospitalUuid &&
                        ticket.DeletedAt == null)
                    : 0
            })
            .ToListAsync(cancellationToken);
        return Ok(new { message = "Lấy danh sách nhà cung cấp thành công.", data = items });
    }

    public async Task<IActionResult> GetProviderDetail(Guid uuid, CancellationToken cancellationToken)
    {
        if (!await CanReadStock(cancellationToken)) return Forbid();
        var hospitalUuid = GetHospitalUuid();
        if (!hospitalUuid.HasValue) return Forbid();

        var provider = await dbContext.Providers.AsNoTracking()
            .Where(item => item.Uuid == uuid)
            .Select(item => new
            {
                item.Uuid,
                item.Name,
                item.Address,
                item.Hotline,
                item.Status,
                item.CreatedAt,
                item.UpdatedAt,
                item.DeletedAt,
                InvoiceCount = dbContext.ImportTickets.Count(ticket =>
                    ticket.ProviderUuid == item.Uuid &&
                    ticket.HospitalUuid == hospitalUuid &&
                    ticket.DeletedAt == null)
            })
            .FirstOrDefaultAsync(cancellationToken);
        if (provider is null) return NotFound(new { message = "Không tìm thấy nhà cung cấp." });

        var imports = await dbContext.ImportTickets.AsNoTracking()
            .Where(ticket => ticket.ProviderUuid == uuid && ticket.HospitalUuid == hospitalUuid && ticket.DeletedAt == null)
            .OrderByDescending(ticket => ticket.CreatedAt)
            .Select(ticket => new
            {
                ticket.Uuid,
                ticket.Note,
                Status = ticket.Status.ToString(),
                ticket.CreatedAt,
                ticket.UpdatedAt,
                Details = dbContext.ImportTicketDetails
                    .Where(detail => detail.ImportTicketUuid == ticket.Uuid)
                    .Join(dbContext.Medicines, detail => detail.MedicineUuid, medicine => medicine.Uuid,
                        (detail, medicine) => new
                        {
                            detail.MedicineUuid,
                            MedicineName = medicine.Name,
                            medicine.Unit,
                            detail.Quantity,
                            detail.Price
                        })
                    .ToList()
            })
            .ToListAsync(cancellationToken);

        return Ok(new { message = "Lấy chi tiết nhà cung cấp thành công.", data = new { provider, imports } });
    }

    public async Task<IActionResult> CreateProvider(ProviderRequest request, CancellationToken cancellationToken)
    {
        var now = DateTime.UtcNow;
        var provider = new Provider { Uuid = Guid.NewGuid(), Name = request.Name.Trim(), Address = request.Address.Trim(), Hotline = request.Hotline.Trim(), Status = request.Status, CreatedAt = now, UpdatedAt = now };
        dbContext.Providers.Add(provider);
        await dbContext.SaveChangesAsync(cancellationToken);
        return Created($"/api/warehouse/providers/{provider.Uuid}", new { message = "Đã thêm nhà cung cấp.", data = provider });
    }

    public async Task<IActionResult> UpdateProvider(Guid uuid, ProviderRequest request, CancellationToken cancellationToken)
    {
        var provider = await dbContext.Providers.FirstOrDefaultAsync(item => item.Uuid == uuid && item.DeletedAt == null, cancellationToken);
        if (provider is null) return NotFound(new { message = "Không tìm thấy nhà cung cấp." });
        provider.Name = request.Name.Trim(); provider.Address = request.Address.Trim(); provider.Hotline = request.Hotline.Trim(); provider.Status = request.Status; provider.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Đã cập nhật nhà cung cấp.", data = provider });
    }

    public async Task<IActionResult> DeleteProvider(Guid uuid, CancellationToken cancellationToken)
    {
        var provider = await dbContext.Providers.FirstOrDefaultAsync(item => item.Uuid == uuid && item.DeletedAt == null, cancellationToken);
        if (provider is null) return NotFound(new { message = "Không tìm thấy nhà cung cấp." });
        provider.DeletedAt = provider.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Đã xóa nhà cung cấp." });
    }

    public async Task<IActionResult> RestoreProvider(Guid uuid, CancellationToken cancellationToken)
    {
        var provider = await dbContext.Providers.FirstOrDefaultAsync(item => item.Uuid == uuid && item.DeletedAt != null, cancellationToken);
        if (provider is null) return NotFound(new { message = "Không tìm thấy nhà cung cấp đã xóa." });
        provider.DeletedAt = null; provider.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Đã khôi phục nhà cung cấp.", data = provider });
    }

    public async Task<IActionResult> GetMovementReport(
        WarehouseMovementReportQuery query, CancellationToken cancellationToken)
    {
        var hospitalUuid = GetHospitalUuid();
        if (!await CanReadReport(hospitalUuid, cancellationToken)) return Forbid();
        if (GetReportPeriod(query) is not { } period) return InvalidReportPeriod();

        var movements = ReportMovements(hospitalUuid, query.MedicineUuid)
            .Where(line => line.OccurredAt >= period.Start && line.OccurredAt < period.End);
        if (query.Type is { } type) movements = movements.Where(line => line.Type == type);
        if (query.Status is { } status) movements = movements.Where(line => line.Status == status);
        if (query.ProviderUuid is { } provider) movements = movements.Where(line => line.ProviderUuid == provider);

        var rows = await (
            from line in movements
            join medicine in dbContext.Medicines.AsNoTracking() on line.MedicineUuid equals medicine.Uuid
            orderby line.OccurredAt descending, line.TicketUuid, line.DetailUuid
            select new
            {
                line.TicketUuid,
                line.DetailUuid,
                line.Type,
                line.Status,
                line.OccurredAt,
                line.MedicineUuid,
                MedicineName = medicine.Name,
                medicine.Unit,
                line.Quantity,
                line.Price,
                Total = line.Quantity * line.Price,
                line.ProviderUuid,
                ProviderName = dbContext.Providers.Where(item => item.Uuid == line.ProviderUuid)
                    .Select(item => item.Name).FirstOrDefault()
            }).ToListAsync(cancellationToken);

        return Ok(new { data = rows });
    }

    public async Task<IActionResult> GetStockReport(
        WarehouseStockReportQuery query, CancellationToken cancellationToken)
    {
        var hospitalUuid = GetHospitalUuid();
        if (!await CanReadReport(hospitalUuid, cancellationToken)) return Forbid();
        if (GetReportPeriod(query) is not { } period) return InvalidReportPeriod();

        var rows = await ReadStockReport(hospitalUuid, query.MedicineUuid, period, cancellationToken);
        return Ok(new { data = rows });
    }

    public async Task<IActionResult> GetStockCard(
        WarehouseStockReportQuery query, CancellationToken cancellationToken)
    {
        var hospitalUuid = GetHospitalUuid();
        if (!await CanReadReport(hospitalUuid, cancellationToken)) return Forbid();
        if (GetReportPeriod(query) is not { } period) return InvalidReportPeriod();
        if (query.MedicineUuid is not { } medicineUuid || medicineUuid == Guid.Empty)
            return BadRequest(new { message = "Vui lòng chọn thuốc để xem thẻ kho." });

        var medicine = await dbContext.Medicines.AsNoTracking().Where(item => item.Uuid == medicineUuid)
            .Select(item => new { item.Uuid, item.Name, item.Unit })
            .SingleOrDefaultAsync(cancellationToken);
        if (medicine is null) return NotFound(new { message = "Không tìm thấy thuốc." });

        var movements = ConfirmedMovements(hospitalUuid, medicineUuid, period.End);
        await using var snapshot = await dbContext.Database.BeginTransactionAsync(
            System.Data.IsolationLevel.RepeatableRead, cancellationToken);
        var openingQuantity = await movements.Where(line => line.OccurredAt < period.Start)
            .SumAsync(line => line.Type == WarehouseReportTicketType.Import ? line.Quantity : -line.Quantity,
                cancellationToken);
        var lines = await movements.Where(line => line.OccurredAt >= period.Start)
            .OrderBy(line => line.OccurredAt).ThenBy(line => line.TicketUuid).ThenBy(line => line.DetailUuid)
            .Select(line => new { line.TicketUuid, line.DetailUuid, line.Type, line.OccurredAt, line.Quantity })
            .ToListAsync(cancellationToken);
        await snapshot.CommitAsync(cancellationToken);

        var balance = openingQuantity;
        var entries = lines.Select(line =>
        {
            var imported = line.Type == WarehouseReportTicketType.Import ? line.Quantity : 0L;
            var exported = line.Type == WarehouseReportTicketType.Export ? line.Quantity : 0L;
            balance += imported - exported;
            return new
            {
                line.TicketUuid,
                line.DetailUuid,
                line.Type,
                line.OccurredAt,
                ImportedQuantity = imported,
                ExportedQuantity = exported,
                AdjustmentQuantity = 0L,
                BalanceQuantity = balance
            };
        }).ToArray();

        return Ok(new { data = new { medicine, openingQuantity, closingQuantity = balance, entries } });
    }

    public async Task<IActionResult> ExportStockReport(
        WarehouseStockReportQuery query,
        WarehouseReportExportFormat format,
        CancellationToken cancellationToken)
    {
        var hospitalUuid = GetHospitalUuid();
        if (!await CanReadReport(hospitalUuid, cancellationToken)) return Forbid();
        if (GetReportPeriod(query) is not { } period) return InvalidReportPeriod();

        var rows = await ReadStockReport(hospitalUuid, query.MedicineUuid, period, cancellationToken);
        var fileName = $"bao-cao-ton-kho-{query.From:yyyy-MM-dd}-{query.To:yyyy-MM-dd}";
        return format switch
        {
            WarehouseReportExportFormat.Xlsx => File(
                WarehouseStockReportFiles.GenerateExcel(rows, query.From!.Value, query.To!.Value),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fileName + ".xlsx"),
            WarehouseReportExportFormat.Pdf => File(
                WarehouseStockReportFiles.GeneratePdf(rows, query.From!.Value, query.To!.Value),
                "application/pdf", fileName + ".pdf"),
            _ => BadRequest(new { message = "Định dạng xuất không hợp lệ." })
        };
    }

    public async Task<IActionResult> GetReportOptions(CancellationToken cancellationToken)
    {
        var hospitalUuid = GetHospitalUuid();
        if (!await CanReadReport(hospitalUuid, cancellationToken)) return Forbid();

        var movements = ReportMovements(hospitalUuid, null);
        var medicines = await dbContext.Medicines.AsNoTracking()
            .Where(item => movements.Any(line => line.MedicineUuid == item.Uuid))
            .OrderBy(item => item.Name).ThenBy(item => item.Uuid)
            .Select(item => new { item.Uuid, item.Name, item.Unit }).ToListAsync(cancellationToken);
        var providers = await dbContext.Providers.AsNoTracking()
            .Where(item => movements.Any(line => line.ProviderUuid == item.Uuid))
            .OrderBy(item => item.Name).ThenBy(item => item.Uuid)
            .Select(item => new { item.Uuid, item.Name }).ToListAsync(cancellationToken);

        return Ok(new { data = new { medicines, providers } });
    }

    public async Task<IActionResult> GetReportTicket(
        WarehouseReportTicketType type, Guid ticketUuid, CancellationToken cancellationToken)
    {
        var hospitalUuid = GetHospitalUuid();
        if (!await CanReadReport(hospitalUuid, cancellationToken)) return Forbid();

        var lines = await (
            from line in ReportMovements(hospitalUuid, null)
            join medicine in dbContext.Medicines.AsNoTracking() on line.MedicineUuid equals medicine.Uuid
            where line.Type == type && line.TicketUuid == ticketUuid
            orderby medicine.Name, line.DetailUuid
            select new
            {
                Line = line,
                MedicineName = medicine.Name,
                medicine.Unit,
                ProviderName = dbContext.Providers.Where(item => item.Uuid == line.ProviderUuid)
                    .Select(item => item.Name).FirstOrDefault()
            }).ToListAsync(cancellationToken);
        if (lines.Count == 0) return NotFound(new { message = "Không tìm thấy phiếu kho." });

        var first = lines[0];
        return Ok(new
        {
            data = new
            {
                Uuid = first.Line.TicketUuid,
                first.Line.ProviderUuid,
                first.ProviderName,
                first.Line.Note,
                first.Line.Status,
                first.Line.CreatedAt,
                first.Line.UpdatedAt,
                Details = lines.Select(item => new
                {
                    item.Line.MedicineUuid,
                    item.MedicineName,
                    item.Unit,
                    item.Line.Quantity,
                    item.Line.Price
                }).ToArray()
            }
        });
    }

    private Task<bool> CanReadReport(Guid? hospitalUuid, CancellationToken cancellationToken) =>
        dbContext.HasBranchPermission(User, hospitalUuid, PermissionAction.Read, cancellationToken, "bao-cao-kho");

    private BadRequestObjectResult InvalidReportPeriod() =>
        BadRequest(new { message = "Khoảng ngày báo cáo không hợp lệ." });

    private static (DateTime Start, DateTime End)? GetReportPeriod(WarehouseStockReportQuery query)
    {
        if (query.From is not { } from || query.To is not { } to ||
            from > to || from == DateOnly.MinValue || to == DateOnly.MaxValue) return null;

        var vietnamOffset = TimeSpan.FromHours(7);
        return (
            new DateTimeOffset(from.ToDateTime(TimeOnly.MinValue), vietnamOffset).UtcDateTime,
            new DateTimeOffset(to.AddDays(1).ToDateTime(TimeOnly.MinValue), vietnamOffset).UtcDateTime);
    }

    private Task<List<WarehouseStockReportRow>> ReadStockReport(
        Guid? hospitalUuid, Guid? medicineUuid, (DateTime Start, DateTime End) period,
        CancellationToken cancellationToken)
    {
        var totals = ConfirmedMovements(hospitalUuid, medicineUuid, period.End)
            .GroupBy(line => line.MedicineUuid)
            .Select(group => new
            {
                MedicineUuid = group.Key,
                Opening = group.Sum(line => line.OccurredAt < period.Start
                    ? (line.Type == WarehouseReportTicketType.Import ? line.Quantity : -line.Quantity) : 0L),
                Imported = group.Sum(line => line.OccurredAt >= period.Start &&
                    line.Type == WarehouseReportTicketType.Import ? line.Quantity : 0L),
                Exported = group.Sum(line => line.OccurredAt >= period.Start &&
                    line.Type == WarehouseReportTicketType.Export ? line.Quantity : 0L)
            });

        return (
            from total in totals
            join medicine in dbContext.Medicines.AsNoTracking() on total.MedicineUuid equals medicine.Uuid
            orderby medicine.Name, medicine.Uuid
            select new WarehouseStockReportRow(medicine.Uuid, medicine.Name, medicine.Unit,
                total.Opening, total.Imported, total.Exported, 0L, medicine.Price)).ToListAsync(cancellationToken);
    }

    private IQueryable<ReportMovement> ConfirmedMovements(Guid? hospitalUuid, Guid? medicineUuid, DateTime end) =>
        ReportMovements(hospitalUuid, medicineUuid)
            .Where(line => line.Status == WarehouseReportTicketStatus.Confirmed && line.OccurredAt < end);

    private IQueryable<ReportMovement> ReportMovements(Guid? hospitalUuid, Guid? medicineUuid)
    {
        var imports =
            from ticket in dbContext.ImportTickets.AsNoTracking()
            join detail in dbContext.ImportTicketDetails.AsNoTracking() on ticket.Uuid equals detail.ImportTicketUuid
            where ticket.HospitalUuid == hospitalUuid && ticket.DeletedAt == null &&
                (!medicineUuid.HasValue || detail.MedicineUuid == medicineUuid)
            select new ReportMovement
            {
                TicketUuid = ticket.Uuid,
                DetailUuid = detail.Uuid,
                MedicineUuid = detail.MedicineUuid,
                ProviderUuid = ticket.ProviderUuid,
                Type = WarehouseReportTicketType.Import,
                Status = (WarehouseReportTicketStatus)ticket.Status,
                OccurredAt = ticket.Status == ImportTicketStatus.Confirmed ? ticket.UpdatedAt : ticket.CreatedAt,
                CreatedAt = ticket.CreatedAt,
                UpdatedAt = ticket.UpdatedAt,
                Note = ticket.Note,
                Quantity = (long)detail.Quantity,
                Price = detail.Price
            };
        var exports =
            from ticket in dbContext.ExportTickets.AsNoTracking()
            join detail in dbContext.ExportTicketDetails.AsNoTracking() on ticket.Uuid equals detail.ExportTicketUuid
            where ticket.HospitalUuid == hospitalUuid && ticket.DeletedAt == null &&
                (!medicineUuid.HasValue || detail.MedicineUuid == medicineUuid)
            select new ReportMovement
            {
                TicketUuid = ticket.Uuid,
                DetailUuid = detail.Uuid,
                MedicineUuid = detail.MedicineUuid,
                ProviderUuid = null,
                Type = WarehouseReportTicketType.Export,
                Status = (WarehouseReportTicketStatus)ticket.Status,
                OccurredAt = ticket.Status == ExportTicketStatus.Confirmed ? ticket.UpdatedAt : ticket.CreatedAt,
                CreatedAt = ticket.CreatedAt,
                UpdatedAt = ticket.UpdatedAt,
                Note = ticket.Note,
                Quantity = (long)detail.Quantity,
                Price = detail.Price
            };
        return imports.Concat(exports);
    }

    private sealed class ReportMovement
    {
        public Guid TicketUuid { get; init; }
        public Guid DetailUuid { get; init; }
        public Guid? MedicineUuid { get; init; }
        public Guid? ProviderUuid { get; init; }
        public WarehouseReportTicketType Type { get; init; }
        public WarehouseReportTicketStatus Status { get; init; }
        public DateTime OccurredAt { get; init; }
        public DateTime CreatedAt { get; init; }
        public DateTime UpdatedAt { get; init; }
        public string Note { get; init; } = string.Empty;
        public long Quantity { get; init; }
        public int Price { get; init; }
    }

    public async Task<IActionResult> GetInventory(CancellationToken cancellationToken)
    {
        if (!await CanReadStock(cancellationToken)) return Forbid();
        var hospitalUuid = GetHospitalUuid();
        if (!hospitalUuid.HasValue) return Forbid();
        var items = await (from inventory in dbContext.MedicineInventories.AsNoTracking()
                           join medicine in dbContext.Medicines.AsNoTracking() on inventory.MedicineUuid equals medicine.Uuid
                           where inventory.HospitalUuid == hospitalUuid && inventory.DeletedAt == null && medicine.DeletedAt == null
                           orderby medicine.Name
                           select new { inventory.Uuid, inventory.MedicineUuid, MedicineName = medicine.Name, medicine.Unit, medicine.Price, inventory.Quantity, inventory.MinimumQuantity, inventory.UpdatedAt }).ToListAsync(cancellationToken);
        return Ok(new { message = "Lấy tồn kho thành công.", data = items });
    }

    public async Task<IActionResult> GetOptions(CancellationToken cancellationToken)
    {
        if (!await CanReadStock(cancellationToken)) return Forbid();
        var medicines = await dbContext.Medicines.AsNoTracking().Where(item => item.DeletedAt == null && item.Status == BaseStatus.Active).OrderBy(item => item.Name).Select(item => new { item.Uuid, item.Name, item.Unit, item.Price }).ToListAsync(cancellationToken);
        var providers = await dbContext.Providers.AsNoTracking().Where(item => item.DeletedAt == null && item.Status == ProviderStatus.Active).OrderBy(item => item.Name).Select(item => new { item.Uuid, item.Name, item.Address, item.Hotline, item.Status }).ToListAsync(cancellationToken);
        return Ok(new { message = "Lấy lựa chọn kho thành công.", data = new { medicines, providers } });
    }

    public async Task<IActionResult> GetImports(CancellationToken cancellationToken) => await GetTickets(true, cancellationToken);

    public async Task<IActionResult> GetExports(CancellationToken cancellationToken) => await GetTickets(false, cancellationToken);

    public async Task<IActionResult> CreateImport(CreateImportTicketRequest request, CancellationToken cancellationToken)
    {
        if (!await CanHandleTicket(true, PermissionAction.Create, cancellationToken)) return Forbid();
        var session = GetSession(); if (session is null) return Forbid();
        if (!await dbContext.Providers.AnyAsync(item => item.Uuid == request.ProviderUuid && item.DeletedAt == null && item.Status == ProviderStatus.Active, cancellationToken)) return BadRequest(new { message = "Nhà cung cấp không hợp lệ." });
        if (!await DetailsAreValid(request.Details, cancellationToken)) return BadRequest(new { message = "Chi tiết nhập hàng không hợp lệ." });
        var now = DateTime.UtcNow;
        var ticket = new ImportTicket { Uuid = Guid.NewGuid(), HospitalUuid = session.Value.Hospital, AccountUuid = session.Value.Account, ProviderUuid = request.ProviderUuid, Note = request.Note.Trim(), Status = ImportTicketStatus.Pending, CreatedAt = now, UpdatedAt = now };
        dbContext.ImportTickets.Add(ticket);
        dbContext.ImportTicketDetails.AddRange(request.Details.Map(item => new ImportTicketDetail { Uuid = Guid.NewGuid(), ImportTicketUuid = ticket.Uuid, MedicineUuid = item.MedicineUuid, Quantity = item.Quantity, Price = item.Price }));
        await dbContext.SaveChangesAsync(cancellationToken);
        return Created($"/api/warehouse/imports/{ticket.Uuid}", new { message = "Đã tạo phiếu nhập hàng.", data = ticket });
    }

    public async Task<IActionResult> CreateExport(CreateExportTicketRequest request, CancellationToken cancellationToken)
    {
        if (!await CanHandleTicket(false, PermissionAction.Create, cancellationToken)) return Forbid();
        var session = GetSession(); if (session is null) return Forbid();
        if (!await DetailsAreValid(request.Details, cancellationToken)) return BadRequest(new { message = "Chi tiết xuất hàng không hợp lệ." });
        var now = DateTime.UtcNow;
        var ticket = new ExportTicket { Uuid = Guid.NewGuid(), HospitalUuid = session.Value.Hospital, AccountUuid = session.Value.Account, Note = request.Note.Trim(), Status = ExportTicketStatus.Pending, CreatedAt = now, UpdatedAt = now };
        dbContext.ExportTickets.Add(ticket);
        dbContext.ExportTicketDetails.AddRange(request.Details.Map(item => new ExportTicketDetail { Uuid = Guid.NewGuid(), ExportTicketUuid = ticket.Uuid, MedicineUuid = item.MedicineUuid, Quantity = item.Quantity, Price = item.Price }));
        await dbContext.SaveChangesAsync(cancellationToken);
        return Created($"/api/warehouse/exports/{ticket.Uuid}", new { message = "Đã tạo phiếu xuất hàng.", data = ticket });
    }

    public async Task<IActionResult> UpdateImport(Guid uuid, CreateImportTicketRequest request, CancellationToken cancellationToken)
    {
        if (!await CanHandleTicket(true, PermissionAction.Update, cancellationToken)) return Forbid();
        var hospitalUuid = GetHospitalUuid();
        if (!hospitalUuid.HasValue) return Forbid();
        if (!await dbContext.Providers.AnyAsync(item => item.Uuid == request.ProviderUuid && item.DeletedAt == null && item.Status == ProviderStatus.Active, cancellationToken))
            return BadRequest(new { message = "Nhà cung cấp không hợp lệ." });
        if (!await DetailsAreValid(request.Details, cancellationToken))
            return BadRequest(new { message = "Chi tiết nhập hàng không hợp lệ." });

        var ticket = await dbContext.ImportTickets.FirstOrDefaultAsync(
            item => item.Uuid == uuid && item.HospitalUuid == hospitalUuid && item.Status == ImportTicketStatus.Pending,
            cancellationToken);
        if (ticket is null) return NotFound(new { message = "Không tìm thấy phiếu nhập đang chờ xác nhận." });

        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
        var currentDetails = await dbContext.ImportTicketDetails
            .Where(item => item.ImportTicketUuid == uuid)
            .ToListAsync(cancellationToken);
        dbContext.ImportTicketDetails.RemoveRange(currentDetails);
        dbContext.ImportTicketDetails.AddRange(request.Details.Map(item => new ImportTicketDetail
        {
            Uuid = Guid.NewGuid(),
            ImportTicketUuid = ticket.Uuid,
            MedicineUuid = item.MedicineUuid,
            Quantity = item.Quantity,
            Price = item.Price
        }));
        ticket.ProviderUuid = request.ProviderUuid;
        ticket.Note = request.Note.Trim();
        ticket.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Ok(new { message = "Đã cập nhật phiếu nhập đang chờ.", data = ticket });
    }

    public async Task<IActionResult> UpdateExport(Guid uuid, CreateExportTicketRequest request, CancellationToken cancellationToken)
    {
        if (!await CanHandleTicket(false, PermissionAction.Update, cancellationToken)) return Forbid();
        var hospitalUuid = GetHospitalUuid();
        if (!hospitalUuid.HasValue) return Forbid();
        if (!await DetailsAreValid(request.Details, cancellationToken))
            return BadRequest(new { message = "Chi tiết xuất hàng không hợp lệ." });

        var ticket = await dbContext.ExportTickets.FirstOrDefaultAsync(
            item => item.Uuid == uuid && item.HospitalUuid == hospitalUuid && item.Status == ExportTicketStatus.Pending,
            cancellationToken);
        if (ticket is null) return NotFound(new { message = "Không tìm thấy phiếu xuất đang chờ xác nhận." });

        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
        var currentDetails = await dbContext.ExportTicketDetails
            .Where(item => item.ExportTicketUuid == uuid)
            .ToListAsync(cancellationToken);
        dbContext.ExportTicketDetails.RemoveRange(currentDetails);
        dbContext.ExportTicketDetails.AddRange(request.Details.Map(item => new ExportTicketDetail
        {
            Uuid = Guid.NewGuid(),
            ExportTicketUuid = ticket.Uuid,
            MedicineUuid = item.MedicineUuid,
            Quantity = item.Quantity,
            Price = item.Price
        }));
        ticket.Note = request.Note.Trim();
        ticket.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Ok(new { message = "Đã cập nhật phiếu xuất đang chờ.", data = ticket });
    }

    public Task<IActionResult> ConfirmImport(Guid uuid, CancellationToken cancellationToken) => ConfirmTicket(uuid, true, cancellationToken);

    public Task<IActionResult> ConfirmExport(Guid uuid, CancellationToken cancellationToken) => ConfirmTicket(uuid, false, cancellationToken);

    public Task<IActionResult> CancelImport(Guid uuid, CancellationToken cancellationToken) => CancelTicket(uuid, true, cancellationToken);

    public Task<IActionResult> CancelExport(Guid uuid, CancellationToken cancellationToken) => CancelTicket(uuid, false, cancellationToken);
    public Task<IActionResult> RejectImport(Guid uuid, CancellationToken cancellationToken) => CancelTicket(uuid, true, cancellationToken, reject: true);
    public Task<IActionResult> RejectExport(Guid uuid, CancellationToken cancellationToken) => CancelTicket(uuid, false, cancellationToken, reject: true);

    private async Task<IActionResult> GetTickets(bool import, CancellationToken cancellationToken)
    {
        if (!await CanHandleTicket(import, PermissionAction.Read, cancellationToken)) return Forbid();
        var hospitalUuid = GetHospitalUuid(); if (!hospitalUuid.HasValue) return Forbid();
        if (import)
        {
            var items = await dbContext.ImportTickets.AsNoTracking().Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null).OrderByDescending(item => item.CreatedAt).Select(item => new { item.Uuid, item.ProviderUuid, ProviderName = dbContext.Providers.Where(provider => provider.Uuid == item.ProviderUuid).Select(provider => provider.Name).FirstOrDefault(), item.Note, Status = item.Status.ToString(), item.CreatedAt, item.UpdatedAt, Details = dbContext.ImportTicketDetails.Where(detail => detail.ImportTicketUuid == item.Uuid).Join(dbContext.Medicines, detail => detail.MedicineUuid, medicine => medicine.Uuid, (detail, medicine) => new { detail.MedicineUuid, MedicineName = medicine.Name, medicine.Unit, detail.Quantity, detail.Price }).ToList() }).ToListAsync(cancellationToken);
            return Ok(new { message = "Lấy phiếu nhập thành công.", data = items });
        }
        var exports = await dbContext.ExportTickets.AsNoTracking().Where(item => item.HospitalUuid == hospitalUuid && item.DeletedAt == null).OrderByDescending(item => item.CreatedAt).Select(item => new { item.Uuid, item.Note, Status = item.Status.ToString(), item.CreatedAt, item.UpdatedAt, Details = dbContext.ExportTicketDetails.Where(detail => detail.ExportTicketUuid == item.Uuid).Join(dbContext.Medicines, detail => detail.MedicineUuid, medicine => medicine.Uuid, (detail, medicine) => new { detail.MedicineUuid, MedicineName = medicine.Name, medicine.Unit, detail.Quantity, detail.Price }).ToList() }).ToListAsync(cancellationToken);
        return Ok(new { message = "Lấy phiếu xuất thành công.", data = exports });
    }

    private async Task<IActionResult> ConfirmTicket(Guid uuid, bool import, CancellationToken cancellationToken)
    {
        if (!await CanHandleTicket(import, PermissionAction.Update, cancellationToken)) return Forbid();
        var hospitalUuid = GetHospitalUuid(); if (!hospitalUuid.HasValue) return Forbid();
        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
        if (import)
        {
            var ticket = await dbContext.ImportTickets.FirstOrDefaultAsync(item => item.Uuid == uuid && item.HospitalUuid == hospitalUuid && item.Status == ImportTicketStatus.Pending, cancellationToken);
            if (ticket is null) return NotFound(new { message = "Không tìm thấy phiếu nhập đang chờ." });
            var details = await dbContext.ImportTicketDetails.Where(item => item.ImportTicketUuid == uuid).ToListAsync(cancellationToken);
            foreach (var detail in details) await ChangeInventory(hospitalUuid.Value, detail.MedicineUuid!.Value, detail.Quantity, cancellationToken);
            ticket.Status = ImportTicketStatus.Confirmed; ticket.UpdatedAt = DateTime.UtcNow;
        }
        else
        {
            var ticket = await dbContext.ExportTickets.FirstOrDefaultAsync(item => item.Uuid == uuid && item.HospitalUuid == hospitalUuid && item.Status == ExportTicketStatus.Pending, cancellationToken);
            if (ticket is null) return NotFound(new { message = "Không tìm thấy phiếu xuất đang chờ." });
            var details = await dbContext.ExportTicketDetails.Where(item => item.ExportTicketUuid == uuid).ToListAsync(cancellationToken);
            foreach (var detail in details) if (!await HasStock(hospitalUuid.Value, detail.MedicineUuid!.Value, detail.Quantity, cancellationToken)) return Conflict(new { message = "Tồn kho không đủ để xác nhận phiếu xuất." });
            foreach (var detail in details) await ChangeInventory(hospitalUuid.Value, detail.MedicineUuid!.Value, -detail.Quantity, cancellationToken);
            ticket.Status = ExportTicketStatus.Confirmed; ticket.UpdatedAt = DateTime.UtcNow;
        }
        await dbContext.SaveChangesAsync(cancellationToken); await transaction.CommitAsync(cancellationToken);
        return Ok(new { message = import ? "Đã xác nhận nhập hàng và cập nhật tồn kho." : "Đã xác nhận xuất hàng và cập nhật tồn kho." });
    }

    private async Task<IActionResult> CancelTicket(Guid uuid, bool import, CancellationToken cancellationToken, bool reject = false)
    {
        if (!await CanHandleTicket(import, PermissionAction.Update, cancellationToken)) return Forbid();
        var hospitalUuid = GetHospitalUuid(); if (!hospitalUuid.HasValue) return Forbid();
        if (import)
        {
            var item = await dbContext.ImportTickets.FirstOrDefaultAsync(x => x.Uuid == uuid && x.HospitalUuid == hospitalUuid && x.Status == ImportTicketStatus.Pending, cancellationToken);
            if (item is null) return NotFound(new { message = "Không tìm thấy phiếu nhập đang chờ." });
            item.Status = reject ? ImportTicketStatus.Rejected : ImportTicketStatus.Cancelled;
            item.UpdatedAt = DateTime.UtcNow;
        }
        else
        {
            var item = await dbContext.ExportTickets.FirstOrDefaultAsync(x => x.Uuid == uuid && x.HospitalUuid == hospitalUuid && x.Status == ExportTicketStatus.Pending, cancellationToken);
            if (item is null) return NotFound(new { message = "Không tìm thấy phiếu xuất đang chờ." });
            item.Status = reject ? ExportTicketStatus.Rejected : ExportTicketStatus.Cancelled;
            item.UpdatedAt = DateTime.UtcNow;
        }
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = reject ? "Đã từ chối phiếu." : "Đã hủy phiếu." });
    }

    private Task<bool> CanHandleTicket(bool import, PermissionAction action, CancellationToken cancellationToken) =>
        action == PermissionAction.Read
             ? dbContext.HasBranchPermission(User, GetHospitalUuid(), action, cancellationToken, import ? "nhap-hang" : "xuat-hang", "tong-quan-kho")
             : dbContext.HasBranchPermission(User, GetHospitalUuid(), action, cancellationToken, import ? "nhap-hang" : "xuat-hang");

    private Task<bool> CanReadStock(CancellationToken cancellationToken) =>
        dbContext.HasBranchPermission(User, GetHospitalUuid(), PermissionAction.Read, cancellationToken,
            "ton-kho", "nhap-hang", "xuat-hang", "tong-quan-kho");

    private async Task ChangeInventory(Guid hospitalUuid, Guid medicineUuid, int change, CancellationToken cancellationToken)
    {
        var item = await dbContext.MedicineInventories.FirstOrDefaultAsync(x => x.HospitalUuid == hospitalUuid && x.MedicineUuid == medicineUuid && x.DeletedAt == null, cancellationToken);
        if (item is null) { item = new MedicineInventory { Uuid = Guid.NewGuid(), HospitalUuid = hospitalUuid, MedicineUuid = medicineUuid, Quantity = 0, MinimumQuantity = 10, CreatedAt = DateTime.UtcNow }; dbContext.MedicineInventories.Add(item); }
        item.Quantity += change; item.UpdatedAt = DateTime.UtcNow;
    }

    private Task<bool> HasStock(Guid hospitalUuid, Guid medicineUuid, int quantity, CancellationToken cancellationToken) => dbContext.MedicineInventories.AnyAsync(item => item.HospitalUuid == hospitalUuid && item.MedicineUuid == medicineUuid && item.DeletedAt == null && item.Quantity >= quantity, cancellationToken);
    private async Task<bool> DetailsAreValid(IReadOnlyList<StockTicketDetailRequest> details, CancellationToken cancellationToken) => details.Count > 0 && details.Select(item => item.MedicineUuid).Distinct().Count() == details.Count && details.All(item => item.MedicineUuid != Guid.Empty && item.Quantity > 0 && item.Price >= 0) && await dbContext.Medicines.CountAsync(item => details.Select(detail => detail.MedicineUuid).Contains(item.Uuid) && item.DeletedAt == null, cancellationToken) == details.Count;
    private Guid? GetHospitalUuid() => User.GetHospitalUuid();
    private (Guid Hospital, Guid Account)? GetSession() { var hospital = User.GetHospitalUuid(); var account = User.GetAccountUuid(); return hospital.HasValue && account.HasValue ? (hospital.Value, account.Value) : null; }
}

file static class WarehouseEnumerableExtensions
{
    public static IEnumerable<TResult> Map<TSource, TResult>(this IEnumerable<TSource> source, Func<TSource, TResult> selector) => source.Select(selector);
}
