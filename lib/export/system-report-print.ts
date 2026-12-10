import { downloadExcelWorkbook, type ExcelSheetDefinition } from "@/lib/export/excel-export";
import type { SystemReportData } from "@/types/system-report";

const currencyFmt = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
});
const numberFmt = new Intl.NumberFormat("vi-VN");
const dateTimeFmt = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
});

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function categoryLabel(category: string): string {
  switch (category) {
    case "Audit":
      return "Audit Log";
    case "ApiError":
      return "Lỗi API";
    case "PaymentError":
      return "Lỗi thanh toán";
    case "SyncError":
      return "Lỗi đồng bộ";
    default:
      return category;
  }
}

export function exportSystemReportToExcel(report: SystemReportData) {
  const { summary, byBranch, byService, byTime, byStatus, usersAndRoles, auditAndErrors } = report;

  const sheets: ExcelSheetDefinition[] = [
    {
      name: "Tong_hop",
      headers: ["Nhóm chỉ số", "Chỉ số", "Giá trị"],
      rows: [
        ["Kỳ báo cáo", "Từ ngày - Đến ngày", `${report.filters.from} đến ${report.filters.to}`],
        ["Doanh thu", "Tổng doanh thu đã thu (VNĐ)", summary.totalRevenue],
        ["Doanh thu", "Doanh thu lịch khám (VNĐ)", summary.appointmentRevenue],
        ["Doanh thu", "Doanh thu đơn thuốc (VNĐ)", summary.prescriptionRevenue],
        ["Doanh thu", "Công nợ / chưa thanh toán (VNĐ)", summary.unpaidAmount],
        ["Bệnh nhân", "Tổng hồ sơ bệnh nhân", summary.totalPatients],
        ["Bệnh nhân", "Bệnh nhân đăng ký mới trong kỳ", summary.newPatientsInPeriod],
        ["Bệnh nhân", "Bệnh nhân có lịch khám trong kỳ", summary.activePatientsInPeriod],
        ["Lịch khám", "Tổng lịch khám trong kỳ", summary.totalAppointments],
        ["Lịch khám", "Hoàn thành", summary.doneAppointments],
        ["Lịch khám", "Đã hủy", summary.cancelledAppointments],
        ["Lịch khám", "Tỷ lệ hoàn thành (%)", summary.completionRate],
        ["Kho thuốc", "Tổng đầu mục tồn kho", summary.totalInventoryItems],
        ["Kho thuốc", "Tổng số lượng tồn", summary.totalInventoryQuantity],
        ["Kho thuốc", "Giá trị tồn kho (VNĐ)", summary.totalInventoryValue],
        ["Kho thuốc", "Thuốc dưới ngưỡng / Hết hàng", `${summary.lowStockCount} / ${summary.outOfStockCount}`],
        ["Kho thuốc", "Giá trị nhập đã duyệt (VNĐ)", summary.confirmedImportValue],
        ["Kho thuốc", "Giá trị xuất đã duyệt (VNĐ)", summary.confirmedExportValue],
        ["Người dùng", "Tổng tài khoản hoạt động", usersAndRoles.activeAccounts],
        ["Người dùng", "Tài khoản bệnh nhân / nội bộ", `${usersAndRoles.patientAccounts} / ${usersAndRoles.internalAccounts}`],
        ["Audit & Lỗi", "Audit / Lỗi API / Thanh toán / Đồng bộ", `${auditAndErrors.totalAuditLogs} / ${auditAndErrors.apiErrorsCount} / ${auditAndErrors.paymentErrorsCount} / ${auditAndErrors.syncErrorsCount}`],
      ],
    },
    {
      name: "Theo_chi_nhanh",
      headers: [
        "Chi nhánh",
        "Trạng thái",
        "Tổng lịch khám",
        "Hoàn thành",
        "Đã hủy",
        "Bệnh nhân",
        "Doanh thu khám (VNĐ)",
        "Doanh thu thuốc (VNĐ)",
        "Tổng doanh thu (VNĐ)",
        "Đầu mục kho",
        "Giá trị tồn kho (VNĐ)",
        "Thuốc cảnh báo",
        "Nhân sự",
      ],
      rows: byBranch.map((row) => [
        row.hospitalName,
        row.status,
        row.appointmentCount,
        row.doneCount,
        row.cancelledCount,
        row.patientCount,
        row.appointmentRevenue,
        row.prescriptionRevenue,
        row.totalRevenue,
        row.inventorySkuCount,
        row.inventoryValue,
        row.lowOrOutStockCount,
        row.staffCount,
      ]),
    },
    {
      name: "Theo_dich_vu",
      headers: [
        "Dịch vụ y tế",
        "Đơn giá (VNĐ)",
        "Lượt chỉ định",
        "Hoàn thành",
        "Đang thực hiện",
        "Doanh thu dịch vụ (VNĐ)",
        "Số chi nhánh cung cấp",
        "Trạng thái",
      ],
      rows: byService.map((row) => [
        row.serviceName,
        row.unitPrice,
        row.usageCount,
        row.completedCount,
        row.inProgressCount,
        row.totalRevenue,
        row.hospitalCount,
        row.status,
      ]),
    },
    {
      name: "Theo_thoi_gian",
      headers: [
        "Kỳ thời gian",
        "Số lịch khám",
        "Hoàn thành",
        "Đã hủy",
        "Bệnh nhân mới",
        "Doanh thu khám (VNĐ)",
        "Doanh thu thuốc (VNĐ)",
        "Tổng doanh thu (VNĐ)",
        "Nhập kho (VNĐ)",
        "Xuất kho (VNĐ)",
      ],
      rows: byTime.map((row) => [
        row.periodLabel,
        row.appointmentCount,
        row.doneCount,
        row.cancelledCount,
        row.newPatientsCount,
        row.appointmentRevenue,
        row.prescriptionRevenue,
        row.totalRevenue,
        row.importValue,
        row.exportValue,
      ]),
    },
    {
      name: "Theo_trang_thai",
      headers: ["Phân hệ", "Trạng thái", "Số lượng", "Giá trị (VNĐ)", "Tỷ trọng (%)"],
      rows: [
        ...byStatus.appointments.map((s) => ["Lịch khám", s.label, s.count, s.amount, s.percentage]),
        ...byStatus.prescriptions.map((s) => ["Đơn thuốc", s.label, s.count, s.amount, s.percentage]),
        ...byStatus.importTickets.map((s) => ["Phiếu nhập kho", s.label, s.count, s.amount, s.percentage]),
        ...byStatus.exportTickets.map((s) => ["Phiếu xuất kho", s.label, s.count, s.amount, s.percentage]),
      ],
    },
    {
      name: "Vai_tro_Phan_quyen",
      headers: [
        "Vai trò",
        "Phạm vi",
        "Bác sĩ",
        "Trạng thái",
        "Số tài khoản",
        "Số chức năng",
        "Số hành động quyền",
        "Danh sách quyền tiêu biểu",
      ],
      rows: usersAndRoles.roleBreakdown.map((r) => [
        r.roleName,
        r.scope,
        r.isDoctor,
        r.status,
        r.accountCount,
        r.permissionCount,
        r.actionCount,
        r.permissionsSummary,
      ]),
    },
    {
      name: "Lich_su_Hoat_dong",
      headers: ["Thời gian", "Phân hệ", "Hành động", "Đối tượng", "Chi nhánh", "Trạng thái", "Chi tiết"],
      rows: usersAndRoles.recentActivities.map((a) => [
        dateTimeFmt.format(new Date(a.timestamp)),
        a.category,
        a.action,
        a.subject,
        a.hospitalName,
        a.status,
        a.detail,
      ]),
    },
    {
      name: "Audit_va_Loi",
      headers: [
        "Mã sự kiện",
        "Thời gian",
        "Phân loại",
        "Mức độ",
        "Phương thức",
        "Đường dẫn",
        "Mã HTTP",
        "Thời gian (ms)",
        "Người thực hiện",
        "Chi nhánh",
        "Nguồn",
        "Thông điệp",
      ],
      rows: auditAndErrors.logs.map((log) => [
        log.id,
        dateTimeFmt.format(new Date(log.timestamp)),
        categoryLabel(log.category),
        log.severity,
        log.method,
        log.path,
        log.statusCode,
        log.durationMs,
        log.actor,
        log.hospitalName,
        log.source,
        log.message,
      ]),
    },
  ];

  const filename = `bao-cao-he-thong_${report.filters.from}_${report.filters.to}.xlsx`;
  downloadExcelWorkbook(filename, sheets);
}

export function printSystemReportAsPdf(report: SystemReportData): boolean {
  const printWindow = window.open("", "_blank", "width=1120,height=840");
  if (!printWindow) {
    return false;
  }

  const { summary, byBranch, byService, usersAndRoles, auditAndErrors } = report;
  const generatedAt = dateTimeFmt.format(new Date(report.generatedAt));

  const branchRowsHtml = byBranch
    .map(
      (b, idx) =>
        `<tr><td>${idx + 1}</td><td>${escapeHtml(b.hospitalName)}</td><td class="num">${numberFmt.format(b.appointmentCount)}</td><td class="num">${numberFmt.format(b.doneCount)}</td><td class="num">${numberFmt.format(b.patientCount)}</td><td class="num">${escapeHtml(currencyFmt.format(b.totalRevenue))}</td><td class="num">${escapeHtml(currencyFmt.format(b.inventoryValue))}</td><td class="num">${numberFmt.format(b.staffCount)}</td></tr>`,
    )
    .join("");

  const serviceRowsHtml = byService
    .slice(0, 20)
    .map(
      (s, idx) =>
        `<tr><td>${idx + 1}</td><td>${escapeHtml(s.serviceName)}</td><td class="num">${escapeHtml(currencyFmt.format(s.unitPrice))}</td><td class="num">${numberFmt.format(s.usageCount)}</td><td class="num">${numberFmt.format(s.completedCount)}</td><td class="num">${escapeHtml(currencyFmt.format(s.totalRevenue))}</td></tr>`,
    )
    .join("");

  const roleRowsHtml = usersAndRoles.roleBreakdown
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.roleName)}</td><td>${escapeHtml(r.scope)}</td><td class="num">${numberFmt.format(r.accountCount)}</td><td class="num">${numberFmt.format(r.permissionCount)}</td><td>${escapeHtml(r.permissionsSummary)}</td></tr>`,
    )
    .join("");

  const auditRowsHtml = auditAndErrors.logs
    .slice(0, 30)
    .map(
      (log) =>
        `<tr><td>${escapeHtml(dateTimeFmt.format(new Date(log.timestamp)))}</td><td>${escapeHtml(categoryLabel(log.category))}</td><td>${escapeHtml(log.method)} ${escapeHtml(log.path)}</td><td class="num">${log.statusCode}</td><td>${escapeHtml(log.message)}</td></tr>`,
    )
    .join("");

  printWindow.document.write(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Báo cáo hệ thống (${escapeHtml(report.filters.from)} - ${escapeHtml(report.filters.to)})</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; color: #173b57; margin: 0; font-size: 11px; line-height: 1.45; }
    header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #087fb8; padding-bottom: 12px; margin-bottom: 16px; }
    h1 { font-size: 20px; margin: 4px 0; color: #173b57; }
    h2 { font-size: 13px; margin: 18px 0 8px; padding-left: 8px; border-left: 3px solid #087fb8; color: #173b57; }
    .muted { color: #5b7182; margin: 0; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 14px; }
    .kpi { border: 1px solid #d6e4ec; background: #f6fbfe; padding: 10px; border-radius: 6px; }
    .kpi span { display: block; font-size: 10px; text-transform: uppercase; color: #5b7182; }
    .kpi strong { display: block; font-size: 15px; margin-top: 4px; color: #173b57; }
    .kpi small { display: block; font-size: 10px; color: #5b7182; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; page-break-inside: auto; }
    tr { page-break-inside: avoid; }
    th, td { border: 1px solid #d6e4ec; padding: 6px 8px; text-align: left; }
    th { background: #e7f6fd; color: #075d8a; font-size: 10px; text-transform: uppercase; }
    .num { text-align: right; white-space: nowrap; }
    .empty { color: #5b7182; font-style: italic; padding: 8px 0; }
  </style>
</head>
<body>
  <header>
    <div>
      <p class="muted">HỆ THỐNG BỆNH VIỆN AN TÂM · QUẢN TRỊ HỆ THỐNG</p>
      <h1>BÁO CÁO TỔNG HỢP TOÀN HỆ THỐNG</h1>
      <p class="muted">Kỳ báo cáo: <strong>${escapeHtml(report.filters.from)}</strong> đến <strong>${escapeHtml(report.filters.to)}</strong></p>
    </div>
    <div style="text-align:right">
      <p class="muted">Thời điểm xuất báo cáo</p>
      <strong>${escapeHtml(generatedAt)}</strong>
    </div>
  </header>

  <section class="kpi-grid">
    <div class="kpi"><span>Tổng doanh thu</span><strong>${escapeHtml(currencyFmt.format(summary.totalRevenue))}</strong><small>Khám: ${escapeHtml(currencyFmt.format(summary.appointmentRevenue))} · Thuốc: ${escapeHtml(currencyFmt.format(summary.prescriptionRevenue))}</small></div>
    <div class="kpi"><span>Bệnh nhân</span><strong>${numberFmt.format(summary.totalPatients)}</strong><small>Mới trong kỳ: ${numberFmt.format(summary.newPatientsInPeriod)} · Đến khám: ${numberFmt.format(summary.activePatientsInPeriod)}</small></div>
    <div class="kpi"><span>Lịch khám</span><strong>${numberFmt.format(summary.totalAppointments)}</strong><small>Hoàn thành: ${numberFmt.format(summary.doneAppointments)} (${summary.completionRate}%) · Hủy: ${numberFmt.format(summary.cancelledAppointments)}</small></div>
    <div class="kpi"><span>Kho thuốc toàn hệ thống</span><strong>${escapeHtml(currencyFmt.format(summary.totalInventoryValue))}</strong><small>${numberFmt.format(summary.totalInventoryItems)} đầu mục · Cảnh báo: ${numberFmt.format(summary.lowStockCount + summary.outOfStockCount)}</small></div>
  </section>

  <h2>1. Báo cáo theo từng chi nhánh</h2>
  ${branchRowsHtml ? `<table><thead><tr><th>#</th><th>Chi nhánh</th><th class="num">Lịch khám</th><th class="num">Hoàn thành</th><th class="num">Bệnh nhân</th><th class="num">Tổng doanh thu</th><th class="num">Giá trị kho</th><th class="num">Nhân sự</th></tr></thead><tbody>${branchRowsHtml}</tbody></table>` : `<p class="empty">Không có dữ liệu chi nhánh phù hợp bộ lọc.</p>`}

  <h2>2. Báo cáo theo dịch vụ y tế</h2>
  ${serviceRowsHtml ? `<table><thead><tr><th>#</th><th>Dịch vụ</th><th class="num">Đơn giá</th><th class="num">Lượt chỉ định</th><th class="num">Hoàn thành</th><th class="num">Doanh thu</th></tr></thead><tbody>${serviceRowsHtml}</tbody></table>` : `<p class="empty">Không có dữ liệu dịch vụ phù hợp bộ lọc.</p>`}

  <h2>3. Người dùng, vai trò và phân quyền</h2>
  <p class="muted" style="margin-bottom:6px">Tổng tài khoản: <strong>${numberFmt.format(usersAndRoles.totalAccounts)}</strong> (Hoạt động: ${numberFmt.format(usersAndRoles.activeAccounts)} · Bệnh nhân: ${numberFmt.format(usersAndRoles.patientAccounts)} · Nội bộ: ${numberFmt.format(usersAndRoles.internalAccounts)}) · Vai trò: <strong>${numberFmt.format(usersAndRoles.totalRoles)}</strong> · Quyền hạn: <strong>${numberFmt.format(usersAndRoles.totalPermissions)}</strong></p>
  ${roleRowsHtml ? `<table><thead><tr><th>Vai trò</th><th>Phạm vi</th><th class="num">Tài khoản</th><th class="num">Số chức năng</th><th>Nhóm quyền</th></tr></thead><tbody>${roleRowsHtml}</tbody></table>` : `<p class="empty">Chưa có dữ liệu vai trò.</p>`}

  <h2>4. Audit Log &amp; Báo cáo lỗi (Audit: ${auditAndErrors.totalAuditLogs} · API: ${auditAndErrors.apiErrorsCount} · Thanh toán: ${auditAndErrors.paymentErrorsCount} · Đồng bộ: ${auditAndErrors.syncErrorsCount})</h2>
  ${auditRowsHtml ? `<table><thead><tr><th>Thời gian</th><th>Loại</th><th>API / Nguồn</th><th class="num">Mã</th><th>Chi tiết</th></tr></thead><tbody>${auditRowsHtml}</tbody></table>` : `<p class="empty">Không ghi nhận lỗi hoặc audit log trong kỳ báo cáo.</p>`}

  <script>window.addEventListener("load", () => { window.print(); });</script>
</body>
</html>`);
  printWindow.document.close();
  return true;
}

