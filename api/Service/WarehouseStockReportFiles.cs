using System.Globalization;
using api.Contract.Warehouse;
using api.Model.Enum;
using ClosedXML.Excel;
using MigraDoc.DocumentObjectModel;
using MigraDoc.DocumentObjectModel.Tables;
using MigraDoc.Rendering;
using PdfSharp.Drawing;
using PdfSharp.Fonts;
using PdfSharp.Pdf;

namespace api.Service;

internal static class WarehouseStockReportFiles
{
    private const string Title = "BÁO CÁO NHẬP – XUẤT – TỒN KHO";
    private const string Note = "Giá trị (VND) bằng số lượng nhân đơn giá danh mục hiện tại. Khi đơn giá thay đổi, báo cáo kỳ cũ có thể thay đổi. Hệ thống chưa ghi nhận điều chỉnh tồn riêng.";
    private const string ClosingTotalLabel = "Tổng giá trị tồn cuối kỳ";
    private static readonly string[] Headers = ["Thuốc", "Đơn vị", "Tồn đầu kỳ", "Nhập", "Xuất", "Điều chỉnh", "Tồn cuối kỳ"];
    private static readonly CultureInfo Vietnamese = CultureInfo.GetCultureInfo("vi-VN");

    public static byte[] GenerateExcel(IReadOnlyList<WarehouseStockReportRow> rows, DateOnly from, DateOnly to)
    {
        using var workbook = new XLWorkbook();
        var sheet = workbook.Worksheets.Add("Nhập xuất tồn");
        sheet.Range("A1:G1").Merge();
        sheet.Cell("A1").Value = Title;
        sheet.Cell("A1").Style.Font.SetBold().Font.SetFontSize(16);
        sheet.Range("A2:G2").Merge();
        sheet.Cell("A2").Value = PeriodLabel(from, to);
        sheet.Range("A3:G3").Merge();
        sheet.Cell("A3").Value = Note;
        sheet.Cell("A3").Style.Alignment.WrapText = true;
        sheet.Row(3).Height = 32;

        const int headerRow = 5;
        for (var i = 0; i < Headers.Length; i++) sheet.Cell(headerRow, i + 1).Value = Headers[i];
        var header = sheet.Range(headerRow, 1, headerRow, Headers.Length);
        header.Style.Font.SetBold().Font.SetFontColor(XLColor.White);
        header.Style.Fill.SetBackgroundColor(XLColor.FromHtml("#173B57"));

        var rowNumber = headerRow + 1;
        foreach (var item in rows)
        {
            sheet.Cell(rowNumber, 1).Value = item.MedicineName;
            sheet.Cell(rowNumber, 2).Value = UnitName(item.Unit);
            sheet.Cell(rowNumber, 3).Value = item.OpeningValue;
            sheet.Cell(rowNumber, 4).Value = item.ImportedValue;
            sheet.Cell(rowNumber, 5).Value = item.ExportedValue;
            sheet.Cell(rowNumber, 6).Value = item.AdjustmentValue;
            sheet.Cell(rowNumber, 7).Value = item.ClosingValue;
            rowNumber++;
        }

        if (rows.Count > 0)
        {
            sheet.Range(headerRow, 1, rowNumber - 1, Headers.Length).SetAutoFilter();
            sheet.Range(headerRow + 1, 3, rowNumber, Headers.Length).Style.NumberFormat.Format = "#,##0";
            sheet.Range(rowNumber, 1, rowNumber, 6).Merge();
            sheet.Cell(rowNumber, 1).Value = ClosingTotalLabel;
            sheet.Cell(rowNumber, 7).Value = rows.Sum(item => item.ClosingValue);
            sheet.Range(rowNumber, 1, rowNumber, Headers.Length).Style.Font.SetBold();
        }
        else
        {
            sheet.Range("A6:G6").Merge();
            sheet.Cell("A6").Value = "Không có dữ liệu trong khoảng ngày đã chọn.";
        }

        sheet.Column(1).Width = 42;
        sheet.Column(2).Width = 14;
        sheet.Columns(3, 7).Width = 17;
        sheet.SheetView.FreezeRows(headerRow);

        using var output = new MemoryStream();
        workbook.SaveAs(output);
        return output.ToArray();
    }

    public static byte[] GeneratePdf(IReadOnlyList<WarehouseStockReportRow> rows, DateOnly from, DateOnly to)
    {
        PdfFonts.Initialize();

        var document = new Document();
        document.Info.Title = Title;
        var normal = document.Styles[StyleNames.Normal]!;
        normal.Font.Name = "Noto Sans";
        normal.Font.Size = 9;

        var section = document.AddSection();
        section.PageSetup.PageFormat = PageFormat.A4;
        section.PageSetup.Orientation = Orientation.Landscape;
        section.PageSetup.LeftMargin = Unit.FromMillimeter(14);
        section.PageSetup.RightMargin = Unit.FromMillimeter(14);
        section.PageSetup.TopMargin = Unit.FromMillimeter(13);
        section.PageSetup.BottomMargin = Unit.FromMillimeter(13);

        var title = section.AddParagraph(Title);
        title.Format.Font.Size = 17;
        title.Format.Font.Bold = true;
        title.Format.Font.Color = Color.FromRgb(23, 59, 87);
        title.Format.SpaceAfter = Unit.FromPoint(5);
        section.AddParagraph(PeriodLabel(from, to));
        var note = section.AddParagraph(Note);
        note.Format.SpaceAfter = Unit.FromPoint(10);

        if (rows.Count == 0) section.AddParagraph("Không có dữ liệu trong khoảng ngày đã chọn.");
        else AddPdfTable(section.AddTable(), rows);

        var footer = section.Footers.Primary.AddParagraph("Trang ");
        footer.Format.Alignment = ParagraphAlignment.Right;
        footer.AddPageField();
        var renderer = new PdfDocumentRenderer { Document = document, Language = "vi-VN" };
        var fontOptions = new XPdfFontOptions(PdfFontEncoding.Unicode, PdfFontEmbedding.EmbedCompleteFontFile);
        // Keep the component glyphs used by Vietnamese accented letters in the embedded fonts.
        renderer.PdfDocument.AddCharacters(new XFont("Noto Sans", 9, XFontStyleEx.Regular, fontOptions), " ");
        renderer.PdfDocument.AddCharacters(new XFont("Noto Sans", 9, XFontStyleEx.Bold, fontOptions), " ");
        renderer.RenderDocument();
        using var output = new MemoryStream();
        renderer.PdfDocument.Save(output, false);
        return output.ToArray();
    }

    private static void AddPdfTable(Table table, IReadOnlyList<WarehouseStockReportRow> rows)
    {
        int[] widths = [84, 24, 32, 29, 29, 32, 35];
        foreach (var width in widths) table.AddColumn(Unit.FromMillimeter(width));
        table.Borders.Color = Color.FromRgb(217, 228, 235);
        table.Borders.Width = Unit.FromPoint(0.5);

        var header = table.AddRow();
        header.HeadingFormat = true;
        header.Format.Font.Bold = true;
        header.Format.Font.Color = Colors.White;
        header.Shading.Color = Color.FromRgb(23, 59, 87);
        FillPdfRow(header, Headers);

        foreach (var item in rows)
        {
            var row = table.AddRow();
            FillPdfRow(row, [item.MedicineName, UnitName(item.Unit), Number(item.OpeningValue),
                Number(item.ImportedValue), Number(item.ExportedValue), Number(item.AdjustmentValue),
                Number(item.ClosingValue)]);
        }

        var totalRow = table.AddRow();
        totalRow.Format.Font.Bold = true;
        FillPdfRow(totalRow, [ClosingTotalLabel, "", "", "", "", "", Number(rows.Sum(item => item.ClosingValue))]);
        totalRow.Cells[0].MergeRight = 5;
    }

    private static void FillPdfRow(Row row, string[] values)
    {
        row.TopPadding = Unit.FromPoint(4);
        row.BottomPadding = Unit.FromPoint(4);
        for (var i = 0; i < values.Length; i++)
        {
            var paragraph = row.Cells[i].AddParagraph(values[i]);
            if (i >= 2) paragraph.Format.Alignment = ParagraphAlignment.Right;
        }
    }

    private static string PeriodLabel(DateOnly from, DateOnly to) => $"Kỳ báo cáo {from:dd/MM/yyyy} – {to:dd/MM/yyyy} (giờ Việt Nam)";
    private static string Number(decimal value) => value.ToString("N0", Vietnamese);

    private static string UnitName(MedicineUnit unit) => unit switch
    {
        MedicineUnit.Tablet => "Viên",
        MedicineUnit.Bottle => "Chai",
        MedicineUnit.Box => "Hộp",
        MedicineUnit.Tube => "Tuýp",
        MedicineUnit.Sachet => "Gói",
        _ => "Khác"
    };

    private sealed class PdfFonts : IFontResolver
    {
        static PdfFonts()
        {
            GlobalFontSettings.DefaultFontEncoding = PdfFontEncoding.Unicode;
            GlobalFontSettings.FontResolver = new PdfFonts();
        }

        public static void Initialize() { }

        public FontResolverInfo ResolveTypeface(string familyName, bool isBold, bool isItalic) =>
            new(isBold ? "Bold" : "Regular");

        public byte[] GetFont(string faceName)
        {
            var assembly = typeof(PdfFonts).Assembly;
            using var resource = assembly.GetManifestResourceStream($"api.Resources.Fonts.NotoSans-{faceName}.ttf")
                ?? throw new InvalidOperationException("Không tìm thấy font Noto Sans cho PDF.");
            using var output = new MemoryStream();
            resource.CopyTo(output);
            return output.ToArray();
        }
    }
}
