using api.Model.Enum;

namespace api.Contract.Warehouse;

internal sealed record WarehouseStockReportRow(
    Guid MedicineUuid,
    string MedicineName,
    MedicineUnit Unit,
    long OpeningQuantity,
    long ImportedQuantity,
    long ExportedQuantity,
    long AdjustmentQuantity,
    int CatalogPrice)
{
    public long ClosingQuantity => OpeningQuantity + ImportedQuantity - ExportedQuantity + AdjustmentQuantity;
    public decimal OpeningValue => OpeningQuantity * (decimal)CatalogPrice;
    public decimal ImportedValue => ImportedQuantity * (decimal)CatalogPrice;
    public decimal ExportedValue => ExportedQuantity * (decimal)CatalogPrice;
    public decimal AdjustmentValue => AdjustmentQuantity * (decimal)CatalogPrice;
    public decimal ClosingValue => ClosingQuantity * (decimal)CatalogPrice;
}
