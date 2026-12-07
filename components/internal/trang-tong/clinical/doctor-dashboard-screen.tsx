"use client";

import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Eye,
  FileText,
  RefreshCw,
  Search,
  Stethoscope,
  Users,
  XCircle,
} from "lucide-react";
import Link from "next/link";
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
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getVietnamDateTimeParts,
  getVietnamToday,
} from "@/lib/booking/working-hours";
import { doctorDashboardService } from "@/lib/services/clinical/DoctorDashboardService";
import { cn } from "@/lib/utils";
import type {
  DoctorCaseAlert,
  DoctorDashboardData,
  DoctorScheduleRow,
} from "@/types/doctor-dashboard";

type Filters = {
  from: string;
  to: string;
  q: string;
  status: string;
};

type AlertFilter = "all" | "Delayed" | "MissingInfo";

const statusLabels: Record<string, string> = {
  Pending: "Chờ xác nhận",
  Approved: "Đã xác nhận",
  Unconfirmed: "Không xác nhận",
  CheckedIn: "Đã check-in",
  InProgress: "Đang khám",
  Done: "Hoàn thành",
  Cancelled: "Đã hủy",
};

const statusTones: Record<string, "amber" | "blue" | "green" | "red" | "purple" | "neutral"> = {
  Pending: "amber",
  Approved: "blue",
  Unconfirmed: "red",
  CheckedIn: "blue",
  InProgress: "purple",
  Done: "green",
  Cancelled: "red",
};

const genderLabels: Record<string, string> = {
  Male: "Nam",
  Female: "Nữ",
  Other: "Khác",
};

const numberFmt = new Intl.NumberFormat("vi-VN");

function shiftDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function monthStart(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  const { date: datePart, time } = getVietnamDateTimeParts(date);
  const [y, m, d] = datePart.split("-");
  return `${time} · ${d}/${m}/${y}`;
}

function formatTimeOnly(iso: string): string {
  return getVietnamDateTimeParts(new Date(iso)).time;
}

function formatCountdown(minutesUntilStart: number): { label: string; tone: "amber" | "blue" | "red" | "green" } {
  if (minutesUntilStart < -10) {
    return { label: `Quá giờ ${Math.abs(minutesUntilStart)} phút`, tone: "red" };
  }
  if (minutesUntilStart <= 0) {
    return { label: "Đến giờ khám", tone: "amber" };
  }
  if (minutesUntilStart < 60) {
    return { label: `Còn ${minutesUntilStart} phút`, tone: "blue" };
  }
  const hours = Math.floor(minutesUntilStart / 60);
  const mins = minutesUntilStart % 60;
  return { label: mins > 0 ? `Còn ${hours}g ${mins}p` : `Còn ${hours} giờ`, tone: "green" };
}

function percent(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

export function DoctorDashboardScreen() {
  const { error: showError } = useToast();
  const today = getVietnamToday();

  const [filters, setFilters] = useState<Filters>({
    from: today,
    to: today,
    q: "",
    status: "",
  });
  const [appliedFilters, setAppliedFilters] = useState<Filters>({
    from: today,
    to: today,
    q: "",
    status: "",
  });
  const [data, setData] = useState<DoctorDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [alertFilter, setAlertFilter] = useState<AlertFilter>("all");
  const [alertPage, setAlertPage] = useState(1);
  const [schedulePage, setSchedulePage] = useState(1);
  const [schedulePageSize, setSchedulePageSize] = useState(INTERNAL_PAGE_SIZE);

  const loadDashboard = useCallback(
    async (query: Filters, signal?: AbortSignal) => {
      setLoading(true);
      try {
        const result = await doctorDashboardService.getDashboard(query, signal);
        if (!signal?.aborted) {
          setData(result);
        }
      } catch (err) {
        if (!signal?.aborted) {
          showError(
            "Tải tổng quan bác sĩ thất bại",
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
    void Promise.resolve().then(() => loadDashboard(appliedFilters, controller.signal));
    return () => controller.abort();
  }, [appliedFilters, loadDashboard]);

  function applyPreset(preset: "today" | "week" | "month") {
    const currentToday = getVietnamToday();
    const nextRange =
      preset === "today"
        ? { from: currentToday, to: currentToday }
        : preset === "week"
          ? { from: shiftDate(currentToday, -6), to: currentToday }
          : { from: monthStart(currentToday), to: currentToday };

    const next: Filters = { ...filters, ...nextRange };
    setFilters(next);
    setAppliedFilters(next);
    setSchedulePage(1);
    setAlertPage(1);
  }

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (filters.from && filters.to && filters.from > filters.to) {
      showError("Khoảng thời gian không hợp lệ", "Ngày bắt đầu không được sau ngày kết thúc.");
      return;
    }
    setSchedulePage(1);
    setAlertPage(1);
    setAppliedFilters({ ...filters, q: filters.q.trim() });
  }

  function handleResetFilters() {
    const currentToday = getVietnamToday();
    const reset: Filters = { from: currentToday, to: currentToday, q: "", status: "" };
    setFilters(reset);
    setAppliedFilters(reset);
    setSchedulePage(1);
    setAlertPage(1);
  }

  const filteredAlerts = useMemo<DoctorCaseAlert[]>(() => {
    const list = data?.alerts ?? [];
    if (alertFilter === "all") return list;
    return list.filter(
      (item) => item.alertType === alertFilter || item.alertType === "Both",
    );
  }, [alertFilter, data?.alerts]);

  const alertPageSize = 5;
  const paginatedAlerts = filteredAlerts.slice(
    (alertPage - 1) * alertPageSize,
    alertPage * alertPageSize,
  );

  const scheduleItems = data?.schedule ?? [];
  const paginatedSchedule = scheduleItems.slice(
    (schedulePage - 1) * schedulePageSize,
    schedulePage * schedulePageSize,
  );

  const caseCounts = data?.caseCounts;
  const stats = data?.statistics;

  const scheduleRows = paginatedSchedule.map((item: DoctorScheduleRow) => {
    const canExamine = item.status === "CheckedIn" || item.status === "InProgress";
    return [
      <div key={`time-${item.uuid}`}>
        <p className="font-semibold text-foreground">{formatTimeOnly(item.appointmentAt)}</p>
        <p className="text-xs text-muted-foreground">
          {getVietnamDateTimeParts(new Date(item.appointmentAt)).date.split("-").reverse().join("/")}
        </p>
      </div>,
      <div key={`patient-${item.uuid}`}>
        <p className="font-semibold text-foreground">{item.patientName}</p>
        <p className="text-xs text-muted-foreground">
          {item.medicalCode || "Chưa có mã y tế"} · {genderLabels[item.gender] ?? item.gender}
          {item.patientPhone ? ` · ${item.patientPhone}` : ""}
        </p>
      </div>,
      item.roomName || <span key={`room-${item.uuid}`} className="text-amber-700">Chưa phân phòng</span>,
      <div key={`meta-${item.uuid}`} className="flex flex-wrap items-center gap-1.5">
        <StatusPill tone="neutral">{item.servicesCount} dịch vụ</StatusPill>
        {item.hasPrescription ? (
          <StatusPill tone="green">Đã kê đơn</StatusPill>
        ) : (
          <StatusPill tone="neutral">Chưa kê đơn</StatusPill>
        )}
      </div>,
      <div key={`status-${item.uuid}`} className="flex flex-wrap items-center gap-1.5">
        <StatusPill tone={statusTones[item.status] ?? "neutral"}>
          {statusLabels[item.status] ?? item.status}
        </StatusPill>
        {item.alertType ? (
          <StatusPill tone={item.alertType === "Delayed" || item.alertType === "Both" ? "red" : "amber"}>
            {item.alertType === "Both"
              ? "Trễ & thiếu TT"
              : item.alertType === "Delayed"
                ? "Trễ giờ"
                : "Thiếu TT"}
          </StatusPill>
        ) : null}
      </div>,
      <Link
        key={`action-${item.uuid}`}
        href={`/noi-bo/trang-tong/ca-kham/${item.uuid}`}
        className={cn(
          buttonVariants({ variant: canExamine ? "default" : "outline", size: "sm" }),
          "gap-1.5",
        )}
      >
        {canExamine ? <Stethoscope className="size-4" /> : <Eye className="size-4" />}
        {canExamine ? "Khám ngay" : "Chi tiết"}
      </Link>,
    ];
  });

  const delayedAlertsCount = (data?.alerts ?? []).filter(
    (a) => a.alertType === "Delayed" || a.alertType === "Both",
  ).length;
  const missingInfoAlertsCount = (data?.alerts ?? []).filter(
    (a) => a.alertType === "MissingInfo" || a.alertType === "Both",
  ).length;

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow={
          data?.doctor.hospitalName
            ? `${data.doctor.hospitalName}${data.doctor.departmentDisplay ? ` · ${data.doctor.departmentDisplay}` : ""}`
            : "Khám chữa bệnh"
        }
        title={data?.doctor.name ? `Tổng quan · ${data.doctor.name}` : "Tổng quan bác sĩ"}
        description="Theo dõi lịch khám được phân công cho riêng bạn, tiến độ ca khám, thống kê tiếp nhận, đơn thuốc, dịch vụ chỉ định và cảnh báo xử lý."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => void loadDashboard(appliedFilters)}
            >
              <RefreshCw className={cn("size-4", loading && "animate-spin")} />
              Làm mới
            </Button>
            <Link
              href="/noi-bo/trang-tong/lich-kham"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <CalendarDays className="size-4" />
              Lịch khám
            </Link>
            <Link
              href="/noi-bo/trang-tong/don-thuoc-bac-si"
              className={buttonVariants({ size: "sm" })}
            >
              <FileText className="size-4" />
              Đơn thuốc
            </Link>
          </>
        }
      />

      {/* Bộ lọc kỳ thống kê & tìm kiếm */}
      <form
        onSubmit={handleFilterSubmit}
        className="flex flex-col gap-3 rounded-lg border bg-card p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Khoảng thời gian:
            </span>
            <Button
              type="button"
              size="sm"
              variant={
                appliedFilters.from === today && appliedFilters.to === today
                  ? "default"
                  : "outline"
              }
              onClick={() => applyPreset("today")}
            >
              Hôm nay
            </Button>
            <Button
              type="button"
              size="sm"
              variant={
                appliedFilters.from === shiftDate(today, -6) &&
                appliedFilters.to === today
                  ? "default"
                  : "outline"
              }
              onClick={() => applyPreset("week")}
            >
              7 ngày gần đây
            </Button>
            <Button
              type="button"
              size="sm"
              variant={
                appliedFilters.from === monthStart(today) &&
                appliedFilters.to === today
                  ? "default"
                  : "outline"
              }
              onClick={() => applyPreset("month")}
            >
              Tháng này
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Phạm vi dữ liệu: <strong>Chỉ các ca được phân công cho bác sĩ hiện tại</strong>
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto_auto]">
          <label className="relative min-w-0">
            <span className="sr-only">Tìm bệnh nhân, mã y tế, phòng</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filters.q}
              onChange={(e) => setFilters((prev) => ({ ...prev, q: e.target.value }))}
              placeholder="Tìm tên bệnh nhân, mã y tế, SĐT, phòng..."
              className="h-9 pl-9"
            />
          </label>
          <Input
            type="date"
            aria-label="Từ ngày"
            value={filters.from}
            onChange={(e) => setFilters((prev) => ({ ...prev, from: e.target.value }))}
            className="h-9"
          />
          <Input
            type="date"
            aria-label="Đến ngày"
            value={filters.to}
            onChange={(e) => setFilters((prev) => ({ ...prev, to: e.target.value }))}
            className="h-9"
          />
          <select
            aria-label="Lọc trạng thái"
            value={filters.status}
            onChange={(e) => setFilters((prev) => ({ ...prev, status: e.target.value }))}
            className="h-9 rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="Pending">Chờ xác nhận</option>
            <option value="Approved">Đã xác nhận</option>
            <option value="CheckedIn">Đã check-in</option>
            <option value="InProgress">Đang khám</option>
            <option value="Done">Hoàn thành</option>
            <option value="Cancelled">Đã hủy</option>
          </select>
          <div className="flex gap-2">
            <Button type="submit" size="sm" className="h-9">
              Lọc
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-9" onClick={handleResetFilters}>
              Đặt lại
            </Button>
          </div>
        </div>
      </form>

      {loading && !data ? (
        <div className="border bg-card p-10 text-center text-sm text-muted-foreground">
          Đang tổng hợp dữ liệu tổng quan bác sĩ...
        </div>
      ) : null}

      {data && caseCounts && stats ? (
        <>
          {/* Hàng 1: Trạng thái ca khám */}
          <MetricGrid>
            <MetricCard
              label="Ca đang chờ"
              value={numberFmt.format(caseCounts.waiting)}
              detail={`${caseCounts.checkedInCount} đã check-in · ${caseCounts.approvedCount} đã xác nhận · ${caseCounts.pendingCount} chờ duyệt`}
              icon={<Clock3 className="size-5" />}
              tone="amber"
            />
            <MetricCard
              label="Ca đang khám"
              value={numberFmt.format(caseCounts.inProgress)}
              detail={`Trên tổng số ${numberFmt.format(caseCounts.total)} ca trong kỳ`}
              icon={<Stethoscope className="size-5" />}
              tone="blue"
            />
            <MetricCard
              label="Ca hoàn thành"
              value={numberFmt.format(caseCounts.done)}
              detail={`Đạt ${percent(caseCounts.done, caseCounts.total)}% tổng ca khám`}
              trend={caseCounts.done > 0 ? "up" : undefined}
              icon={<CheckCircle2 className="size-5" />}
              tone="green"
            />
            <MetricCard
              label="Ca đã hủy"
              value={numberFmt.format(caseCounts.cancelled)}
              detail={`Chiếm ${percent(caseCounts.cancelled, caseCounts.total)}% tổng ca khám`}
              trend={caseCounts.cancelled > 0 ? "down" : undefined}
              icon={<XCircle className="size-5" />}
              tone="red"
            />
          </MetricGrid>

          {/* Hàng 2: Thống kê tiếp nhận, đơn thuốc, dịch vụ & cảnh báo */}
          <MetricGrid>
            <MetricCard
              label="Bệnh nhân đã tiếp nhận"
              value={numberFmt.format(stats.patientsReceived)}
              detail={`${numberFmt.format(stats.totalReceivedCases)} lượt khám đã tiếp nhận`}
              icon={<Users className="size-5" />}
              tone="blue"
            />
            <MetricCard
              label="Đơn thuốc đã kê"
              value={numberFmt.format(stats.prescriptionsIssued)}
              detail={`${stats.paidPrescriptions} đã thanh toán · ${stats.unpaidPrescriptions} chưa thanh toán`}
              icon={<FileText className="size-5" />}
              tone="cyan"
            />
            <MetricCard
              label="Dịch vụ đã chỉ định"
              value={numberFmt.format(stats.servicesOrdered)}
              detail={`${stats.completedServices} hoàn thành · ${stats.inProgressServices} đang thực hiện`}
              icon={<CalendarClock className="size-5" />}
              tone="green"
            />
            <MetricCard
              label="Cảnh báo cần chú ý"
              value={numberFmt.format(data.alerts.length)}
              detail={`${delayedAlertsCount} ca trễ giờ · ${missingInfoAlertsCount} ca thiếu thông tin`}
              icon={<AlertTriangle className="size-5" />}
              tone={data.alerts.length > 0 ? "red" : "green"}
            />
          </MetricGrid>

          {/* Hàng 3: Cảnh báo & Tiến độ / Ca trực */}
          <div className="grid gap-6 xl:grid-cols-[1.35fr_0.65fr]">
            <PortalSection
              title="Cảnh báo ca bị trễ hoặc thiếu thông tin"
              description="Các ca khám được phân công quá giờ hẹn hoặc còn thiếu mã y tế, số điện thoại, phòng khám, ghi chú."
              action={
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={alertFilter === "all" ? "default" : "outline"}
                    onClick={() => {
                      setAlertFilter("all");
                      setAlertPage(1);
                    }}
                  >
                    Tất cả ({data.alerts.length})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={alertFilter === "Delayed" ? "default" : "outline"}
                    onClick={() => {
                      setAlertFilter("Delayed");
                      setAlertPage(1);
                    }}
                  >
                    Trễ giờ ({delayedAlertsCount})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={alertFilter === "MissingInfo" ? "default" : "outline"}
                    onClick={() => {
                      setAlertFilter("MissingInfo");
                      setAlertPage(1);
                    }}
                  >
                    Thiếu thông tin ({missingInfoAlertsCount})
                  </Button>
                </div>
              }
            >
              {paginatedAlerts.length ? (
                <>
                  <div className="divide-y">
                    {paginatedAlerts.map((alert) => (
                      <div
                        key={alert.appointmentUuid}
                        className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusPill tone={alert.severity === "high" ? "red" : "amber"}>
                              {alert.alertType === "Both"
                                ? "Trễ giờ & Thiếu thông tin"
                                : alert.alertType === "Delayed"
                                  ? `Trễ ${alert.delayMinutes} phút`
                                  : "Thiếu thông tin"}
                            </StatusPill>
                            <StatusPill tone={statusTones[alert.status] ?? "neutral"}>
                              {statusLabels[alert.status] ?? alert.status}
                            </StatusPill>
                            <span className="text-xs text-muted-foreground">
                              {formatDateTime(alert.appointmentAt)}
                              {alert.roomName ? ` · ${alert.roomName}` : ""}
                            </span>
                          </div>
                          <p className="font-semibold text-foreground">
                            {alert.patientName}
                            {alert.medicalCode ? ` (${alert.medicalCode})` : ""}
                          </p>
                          <p className="text-xs text-muted-foreground">{alert.message}</p>
                        </div>
                        <Link
                          href={`/noi-bo/trang-tong/ca-kham/${alert.appointmentUuid}`}
                          className={cn(
                            buttonVariants({ variant: "outline", size: "sm" }),
                            "shrink-0",
                          )}
                        >
                          Kiểm tra ca
                        </Link>
                      </div>
                    ))}
                  </div>
                  <PortalPagination
                    page={alertPage}
                    pageSize={alertPageSize}
                    totalItems={filteredAlerts.length}
                    onPageChange={setAlertPage}
                  />
                </>
              ) : (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  Không có cảnh báo ca bị trễ hay thiếu thông tin nào.
                </div>
              )}
            </PortalSection>

            <div className="space-y-6">
              <PortalSection
                title="Phân bổ tiến độ ca khám"
                description={`Tổng cộng ${numberFmt.format(caseCounts.total)} ca từ ${data.period.from} đến ${data.period.to}`}
              >
                <ProgressList
                  items={[
                    {
                      label: "Hoàn thành",
                      value: percent(caseCounts.done, caseCounts.total),
                      display: `${caseCounts.done}/${caseCounts.total}`,
                      color: "bg-emerald-500",
                    },
                    {
                      label: "Đang khám",
                      value: percent(caseCounts.inProgress, caseCounts.total),
                      display: `${caseCounts.inProgress}/${caseCounts.total}`,
                      color: "bg-primary",
                    },
                    {
                      label: "Đang chờ",
                      value: percent(caseCounts.waiting, caseCounts.total),
                      display: `${caseCounts.waiting}/${caseCounts.total}`,
                      color: "bg-amber-500",
                    },
                    {
                      label: "Đã hủy",
                      value: percent(caseCounts.cancelled, caseCounts.total),
                      display: `${caseCounts.cancelled}/${caseCounts.total}`,
                      color: "bg-red-500",
                    },
                  ]}
                />
              </PortalSection>

              <PortalSection
                title="Ca trực hôm nay"
                description="Phòng khám và khung giờ làm việc được phân công hôm nay"
              >
                {data.todayShifts.length ? (
                  <div className="divide-y">
                    {data.todayShifts.map((shift, idx) => (
                      <div
                        key={`${shift.roomName}-${shift.startTime}-${idx}`}
                        className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm"
                      >
                        <span className="font-semibold text-foreground">{shift.roomName}</span>
                        <StatusPill tone="blue">
                          {shift.startTime} – {shift.endTime}
                        </StatusPill>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-6 text-center text-sm text-muted-foreground">
                    Không có ca trực được phân công hôm nay.
                  </div>
                )}
              </PortalSection>
            </div>
          </div>

          {/* Hàng 4: Các ca khám sắp diễn ra */}
          <PortalSection
            title="Các ca khám sắp diễn ra"
            description="Ưu tiên các ca đã check-in, đang khám và các ca sắp đến giờ trong 7 ngày tới."
          >
            {data.upcomingCases.length ? (
              <div className="grid gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
                {data.upcomingCases.map((item) => {
                  const countdown = formatCountdown(item.minutesUntilStart);
                  const canStart = item.status === "CheckedIn" || item.status === "InProgress";
                  return (
                    <article
                      key={item.uuid}
                      className="flex flex-col justify-between gap-3 rounded-lg border bg-background p-4"
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <StatusPill tone={countdown.tone}>{countdown.label}</StatusPill>
                          <StatusPill tone={statusTones[item.status] ?? "neutral"}>
                            {statusLabels[item.status] ?? item.status}
                          </StatusPill>
                        </div>
                        <div>
                          <p className="font-bold text-foreground">{item.patientName}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {formatDateTime(item.appointmentAt)} · {item.roomName || "Chưa phân phòng"}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Mã y tế: {item.medicalCode || "Chưa cập nhật"}
                          </p>
                        </div>
                        {item.note ? (
                          <p className="line-clamp-2 text-xs text-muted-foreground">
                            Ghi chú: {item.note}
                          </p>
                        ) : null}
                      </div>
                      <Link
                        href={`/noi-bo/trang-tong/ca-kham/${item.uuid}`}
                        className={cn(
                          buttonVariants({ variant: canStart ? "default" : "outline", size: "sm" }),
                          "w-full gap-1.5",
                        )}
                      >
                        {canStart ? <Stethoscope className="size-4" /> : <Eye className="size-4" />}
                        {canStart ? "Vào ca khám" : "Xem thông tin"}
                      </Link>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="p-8 text-center text-sm text-muted-foreground">
                Chưa có ca khám sắp diễn ra nào được phân công.
              </div>
            )}
          </PortalSection>

          {/* Hàng 5: Lịch khám trong kỳ (có search + phân trang) */}
          <PortalSection
            title="Lịch khám được phân công"
            description={`Hiển thị ${numberFmt.format(scheduleItems.length)} ca khám trong khoảng ${data.period.from} – ${data.period.to}`}
          >
            {scheduleRows.length ? (
              <>
                <PortalTable
                  caption="Danh sách lịch khám của bác sĩ"
                  columns={[
                    "Thời gian",
                    "Bệnh nhân",
                    "Phòng",
                    "Chỉ định & Đơn",
                    "Trạng thái",
                    "Thao tác",
                  ]}
                  rows={scheduleRows}
                />
                <PortalPagination
                  page={schedulePage}
                  pageSize={schedulePageSize}
                  totalItems={scheduleItems.length}
                  onPageChange={setSchedulePage}
                  onPageSizeChange={(size) => {
                    setSchedulePageSize(size);
                    setSchedulePage(1);
                  }}
                />
              </>
            ) : (
              <div className="p-10 text-center text-sm text-muted-foreground">
                Không có ca khám nào khớp với bộ lọc hiện tại.
              </div>
            )}
          </PortalSection>
        </>
      ) : null}
    </div>
  );
}

