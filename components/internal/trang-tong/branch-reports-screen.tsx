"use client";

import { isAxiosError } from "axios";
import { Download, Printer, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { MetricCard, MetricGrid, PortalPageHeader, PortalSection, PortalTable } from "@/components/internal/portal-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { branchOperationsService, type BranchReport } from "@/lib/services/branch/BranchOperationsService";

const number = new Intl.NumberFormat("vi-VN");
const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });

function currentPeriod() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const month = local.slice(0, 7);
  return { from: `${month}-01`, to: local };
}

export function BranchReportsScreen() {
  const initial = currentPeriod();
  const [draft, setDraft] = useState(initial);
  const [period, setPeriod] = useState(initial);
  const [report, setReport] = useState<BranchReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [request, setRequest] = useState(0);
  const printArea = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    branchOperationsService.getReport(period.from, period.to, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setReport(data); setError(""); })
      .catch((caught) => {
        if (controller.signal.aborted) return;
        setError(isAxiosError(caught) && caught.response?.status === 403
          ? "Tài khoản không có quyền xem báo cáo chi nhánh."
          : "Không thể tải báo cáo chi nhánh.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [period, request]);

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    if (!draft.from || !draft.to || draft.from > draft.to) {
      setError("Chọn ngày bắt đầu trước hoặc bằng ngày kết thúc.");
      return;
    }
    setError("");
    setPeriod({ ...draft });
  }

  function exportExcel() {
    if (!printArea.current) return;
    const blob = new Blob([`<html><meta charset="utf-8"><body>${printArea.current.innerHTML}</body></html>`], {
      type: "application/vnd.ms-excel",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `bao-cao-chi-nhanh-${period.from}-${period.to}.xls`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  function printReport() {
    if (!printArea.current) return;
    const printWindow = window.open("", "_blank", "width=1100,height=760");
    if (!printWindow) {
      setError("Trình duyệt đã chặn cửa sổ in.");
      return;
    }
    printWindow.opener = null;
    const document = printWindow.document;
    document.title = "Báo cáo vận hành chi nhánh";
    document.documentElement.lang = "vi";
    const style = document.createElement("style");
    style.textContent = "@page{size:A4 landscape;margin:12mm}body{font:11px Arial;color:#173b57}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bacbd8;padding:6px;text-align:left}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.border{border:1px solid #dbe4ea;padding:12px}";
    document.head.append(style);
    document.body.append(document.importNode(printArea.current, true));
    printWindow.focus();
    printWindow.print();
  }

  return (
    <div className="space-y-6">
      <PortalPageHeader eyebrow="Vận hành chi nhánh" title="Báo cáo chi nhánh"
        description="Thống kê theo phạm vi chi nhánh, có thể lọc theo khoảng ngày."
        actions={
          <>
            <Button variant="outline" onClick={exportExcel} disabled={!report}><Download className="size-4" />Xuất Excel</Button>
            <Button variant="outline" onClick={printReport} disabled={!report}><Printer className="size-4" />In / PDF</Button>
            <Button variant="outline" onClick={() => setRequest((value) => value + 1)} disabled={loading}><RefreshCw className="size-4" />Làm mới</Button>
          </>
        } />

      <form onSubmit={applyFilters} className="flex flex-wrap items-end gap-3 border bg-white p-4">
        <label className="text-sm font-medium">Từ ngày
          <Input type="date" value={draft.from} onChange={(event) => setDraft((value) => ({ ...value, from: event.target.value }))} className="mt-1" />
        </label>
        <label className="text-sm font-medium">Đến ngày
          <Input type="date" value={draft.to} onChange={(event) => setDraft((value) => ({ ...value, to: event.target.value }))} className="mt-1" />
        </label>
        <Button type="submit" disabled={loading}>Áp dụng</Button>
      </form>
      {loading && <p role="status" className="border bg-white p-6 text-sm text-muted-foreground">Đang tạo báo cáo…</p>}
      {error && <p role="alert" className="border border-red-200 bg-red-50 p-6 text-sm text-red-700">{error}</p>}

      {report && (
        <div ref={printArea} className="space-y-6">
          <MetricGrid>
            <MetricCard label="Doanh thu tổng" value={money.format(report.totalRevenue)} detail="Lịch hẹn + đơn thuốc đã thu" icon={<Download className="size-5" />} tone="green" />
            <MetricCard label="Doanh thu lịch hẹn" value={money.format(report.appointmentRevenue)} detail="Theo lịch khám trong kỳ" icon={<Download className="size-5" />} />
            <MetricCard label="Doanh thu đơn thuốc" value={money.format(report.prescriptionRevenue)} detail="Đơn đã thanh toán" icon={<Download className="size-5" />} tone="cyan" />
            <MetricCard label="Lượt khám" value={number.format(report.patients.visitCount)} detail={`${number.format(report.patients.uniquePatients)} bệnh nhân duy nhất`} icon={<Download className="size-5" />} />
          </MetricGrid>

          <PortalSection title="Doanh thu theo ngày" description={`Từ ${report.from} đến ${report.to}`}>
            <PortalTable caption="Doanh thu theo ngày" columns={["Ngày", "Lịch hẹn", "Đơn thuốc", "Tổng"]}
              rows={report.dailyRevenue.map((item) => [item.period, money.format(item.appointmentRevenue), money.format(item.prescriptionRevenue), money.format(item.totalRevenue)])} />
          </PortalSection>

          <PortalSection title="Doanh thu theo tháng">
            <PortalTable caption="Doanh thu theo tháng" columns={["Tháng", "Lịch hẹn", "Đơn thuốc", "Tổng"]}
              rows={report.monthlyRevenue.map((item) => [item.period, money.format(item.appointmentRevenue), money.format(item.prescriptionRevenue), money.format(item.totalRevenue)])} />
          </PortalSection>

          <div className="grid gap-6 xl:grid-cols-2">
            <PortalSection title="Doanh thu theo dịch vụ">
              <PortalTable caption="Doanh thu theo dịch vụ" columns={["Dịch vụ", "Lượt", "Doanh thu"]}
                rows={report.serviceRevenue.map((item) => [item.name, number.format(item.usageCount), money.format(item.revenue)])} />
            </PortalSection>
            <PortalSection title="Doanh thu theo bác sĩ">
              <PortalTable caption="Doanh thu theo bác sĩ" columns={["Bác sĩ", "Lịch", "Hoàn thành", "Doanh thu", "Tỷ lệ"]}
                rows={report.doctorPerformance.map((item) => [item.name, number.format(item.totalAppointments), number.format(item.completedAppointments), money.format(item.revenue), `${item.completionRate.toFixed(1)}%`])} />
            </PortalSection>
            <PortalSection title="Theo nguồn thu">
              <PortalTable caption="Doanh thu theo nguồn thu" columns={["Nguồn ghi nhận", "Giao dịch", "Doanh thu"]}
                rows={report.paymentSources.map((item) => [item.source, number.format(item.count), money.format(item.revenue)])} />
            </PortalSection>
            <PortalSection title="Trạng thái lịch khám">
              <PortalTable caption="Lịch khám theo trạng thái" columns={["Trạng thái", "Số lượng"]}
                rows={report.appointmentStatuses.map((item) => [item.status, number.format(item.count)])} />
            </PortalSection>
          </div>

          <PortalSection title="Bệnh nhân và hiệu suất vận hành">
            <PortalTable caption="Bệnh nhân và nhân sự" columns={["Chỉ tiêu", "Giá trị"]}
              rows={[
                ["Bệnh nhân mới", number.format(report.patients.newPatients)],
                ["Bệnh nhân tái khám", number.format(report.patients.returningPatients)],
                ["Số lượt khám", number.format(report.patients.visitCount)],
                ["Bệnh nhân duy nhất", number.format(report.patients.uniquePatients)],
                ["Nhân sự hoạt động", number.format(report.staff.activeStaffCount)],
                ["Bác sĩ", number.format(report.staff.doctorCount)],
              ]} />
          </PortalSection>

          <PortalSection title="Nhân sự, phòng khám và kho thuốc">
            <PortalTable caption="Nguồn lực chi nhánh" columns={["Nguồn lực", "Chi tiết"]}
              rows={[
                ["Phòng khám", `${number.format(report.rooms.available)} sẵn sàng · ${number.format(report.rooms.occupied)} đang sử dụng · ${number.format(report.rooms.maintenance)} bảo trì · ${number.format(report.rooms.disabled)} ngừng hoạt động`],
                ["Kho thuốc", `${number.format(report.inventory.medicineCount)} loại · ${number.format(report.inventory.lowStockCount)} sắp hết · ${number.format(report.inventory.outOfStockCount)} hết hàng · Giá trị ${money.format(report.inventory.inventoryValue)}`],
              ]} />
          </PortalSection>
        </div>
      )}
    </div>
  );
}
