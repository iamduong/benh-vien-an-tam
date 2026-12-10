"use client";

import {
  Activity,
  AlertOctagon,
  Archive,
  BarChart3,
  Building2,
  CalendarDays,
  CircleDollarSign,
  Download,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  WalletCards,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import {
  INTERNAL_PAGE_SIZE,
  MetricCard,
  MetricGrid,
  PortalPageHeader,
  PortalPagination,
  PortalSection,
  PortalTable,
  ProgressList,
  StatusPill,
} from "@/components/internal/portal-ui";
import { useToast } from "@/components/toast/toast-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getVietnamToday } from "@/lib/booking/working-hours";
import {
  exportSystemReportToExcel,
  printSystemReportAsPdf,
} from "@/lib/export/system-report-print";
import { systemReportService } from "@/lib/services/report/SystemReportService";
import { cn } from "@/lib/utils";
import type {
  SystemAuditErrorItem,
  SystemReportData,
  SystemReportQuery,
} from "@/types/system-report";

type ReportTab = "overview" | "branches" | "users" | "audit";
type AuditCategoryFilter = "all" | "Audit" | "ApiError" | "PaymentError" | "SyncError";

const moneyFmt = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
});
const numberFmt = new Intl.NumberFormat("vi-VN");
const dateTimeFmt = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
});

function shiftDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function compactMoney(value: number): string {
  if (value >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} tỷ ₫`;
  }
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} triệu ₫`;
  }
  return moneyFmt.format(value);
}

function auditCategoryMeta(category: SystemAuditErrorItem["category"]): {
  label: string;
  tone: "blue" | "red" | "amber" | "purple";
} {
  switch (category) {
    case "Audit":
      return { label: "Audit Log", tone: "blue" };
    case "ApiError":
      return { label: "Lỗi API", tone: "red" };
    case "PaymentError":
      return { label: "Lỗi thanh toán", tone: "amber" };
    case "SyncError":
      return { label: "Lỗi đồng bộ", tone: "purple" };
  }
}

export function SystemReportsScreen() {
  const { success, error: showError } = useToast();
  const today = getVietnamToday();
  const defaultFrom = shiftDate(today, -29);

  const [filters, setFilters] = useState<SystemReportQuery>({
    from: defaultFrom,
    to: today,
    hospitalUuid: "",
    medicalServiceUuid: "",
    appointmentStatus: "",
    prescriptionStatus: "",
    groupBy: "day",
    q: "",
  });
  const [appliedFilters, setAppliedFilters] = useState<SystemReportQuery>({
    from: defaultFrom,
    to: today,
    hospitalUuid: "",
    medicalServiceUuid: "",
    appointmentStatus: "",
    prescriptionStatus: "",
    groupBy: "day",
    q: "",
  });

  const [report, setReport] = useState<SystemReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ReportTab>("overview");

  // Pagination & sub-filters per section
  const [timePage, setTimePage] = useState(1);
  const [branchPage, setBranchPage] = useState(1);
  const [servicePage, setServicePage] = useState(1);
  const [rolePage, setRolePage] = useState(1);
  const [activityCategory, setActivityCategory] = useState("");
  const [activityPage, setActivityPage] = useState(1);
  const [auditCategory, setAuditCategory] = useState<AuditCategoryFilter>("all");
  const [auditPage, setAuditPage] = useState(1);

  const loadReport = useCallback(
    async (query: SystemReportQuery, signal?: AbortSignal) => {
      setLoading(true);
      try {
        const result = await systemReportService.getReport(query, signal);
        if (!signal?.aborted) {
          setReport(result);
        }
      } catch (err) {
        if (!signal?.aborted) {
          showError(
            "Không thể tải báo cáo hệ thống",
            err instanceof Error ? err.message : "Vui lòng thử lại sau.",
          );
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [showError],
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadReport(appliedFilters, controller.signal));
    return () => controller.abort();
  }, [appliedFilters, loadReport]);

  function resetPages() {
    setTimePage(1);
    setBranchPage(1);
    setServicePage(1);
    setRolePage(1);
    setActivityPage(1);
    setAuditPage(1);
  }

  function applyPreset(preset: "7d" | "30d" | "month" | "year") {
    const currentToday = getVietnamToday();
    const nextRange: Partial<SystemReportQuery> =
      preset === "7d"
        ? { from: shiftDate(currentToday, -6), to: currentToday, groupBy: "day" }
        : preset === "30d"
          ? { from: shiftDate(currentToday, -29), to: currentToday, groupBy: "day" }
          : preset === "month"
            ? { from: `${currentToday.slice(0, 7)}-01`, to: currentToday, groupBy: "day" }
            : { from: `${currentToday.slice(0, 4)}-01-01`, to: currentToday, groupBy: "month" };

    const next = { ...filters, ...nextRange };
    setFilters(next);
    setAppliedFilters(next);
    resetPages();
  }

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (filters.from && filters.to && filters.from > filters.to) {
      showError("Khoảng thời gian không hợp lệ", "Ngày bắt đầu không được sau ngày kết thúc.");
      return;
    }
    resetPages();
    setAppliedFilters({ ...filters, q: filters.q?.trim() || "" });
  }

  function handleResetFilters() {
    const currentToday = getVietnamToday();
    const reset: SystemReportQuery = {
      from: shiftDate(currentToday, -29),
      to: currentToday,
      hospitalUuid: "",
      medicalServiceUuid: "",
      appointmentStatus: "",
      prescriptionStatus: "",
      groupBy: "day",
      q: "",
    };
    setFilters(reset);
    setAppliedFilters(reset);
    setActivityCategory("");
    setAuditCategory("all");
    resetPages();
  }

  function handleExportExcel() {
    if (!report) return;
    try {
      exportSystemReportToExcel(report);
      success("Xuất Excel thành công", "Đã tải file báo cáo hệ thống (.xlsx).");
    } catch {
      showError("Xuất Excel thất bại", "Không thể tạo tệp Excel lúc này.");
    }
  }

  function handlePrintPdf() {
    if (!report) return;
    const opened = printSystemReportAsPdf(report);
    if (opened) {
      success("Đã mở bản in báo cáo", "Chọn lưu PDF hoặc máy in trong cửa sổ vừa mở.");
    } else {
      showError(
        "Trình duyệt chặn cửa sổ in",
        "Vui lòng cho phép mở cửa sổ bật lên (pop-up) để in hoặc lưu PDF.",
      );
    }
  }

  const filteredActivities = useMemo(() => {
    const items = report?.usersAndRoles.recentActivities ?? [];
    if (!activityCategory) return items;
    return items.filter((item) => item.category === activityCategory);
  }, [activityCategory, report?.usersAndRoles.recentActivities]);

  const filteredAuditLogs = useMemo(() => {
    const items = report?.auditAndErrors.logs ?? [];
    if (auditCategory === "all") return items;
    return items.filter((item) => item.category === auditCategory);
  }, [auditCategory, report?.auditAndErrors.logs]);

  const timeSeriesDesc = useMemo(
    () => [...(report?.byTime ?? [])].reverse(),
    [report?.byTime],
  );

  const summary = report?.summary;
  const maxTimeRevenue = Math.max(
    ...(report?.byTime ?? []).map((row) => row.totalRevenue),
    1,
  );

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Quản trị hệ thống"
        title="Báo cáo hệ thống"
        description="Báo cáo tổng hợp doanh thu, bệnh nhân, lịch khám, kho thuốc, người dùng/phân quyền, lịch sử hoạt động và giám sát audit log, lỗi API, thanh toán, đồng bộ."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => void loadReport(appliedFilters)}
            >
              <RefreshCw className={cn("size-4", loading && "animate-spin")} />
              Làm mới
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!report || loading}
              onClick={handleExportExcel}
            >
              <FileSpreadsheet className="size-4" />
              Xuất Excel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!report || loading}
              onClick={handlePrintPdf}
            >
              <Printer className="size-4" />
              In / Xuất PDF
            </Button>
          </>
        }
      />

      {/* Bộ lọc đa chiều */}
      <form
        onSubmit={handleFilterSubmit}
        className="space-y-4 rounded-lg border bg-card p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Kỳ nhanh:
            </span>
            <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("7d")}>
              7 ngày
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("30d")}>
              30 ngày
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("month")}>
              Tháng này
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("year")}>
              Năm nay
            </Button>
          </div>
          {report ? (
            <p className="text-xs text-muted-foreground">
              Cập nhật lúc <strong>{dateTimeFmt.format(new Date(report.generatedAt))}</strong>
            </p>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label htmlFor="sys-report-from" className="text-xs font-medium text-muted-foreground">
              Từ ngày
            </label>
            <Input
              id="sys-report-from"
              type="date"
              value={filters.from || ""}
              onChange={(e) => setFilters((prev) => ({ ...prev, from: e.target.value }))}
              className="h-9"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="sys-report-to" className="text-xs font-medium text-muted-foreground">
              Đến ngày
            </label>
            <Input
              id="sys-report-to"
              type="date"
              value={filters.to || ""}
              onChange={(e) => setFilters((prev) => ({ ...prev, to: e.target.value }))}
              className="h-9"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="sys-report-hospital" className="text-xs font-medium text-muted-foreground">
              Chi nhánh
            </label>
            <select
              id="sys-report-hospital"
              value={filters.hospitalUuid || ""}
              onChange={(e) => setFilters((prev) => ({ ...prev, hospitalUuid: e.target.value }))}
              className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            >
              <option value="">Tất cả chi nhánh</option>
              {(report?.filterOptions.hospitals ?? []).map((h) => (
                <option key={h.uuid} value={h.uuid}>
                  {h.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="sys-report-service" className="text-xs font-medium text-muted-foreground">
              Dịch vụ y tế
            </label>
            <select
              id="sys-report-service"
              value={filters.medicalServiceUuid || ""}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, medicalServiceUuid: e.target.value }))
              }
              className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            >
              <option value="">Tất cả dịch vụ</option>
              {(report?.filterOptions.medicalServices ?? []).map((s) => (
                <option key={s.uuid} value={s.uuid}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="sys-report-appt-status" className="text-xs font-medium text-muted-foreground">
              Trạng thái lịch khám
            </label>
            <select
              id="sys-report-appt-status"
              value={filters.appointmentStatus || ""}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, appointmentStatus: e.target.value }))
              }
              className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="Pending">Chờ duyệt</option>
              <option value="Approved">Đã xác nhận</option>
              <option value="CheckedIn">Đã check-in</option>
              <option value="InProgress">Đang khám</option>
              <option value="Done">Hoàn thành</option>
              <option value="Cancelled">Đã hủy</option>
              <option value="Unconfirmed">Không xác nhận</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="sys-report-rx-status" className="text-xs font-medium text-muted-foreground">
              Trạng thái đơn thuốc
            </label>
            <select
              id="sys-report-rx-status"
              value={filters.prescriptionStatus || ""}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, prescriptionStatus: e.target.value }))
              }
              className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="Unpaid">Chưa thanh toán</option>
              <option value="Paid">Đã thanh toán</option>
              <option value="Cancelled">Đã hủy</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="sys-report-groupby" className="text-xs font-medium text-muted-foreground">
              Nhóm theo thời gian
            </label>
            <select
              id="sys-report-groupby"
              value={filters.groupBy || "day"}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  groupBy: e.target.value === "month" ? "month" : "day",
                }))
              }
              className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            >
              <option value="day">Theo ngày</option>
              <option value="month">Theo tháng</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="sys-report-search" className="text-xs font-medium text-muted-foreground">
              Từ khóa tìm kiếm
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="sys-report-search"
                value={filters.q || ""}
                onChange={(e) => setFilters((prev) => ({ ...prev, q: e.target.value }))}
                placeholder="Chi nhánh, dịch vụ, vai trò, log..."
                className="h-9 pl-9"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
          <Button type="button" size="sm" variant="ghost" onClick={handleResetFilters}>
            Đặt lại bộ lọc
          </Button>
          <Button type="submit" size="sm" disabled={loading}>
            Áp dụng bộ lọc
          </Button>
        </div>
      </form>

      {/* Tabs chuyển chuyên mục báo cáo */}
      <div className="flex flex-wrap gap-2 border-b pb-3" role="tablist" aria-label="Chuyên mục báo cáo hệ thống">
        {(
          [
            { id: "overview", label: "Tổng hợp, Thời gian & Trạng thái", icon: BarChart3 },
            { id: "branches", label: "Chi nhánh & Dịch vụ", icon: Building2 },
            { id: "users", label: "Người dùng, Phân quyền & Hoạt động", icon: Users },
            { id: "audit", label: "Audit Log & Báo cáo lỗi", icon: ShieldAlert },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <Button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              size="sm"
              variant={activeTab === tab.id ? "default" : "outline"}
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon className="size-4" />
              {tab.label}
            </Button>
          );
        })}
      </div>

      {loading && !report ? (
        <div className="border bg-card p-10 text-center text-sm text-muted-foreground">
          Đang tổng hợp báo cáo toàn hệ thống...
        </div>
      ) : null}

      {report && summary ? (
        <>
          {/* TAB 1: TỔNG HỢP, THỜI GIAN & TRẠNG THÁI */}
          {activeTab === "overview" ? (
            <div className="space-y-6">
              <MetricGrid>
                <MetricCard
                  label="Tổng doanh thu đã thu"
                  value={compactMoney(summary.totalRevenue)}
                  detail={`Khám: ${compactMoney(summary.appointmentRevenue)} · Thuốc: ${compactMoney(summary.prescriptionRevenue)} · Chưa thu: ${compactMoney(summary.unpaidAmount)}`}
                  trend={summary.totalRevenue > 0 ? "up" : undefined}
                  icon={<CircleDollarSign className="size-5" />}
                  tone="green"
                />
                <MetricCard
                  label="Bệnh nhân toàn hệ thống"
                  value={numberFmt.format(summary.totalPatients)}
                  detail={`Đăng ký mới: ${numberFmt.format(summary.newPatientsInPeriod)} · Đến khám trong kỳ: ${numberFmt.format(summary.activePatientsInPeriod)}`}
                  icon={<Users className="size-5" />}
                  tone="blue"
                />
                <MetricCard
                  label="Lịch khám trong kỳ"
                  value={numberFmt.format(summary.totalAppointments)}
                  detail={`Hoàn thành: ${summary.doneAppointments} (${summary.completionRate}%) · Hủy: ${summary.cancelledAppointments} (${summary.cancellationRate}%)`}
                  icon={<CalendarDays className="size-5" />}
                  tone="cyan"
                />
                <MetricCard
                  label="Giá trị tồn kho toàn hệ thống"
                  value={compactMoney(summary.totalInventoryValue)}
                  detail={`${numberFmt.format(summary.totalInventoryItems)} đầu mục · ${summary.lowStockCount} sắp hết · ${summary.outOfStockCount} hết hàng`}
                  icon={<Archive className="size-5" />}
                  tone={summary.outOfStockCount > 0 ? "red" : "amber"}
                />
              </MetricGrid>

              {/* Biểu đồ thanh doanh thu theo thời gian */}
              <PortalSection
                title="Xu hướng doanh thu theo thời gian"
                description={`Nhóm theo ${report.filters.groupBy === "month" ? "tháng" : "ngày"} từ ${report.filters.from} đến ${report.filters.to}`}
              >
                {report.byTime.length ? (
                  <div className="space-y-3 p-5">
                    <div className="flex h-44 items-end gap-1.5 overflow-x-auto pb-2">
                      {report.byTime.map((row) => {
                        const heightPct = Math.max(
                          Math.round((row.totalRevenue / maxTimeRevenue) * 100),
                          row.totalRevenue > 0 ? 6 : 2,
                        );
                        return (
                          <div
                            key={row.periodKey}
                            className="flex min-w-10 flex-1 flex-col items-center gap-1.5"
                            title={`${row.periodLabel}: ${moneyFmt.format(row.totalRevenue)} (${row.appointmentCount} lịch khám)`}
                          >
                            <div className="flex h-36 w-full items-end justify-center">
                              <div
                                className={cn(
                                  "w-full max-w-8 rounded-t transition-all",
                                  row.totalRevenue > 0 ? "bg-primary" : "bg-muted",
                                )}
                                style={{ height: `${heightPct}%` }}
                              />
                            </div>
                            <span className="truncate text-[10px] text-muted-foreground">
                              {report.filters.groupBy === "month"
                                ? row.periodLabel
                                : row.periodLabel.slice(0, 5)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="p-8 text-center text-sm text-muted-foreground">
                    Không có dữ liệu thời gian trong kỳ đã chọn.
                  </div>
                )}
              </PortalSection>

              {/* Bảng chi tiết theo thời gian */}
              <PortalSection
                title="Chi tiết theo thời gian"
                description={`Nhập kho đã duyệt: ${moneyFmt.format(summary.confirmedImportValue)} · Xuất kho đã duyệt: ${moneyFmt.format(summary.confirmedExportValue)}`}
              >
                <PortalTable
                  caption="Báo cáo chi tiết theo thời gian"
                  columns={[
                    "Kỳ thời gian",
                    "Lịch khám",
                    "Hoàn thành / Hủy",
                    "BN mới",
                    "DT khám",
                    "DT thuốc",
                    "Tổng doanh thu",
                    "Nhập / Xuất kho",
                  ]}
                  rows={timeSeriesDesc
                    .slice((timePage - 1) * INTERNAL_PAGE_SIZE, timePage * INTERNAL_PAGE_SIZE)
                    .map((row) => [
                      row.periodLabel,
                      numberFmt.format(row.appointmentCount),
                      `${row.doneCount} / ${row.cancelledCount}`,
                      numberFmt.format(row.newPatientsCount),
                      moneyFmt.format(row.appointmentRevenue),
                      moneyFmt.format(row.prescriptionRevenue),
                      <strong key={`rev-${row.periodKey}`} className="text-foreground">
                        {moneyFmt.format(row.totalRevenue)}
                      </strong>,
                      `${compactMoney(row.importValue)} / ${compactMoney(row.exportValue)}`,
                    ])}
                />
                <PortalPagination
                  page={timePage}
                  pageSize={INTERNAL_PAGE_SIZE}
                  totalItems={timeSeriesDesc.length}
                  onPageChange={setTimePage}
                />
              </PortalSection>

              {/* Phân bổ theo trạng thái */}
              <div className="grid gap-6 lg:grid-cols-2">
                <PortalSection
                  title="Phân bổ trạng thái lịch khám"
                  description={`Tổng ${numberFmt.format(summary.totalAppointments)} lịch khám`}
                >
                  <ProgressList
                    items={report.byStatus.appointments.map((s) => ({
                      label: s.label,
                      value: s.percentage,
                      display: `${numberFmt.format(s.count)} (${s.percentage}%)`,
                      color:
                        s.status === "Done"
                          ? "bg-emerald-500"
                          : s.status === "Cancelled" || s.status === "Unconfirmed"
                            ? "bg-red-500"
                            : s.status === "Pending"
                              ? "bg-amber-500"
                              : "bg-primary",
                    }))}
                  />
                </PortalSection>

                <PortalSection
                  title="Phân bổ trạng thái đơn thuốc & phiếu kho"
                  description={`Phiếu kho chờ duyệt: ${numberFmt.format(summary.pendingTicketsCount)} · Nhà cung cấp hoạt động: ${numberFmt.format(summary.activeProvidersCount)}`}
                >
                  <div className="divide-y">
                    <div className="p-5">
                      <p className="mb-3 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                        Đơn thuốc
                      </p>
                      <div className="space-y-2.5">
                        {report.byStatus.prescriptions.map((s) => (
                          <div key={`rx-${s.status}`} className="flex items-center justify-between text-sm">
                            <span>{s.label}</span>
                            <span className="font-semibold">
                              {numberFmt.format(s.count)} đơn · {moneyFmt.format(s.amount)} ({s.percentage}%)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="grid gap-4 p-5 sm:grid-cols-2">
                      <div>
                        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                          Phiếu nhập kho ({summary.importTicketsCount})
                        </p>
                        <div className="space-y-1.5 text-sm">
                          {report.byStatus.importTickets.map((s) => (
                            <div key={`imp-${s.status}`} className="flex justify-between gap-2">
                              <span className="text-muted-foreground">{s.label}</span>
                              <span className="font-medium">{s.count} ({compactMoney(s.amount)})</span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                          Phiếu xuất kho ({summary.exportTicketsCount})
                        </p>
                        <div className="space-y-1.5 text-sm">
                          {report.byStatus.exportTickets.map((s) => (
                            <div key={`exp-${s.status}`} className="flex justify-between gap-2">
                              <span className="text-muted-foreground">{s.label}</span>
                              <span className="font-medium">{s.count} ({compactMoney(s.amount)})</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </PortalSection>
              </div>
            </div>
          ) : null}

          {/* TAB 2: CHI NHÁNH & DỊCH VỤ */}
          {activeTab === "branches" ? (
            <div className="space-y-6">
              <PortalSection
                title="Báo cáo theo từng chi nhánh"
                description={`Tổng hợp ${numberFmt.format(report.byBranch.length)} cơ sở y tế khớp bộ lọc`}
              >
                {report.byBranch.length ? (
                  <>
                    <PortalTable
                      caption="Báo cáo tổng hợp theo từng chi nhánh"
                      columns={[
                        "Chi nhánh",
                        "Trạng thái",
                        "Lịch khám (HT/Hủy)",
                        "Bệnh nhân",
                        "DT khám",
                        "DT thuốc",
                        "Tổng doanh thu",
                        "Kho (Cảnh báo)",
                        "Nhân sự",
                      ]}
                      rows={report.byBranch
                        .slice(
                          (branchPage - 1) * INTERNAL_PAGE_SIZE,
                          branchPage * INTERNAL_PAGE_SIZE,
                        )
                        .map((b) => [
                          b.hospitalName,
                          <StatusPill key={`bst-${b.hospitalUuid}`} tone={b.status === "Active" ? "green" : "neutral"}>
                            {b.status === "Active" ? "Hoạt động" : "Tạm ngưng"}
                          </StatusPill>,
                          `${b.appointmentCount} (${b.doneCount}/${b.cancelledCount})`,
                          numberFmt.format(b.patientCount),
                          moneyFmt.format(b.appointmentRevenue),
                          moneyFmt.format(b.prescriptionRevenue),
                          <strong key={`brev-${b.hospitalUuid}`} className="text-foreground">
                            {moneyFmt.format(b.totalRevenue)}
                          </strong>,
                          `${compactMoney(b.inventoryValue)} (${b.lowOrOutStockCount} CB)`,
                          numberFmt.format(b.staffCount),
                        ])}
                    />
                    <PortalPagination
                      page={branchPage}
                      pageSize={INTERNAL_PAGE_SIZE}
                      totalItems={report.byBranch.length}
                      onPageChange={setBranchPage}
                    />
                  </>
                ) : (
                  <div className="p-8 text-center text-sm text-muted-foreground">
                    Không có chi nhánh nào khớp với bộ lọc hiện tại.
                  </div>
                )}
              </PortalSection>

              <PortalSection
                title="Báo cáo theo dịch vụ y tế"
                description={`Thống kê ${numberFmt.format(report.byService.length)} dịch vụ y tế theo lượt chỉ định và doanh thu`}
              >
                {report.byService.length ? (
                  <>
                    <PortalTable
                      caption="Báo cáo theo dịch vụ y tế"
                      columns={[
                        "Dịch vụ y tế",
                        "Đơn giá niêm yết",
                        "Lượt chỉ định",
                        "Hoàn thành / Đang làm",
                        "Doanh thu dịch vụ",
                        "Chi nhánh cung cấp",
                        "Trạng thái",
                      ]}
                      rows={report.byService
                        .slice(
                          (servicePage - 1) * INTERNAL_PAGE_SIZE,
                          servicePage * INTERNAL_PAGE_SIZE,
                        )
                        .map((s) => [
                          s.serviceName,
                          moneyFmt.format(s.unitPrice),
                          numberFmt.format(s.usageCount),
                          `${s.completedCount} / ${s.inProgressCount}`,
                          <strong key={`srev-${s.medicalServiceUuid}`} className="text-foreground">
                            {moneyFmt.format(s.totalRevenue)}
                          </strong>,
                          `${s.hospitalCount} chi nhánh`,
                          <StatusPill key={`sst-${s.medicalServiceUuid}`} tone={s.status === "Active" ? "green" : "neutral"}>
                            {s.status === "Active" ? "Hoạt động" : "Ngừng"}
                          </StatusPill>,
                        ])}
                    />
                    <PortalPagination
                      page={servicePage}
                      pageSize={INTERNAL_PAGE_SIZE}
                      totalItems={report.byService.length}
                      onPageChange={setServicePage}
                    />
                  </>
                ) : (
                  <div className="p-8 text-center text-sm text-muted-foreground">
                    Không có dịch vụ y tế nào khớp với bộ lọc hiện tại.
                  </div>
                )}
              </PortalSection>
            </div>
          ) : null}

          {/* TAB 3: NGƯỜI DÙNG, VAI TRÒ, PHÂN QUYỀN & LỊCH SỬ HOẠT ĐỘNG */}
          {activeTab === "users" ? (
            <div className="space-y-6">
              <MetricGrid>
                <MetricCard
                  label="Tổng tài khoản"
                  value={numberFmt.format(report.usersAndRoles.totalAccounts)}
                  detail={`${report.usersAndRoles.activeAccounts} hoạt động · ${report.usersAndRoles.inactiveAccounts} khóa · ${report.usersAndRoles.deletedAccounts} đã xóa`}
                  icon={<Users className="size-5" />}
                  tone="blue"
                />
                <MetricCard
                  label="Phân loại người dùng"
                  value={`${numberFmt.format(report.usersAndRoles.patientAccounts)} / ${numberFmt.format(report.usersAndRoles.internalAccounts)}`}
                  detail="Tài khoản bệnh nhân / Tài khoản nhân sự nội bộ"
                  icon={<Activity className="size-5" />}
                  tone="cyan"
                />
                <MetricCard
                  label="Vai trò hệ thống"
                  value={numberFmt.format(report.usersAndRoles.totalRoles)}
                  detail={`${report.usersAndRoles.activeRoles} vai trò đang hoạt động`}
                  icon={<ShieldCheck className="size-5" />}
                  tone="green"
                />
                <MetricCard
                  label="Phân quyền chi tiết"
                  value={numberFmt.format(report.usersAndRoles.totalPermissions)}
                  detail={`${numberFmt.format(report.usersAndRoles.totalRolePermissionAssignments)} lượt gán hành động (CRUD)`}
                  icon={<WalletCards className="size-5" />}
                  tone="amber"
                />
              </MetricGrid>

              <PortalSection
                title="Báo cáo vai trò & phân quyền"
                description="Tổng hợp số lượng tài khoản và phạm vi quyền hạn theo từng vai trò."
              >
                {report.usersAndRoles.roleBreakdown.length ? (
                  <>
                    <PortalTable
                      caption="Bảng vai trò và phân quyền"
                      columns={[
                        "Vai trò",
                        "Phạm vi",
                        "Số tài khoản",
                        "Chức năng / Hành động",
                        "Nhóm quyền tiêu biểu",
                        "Trạng thái",
                      ]}
                      rows={report.usersAndRoles.roleBreakdown
                        .slice(
                          (rolePage - 1) * INTERNAL_PAGE_SIZE,
                          rolePage * INTERNAL_PAGE_SIZE,
                        )
                        .map((r) => [
                          <div key={`rname-${r.roleUuid}`}>
                            <p className="font-semibold text-foreground">{r.roleName}</p>
                            {r.isDoctor ? (
                              <span className="text-xs text-primary">Vai trò bác sĩ</span>
                            ) : null}
                          </div>,
                          <StatusPill key={`rscope-${r.roleUuid}`} tone={r.scope === "System" ? "purple" : "blue"}>
                            {r.scope === "System" ? "Toàn hệ thống" : "Chi nhánh"}
                          </StatusPill>,
                          numberFmt.format(r.accountCount),
                          `${r.permissionCount} chức năng · ${r.actionCount} quyền`,
                          <span key={`rperm-${r.roleUuid}`} className="block max-w-md truncate" title={r.permissionsSummary}>
                            {r.permissionsSummary}
                          </span>,
                          <StatusPill key={`rst-${r.roleUuid}`} tone={r.status === "Active" ? "green" : "neutral"}>
                            {r.status === "Active" ? "Hoạt động" : "Ngưng"}
                          </StatusPill>,
                        ])}
                    />
                    <PortalPagination
                      page={rolePage}
                      pageSize={INTERNAL_PAGE_SIZE}
                      totalItems={report.usersAndRoles.roleBreakdown.length}
                      onPageChange={setRolePage}
                    />
                  </>
                ) : (
                  <div className="p-8 text-center text-sm text-muted-foreground">
                    Không có dữ liệu vai trò phù hợp.
                  </div>
                )}
              </PortalSection>

              <PortalSection
                title="Lịch sử hoạt động hệ thống"
                description={`Ghi nhận ${numberFmt.format(filteredActivities.length)} hoạt động tạo mới / cập nhật trong kỳ báo cáo`}
                action={
                  <select
                    aria-label="Lọc phân hệ hoạt động"
                    value={activityCategory}
                    onChange={(e) => {
                      setActivityCategory(e.target.value);
                      setActivityPage(1);
                    }}
                    className="h-9 rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
                  >
                    <option value="">Tất cả phân hệ</option>
                    <option value="Tài khoản">Tài khoản</option>
                    <option value="Cơ sở y tế">Cơ sở y tế</option>
                    <option value="Lịch khám">Lịch khám</option>
                    <option value="Đơn thuốc">Đơn thuốc</option>
                    <option value="Kho thuốc">Kho thuốc</option>
                  </select>
                }
              >
                {filteredActivities.length ? (
                  <>
                    <PortalTable
                      caption="Lịch sử hoạt động toàn hệ thống"
                      columns={[
                        "Thời gian",
                        "Phân hệ",
                        "Hành động",
                        "Đối tượng",
                        "Chi nhánh",
                        "Trạng thái",
                      ]}
                      rows={filteredActivities
                        .slice(
                          (activityPage - 1) * INTERNAL_PAGE_SIZE,
                          activityPage * INTERNAL_PAGE_SIZE,
                        )
                        .map((a, idx) => [
                          dateTimeFmt.format(new Date(a.timestamp)),
                          <StatusPill key={`acat-${idx}`} tone="blue">{a.category}</StatusPill>,
                          <div key={`aact-${idx}`}>
                            <p className="font-medium text-foreground">{a.action}</p>
                            <p className="max-w-xs truncate text-xs text-muted-foreground" title={a.detail}>
                              {a.detail}
                            </p>
                          </div>,
                          a.subject,
                          a.hospitalName,
                          <StatusPill
                            key={`ast-${idx}`}
                            tone={
                              a.status === "Active" || a.status === "Done" || a.status === "Paid" || a.status === "Confirmed"
                                ? "green"
                                : a.status === "Cancelled" || a.status === "Deleted" || a.status === "Rejected"
                                  ? "red"
                                  : "amber"
                            }
                          >
                            {a.status}
                          </StatusPill>,
                        ])}
                    />
                    <PortalPagination
                      page={activityPage}
                      pageSize={INTERNAL_PAGE_SIZE}
                      totalItems={filteredActivities.length}
                      onPageChange={setActivityPage}
                    />
                  </>
                ) : (
                  <div className="p-8 text-center text-sm text-muted-foreground">
                    Không ghi nhận hoạt động nào khớp với bộ lọc hiện tại.
                  </div>
                )}
              </PortalSection>
            </div>
          ) : null}

          {/* TAB 4: AUDIT LOG, LỖI API, LỖI THANH TOÁN & LỖI ĐỒNG BỘ */}
          {activeTab === "audit" ? (
            <div className="space-y-6">
              <MetricGrid>
                <MetricCard
                  label="Audit Log thao tác"
                  value={numberFmt.format(report.auditAndErrors.totalAuditLogs)}
                  detail="Các yêu cầu ghi/sửa/xóa qua API trong kỳ"
                  icon={<ShieldCheck className="size-5" />}
                  tone="blue"
                />
                <MetricCard
                  label="Lỗi API"
                  value={numberFmt.format(report.auditAndErrors.apiErrorsCount)}
                  detail="Phản hồi 4xx / 5xx & ngoại lệ hệ thống"
                  icon={<AlertOctagon className="size-5" />}
                  tone={report.auditAndErrors.apiErrorsCount > 0 ? "red" : "green"}
                />
                <MetricCard
                  label="Lỗi thanh toán"
                  value={numberFmt.format(report.auditAndErrors.paymentErrorsCount)}
                  detail="Lỗi cổng SePay/IPN & bất thường công nợ"
                  icon={<WalletCards className="size-5" />}
                  tone={report.auditAndErrors.paymentErrorsCount > 0 ? "amber" : "green"}
                />
                <MetricCard
                  label="Lỗi đồng bộ"
                  value={numberFmt.format(report.auditAndErrors.syncErrorsCount)}
                  detail="Lỗi ghi DB & sai lệch tham chiếu dữ liệu"
                  icon={<ShieldAlert className="size-5" />}
                  tone={report.auditAndErrors.syncErrorsCount > 0 ? "red" : "green"}
                />
              </MetricGrid>

              <PortalSection
                title="Nhật ký Audit Log & Giám sát lỗi"
                description="Kết hợp nhật ký runtime từ API Middleware và kiểm tra tính nhất quán thanh toán / đồng bộ từ cơ sở dữ liệu."
                action={
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { key: "all", label: `Tất cả (${report.auditAndErrors.logs.length})` },
                        { key: "Audit", label: `Audit (${report.auditAndErrors.totalAuditLogs})` },
                        { key: "ApiError", label: `Lỗi API (${report.auditAndErrors.apiErrorsCount})` },
                        { key: "PaymentError", label: `Thanh toán (${report.auditAndErrors.paymentErrorsCount})` },
                        { key: "SyncError", label: `Đồng bộ (${report.auditAndErrors.syncErrorsCount})` },
                      ] as const
                    ).map((btn) => (
                      <Button
                        key={btn.key}
                        type="button"
                        size="sm"
                        variant={auditCategory === btn.key ? "default" : "outline"}
                        onClick={() => {
                          setAuditCategory(btn.key);
                          setAuditPage(1);
                        }}
                      >
                        {btn.label}
                      </Button>
                    ))}
                  </div>
                }
              >
                {filteredAuditLogs.length ? (
                  <>
                    <PortalTable
                      caption="Bảng Audit log và lỗi hệ thống"
                      columns={[
                        "Thời gian",
                        "Phân loại",
                        "Endpoint / Nguồn",
                        "Mã",
                        "Người thực hiện",
                        "Chi nhánh",
                        "Thông điệp",
                      ]}
                      rows={filteredAuditLogs
                        .slice(
                          (auditPage - 1) * INTERNAL_PAGE_SIZE,
                          auditPage * INTERNAL_PAGE_SIZE,
                        )
                        .map((log) => {
                          const meta = auditCategoryMeta(log.category);
                          return [
                            <div key={`atime-${log.id}`}>
                              <p className="font-medium text-foreground">
                                {dateTimeFmt.format(new Date(log.timestamp))}
                              </p>
                              <p className="font-mono text-[11px] text-muted-foreground">
                                {log.id} · {log.source === "Runtime" ? `${log.durationMs}ms` : "DB Check"}
                              </p>
                            </div>,
                            <StatusPill key={`acat-${log.id}`} tone={meta.tone}>
                              {meta.label}
                            </StatusPill>,
                            <span key={`apath-${log.id}`} className="font-mono text-xs">
                              <strong>{log.method}</strong> {log.path}
                            </span>,
                            <StatusPill
                              key={`acode-${log.id}`}
                              tone={
                                log.statusCode >= 500
                                  ? "red"
                                  : log.statusCode >= 400
                                    ? "amber"
                                    : "green"
                              }
                            >
                              {log.statusCode}
                            </StatusPill>,
                            log.actor,
                            log.hospitalName,
                            <span
                              key={`amsg-${log.id}`}
                              className="block max-w-md whitespace-normal text-xs leading-5 text-foreground"
                            >
                              {log.message}
                            </span>,
                          ];
                        })}
                    />
                    <PortalPagination
                      page={auditPage}
                      pageSize={INTERNAL_PAGE_SIZE}
                      totalItems={filteredAuditLogs.length}
                      onPageChange={setAuditPage}
                    />
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2 p-10 text-center text-sm text-muted-foreground">
                    <Download className="size-6 opacity-50" />
                    <p>Không ghi nhận audit log hoặc lỗi nào thuộc nhóm đang chọn trong kỳ này.</p>
                  </div>
                )}
              </PortalSection>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
