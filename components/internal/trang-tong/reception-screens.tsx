"use client";

import { isAxiosError } from "axios";
import {
  AlertCircle,
  AlertTriangle,
  BedDouble,
  CalendarDays,
  CheckCircle2,
  Clock3,
  DoorOpen,
  Eye,
  RefreshCw,
  Search,
  Stethoscope,
  UserCheck,
  UsersRound,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import {
  ApiImplementationRequired,
  DetailGrid,
  DetailItem,
  INTERNAL_PAGE_SIZE,
  MetricCard,
  MetricGrid,
  PortalPageHeader,
  PortalPagination,
  PortalSection,
  PortalTable,
  StatusPill,
} from "@/components/internal/portal-ui";
import { BranchRoomsScreen } from "@/components/internal/trang-tong/branch-screens";
import { HospitalReviewsScreen as HospitalReviewsManagementScreen } from "@/components/internal/trang-tong/hospital-reviews-screen";
import { ReceptionCheckinScreen } from "@/components/internal/trang-tong/reception-checkin-screen";
import { useToast } from "@/components/toast/toast-context";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { getVietnamToday } from "@/lib/booking/working-hours";
import {
  receptionService,
  type ReceptionAppointmentStatus,
  type ReceptionOverview,
  type ReceptionOverviewAppointment,
  type ReceptionRoomStatusItem,
  type ReceptionRouting,
  type ReceptionWarning,
  type ReceptionWorkingDoctor,
} from "@/lib/services/reception/ReceptionService";
import { cn } from "@/lib/utils";

const number = new Intl.NumberFormat("vi-VN");
const timeFormatter = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Ho_Chi_Minh",
});
const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});

type OverviewState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "success"; data: ReceptionOverview };

type QueueTab =
  | "All"
  | "Approved"
  | "CheckedIn"
  | "InProgress"
  | "Done"
  | "UnconfirmedGroup"
  | "Cancelled"
  | "LongWait";

type RoomFilter = "all" | "overloaded" | "active" | "inactive";
type DoctorFilter = "all" | "on_duty" | "examining";

const STATUS_META: Record<
  ReceptionAppointmentStatus,
  { label: string; tone: "green" | "amber" | "red" | "blue" | "purple" | "neutral" }
> = {
  Pending: { label: "Chờ xác nhận", tone: "amber" },
  Approved: { label: "Chờ check-in", tone: "amber" },
  Unconfirmed: { label: "Chưa xác nhận", tone: "red" },
  CheckedIn: { label: "Đã check-in", tone: "blue" },
  InProgress: { label: "Đang khám", tone: "purple" },
  Done: { label: "Hoàn thành", tone: "green" },
  Cancelled: { label: "Đã hủy", tone: "neutral" },
};

function getStatusPillProps(status: ReceptionAppointmentStatus) {
  return STATUS_META[status];
}

export function ReceptionScreens({ slug }: { slug: string }) {
  switch (slug) {
    case "tong-quan":
      return <StaffDashboard />;
    case "lich-hen":
      return <ReceptionCheckinScreen />;
    case "tiep-nhan":
      return <ReceptionCheckinScreen />;
    case "phong-kham":
      return <BranchRoomsScreen />;
    case "thanh-toan-cap-thuoc":
      return <PaymentDispensingScreen />;
    case "danh-gia":
      return <StaffReviewsScreen />;
    default:
      return null;
  }
}

function StaffDashboard() {
  const { success, error: showError } = useToast();
  const today = useMemo(() => getVietnamToday(), []);
  const [selectedDate, setSelectedDate] = useState(today);
  const [state, setState] = useState<OverviewState>({ status: "loading" });
  const [request, setRequest] = useState(0);

  const [queueTab, setQueueTab] = useState<QueueTab>("All");
  const [search, setSearch] = useState("");
  const [roomFilterUuid, setRoomFilterUuid] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);

  const [roomFilter, setRoomFilter] = useState<RoomFilter>("all");
  const [doctorFilter, setDoctorFilter] = useState<DoctorFilter>("all");

  const [detailAppointment, setDetailAppointment] = useState<ReceptionOverviewAppointment | null>(null);
  const [checkInTarget, setCheckInTarget] = useState<ReceptionOverviewAppointment | null>(null);
  const [routing, setRouting] = useState<ReceptionRouting | null>(null);
  const [routingLoading, setRoutingLoading] = useState(false);
  const [routingError, setRoutingError] = useState("");
  const [selectedRoomUuid, setSelectedRoomUuid] = useState("");
  const [savingCheckIn, setSavingCheckIn] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    receptionService
      .getOverview(selectedDate, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setState({ status: "success", data });
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          isAxiosError(error) && error.response?.status === 403
            ? "Tài khoản không có quyền xem tổng quan lễ tân."
            : "Không thể tải dữ liệu tổng quan lễ tân. Vui lòng thử lại.";
        setState({ status: "error", message });
      });

    return () => controller.abort();
  }, [request, selectedDate]);

  function reload() {
    setState({ status: "loading" });
    setRequest((current) => current + 1);
  }

  function changeDate(nextDate: string) {
    if (!nextDate) return;
    setSelectedDate(nextDate);
    setPage(1);
    setState({ status: "loading" });
  }

  async function openQuickCheckIn(item: ReceptionOverviewAppointment) {
    setCheckInTarget(item);
    setRouting(null);
    setRoutingError("");
    setSelectedRoomUuid("");
    setRoutingLoading(true);
    try {
      const next = await receptionService.getRouting(item.uuid);
      setRouting(next);
      if (next.recommendedRoomUuid) {
        setSelectedRoomUuid(next.recommendedRoomUuid);
      }
    } catch (error: unknown) {
      const message = getErrorMessage(error, "Không thể tải danh sách phòng phù hợp.");
      setRoutingError(message);
      showError("Không thể tải phương án phân phòng", message);
    } finally {
      setRoutingLoading(false);
    }
  }

  async function confirmQuickCheckIn() {
    if (!routing || !selectedRoomUuid) return;
    setSavingCheckIn(true);
    try {
      await receptionService.checkIn(routing.appointment.uuid, selectedRoomUuid);
      success("Check-in thành công", `${routing.appointment.patientName} đã được đưa vào hàng chờ phòng khám.`);
      setCheckInTarget(null);
      setRouting(null);
      reload();
    } catch (error: unknown) {
      showError("Check-in thất bại", getErrorMessage(error, "Không thể check-in người bệnh."));
    } finally {
      setSavingCheckIn(false);
    }
  }

  function handleWarningAction(warning: ReceptionWarning) {
    if (warning.targetTab === "Rooms") {
      setRoomFilter("overloaded");
      document.getElementById("reception-rooms-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (
      warning.targetTab === "CheckedIn" ||
      warning.targetTab === "Approved" ||
      warning.targetTab === "UnconfirmedGroup"
    ) {
      setQueueTab(warning.targetTab);
      setPage(1);
      document.getElementById("reception-queue-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Tiếp nhận và điều phối"
        title="Tổng quan lễ tân"
        description={
          state.status === "success"
            ? `Theo dõi lịch hẹn, hàng chờ check-in, phòng khám và bác sĩ làm việc tại ${state.data.hospitalName} (${state.data.currentShiftLabel}).`
            : "Theo dõi lịch hẹn, hàng chờ tiếp nhận, tình trạng phòng khám và bác sĩ làm việc trong ngày."
        }
        actions={
          <>
            <Input
              type="date"
              aria-label="Ngày theo dõi"
              value={selectedDate}
              onChange={(event) => changeDate(event.target.value)}
              className="h-9 w-40 bg-white"
            />
            {selectedDate !== today ? (
              <Button type="button" variant="outline" onClick={() => changeDate(today)}>
                Hôm nay
              </Button>
            ) : null}
            <Link href="/noi-bo/trang-tong/tiep-nhan" className={buttonVariants({ variant: "default" })}>
              <UserCheck className="size-4" />
              Quầy tiếp nhận
            </Link>
            <Button variant="outline" onClick={reload} disabled={state.status === "loading"}>
              <RefreshCw className="size-4" />
              Làm mới
            </Button>
          </>
        }
      />

      {state.status === "loading" ? (
        <p role="status" className="border bg-white p-6 text-sm text-muted-foreground">
          Đang tải dữ liệu tổng quan lễ tân…
        </p>
      ) : null}

      {state.status === "error" ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          <span>{state.message}</span>
          <Button type="button" size="sm" variant="outline" onClick={reload}>
            Thử lại
          </Button>
        </div>
      ) : null}

      {state.status === "success" ? (
        <OverviewContent
          overview={state.data}
          queueTab={queueTab}
          setQueueTab={(tab) => {
            setQueueTab(tab);
            setPage(1);
          }}
          search={search}
          setSearch={(value) => {
            setSearch(value);
            setPage(1);
          }}
          roomFilterUuid={roomFilterUuid}
          setRoomFilterUuid={(value) => {
            setRoomFilterUuid(value);
            setPage(1);
          }}
          page={page}
          setPage={setPage}
          pageSize={pageSize}
          setPageSize={(value) => {
            setPageSize(value);
            setPage(1);
          }}
          roomFilter={roomFilter}
          setRoomFilter={setRoomFilter}
          doctorFilter={doctorFilter}
          setDoctorFilter={setDoctorFilter}
          onWarningAction={handleWarningAction}
          onOpenDetail={setDetailAppointment}
          onOpenCheckIn={(item) => void openQuickCheckIn(item)}
        />
      ) : null}

      <Dialog open={Boolean(detailAppointment)} onOpenChange={(open) => !open && setDetailAppointment(null)}>
        {detailAppointment ? (
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Chi tiết lượt tiếp nhận · {detailAppointment.code}</DialogTitle>
              <DialogDescription>
                Thông tin lịch hẹn và tiến trình xử lý của người bệnh trong ngày.
              </DialogDescription>
            </DialogHeader>
            <DetailGrid>
              <DetailItem label="Người bệnh" value={detailAppointment.patientName} />
              <DetailItem label="Trạng thái" value={<AppointmentStatusBadge status={detailAppointment.status} />} />
              <DetailItem label="Mã BHYT" value={detailAppointment.medicalCode || "Chưa có"} />
              <DetailItem label="Số điện thoại" value={detailAppointment.phone || "Chưa có"} />
              <DetailItem label="Giờ hẹn" value={dateTimeFormatter.format(detailAppointment.appointmentDate)} />
              <DetailItem label="Ca khám" value={detailAppointment.timeSlotLabel || "Theo giờ hẹn"} />
              <DetailItem label="Nội dung khám" value={detailAppointment.targetName} />
              <DetailItem label="Bác sĩ phụ trách" value={detailAppointment.doctorName || "Chưa chỉ định"} />
              <DetailItem label="Phòng khám" value={detailAppointment.roomName || "Chưa xếp phòng"} />
              <DetailItem
                label="Thời gian chờ"
                value={
                  detailAppointment.waitMinutes > 0
                    ? `${detailAppointment.waitMinutes} phút${detailAppointment.isLongWait ? " (Chờ lâu)" : ""}`
                    : "—"
                }
              />
              <DetailItem label="Ghi chú" value={detailAppointment.note || "Không có"} />
            </DetailGrid>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDetailAppointment(null)}>
                Đóng
              </Button>
              {detailAppointment.status === "Approved" ? (
                <Button
                  type="button"
                  onClick={() => {
                    const target = detailAppointment;
                    setDetailAppointment(null);
                    void openQuickCheckIn(target);
                  }}
                >
                  <UserCheck className="size-4" />
                  Check-in & xếp phòng
                </Button>
              ) : null}
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>

      <Dialog open={Boolean(checkInTarget)} onOpenChange={(open) => !open && !savingCheckIn && setCheckInTarget(null)}>
        {checkInTarget ? (
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Check-in nhanh · {checkInTarget.patientName}</DialogTitle>
              <DialogDescription>
                {routing?.recommendation ?? "Chọn phòng khám phù hợp trong ca để đưa người bệnh vào hàng chờ."}
              </DialogDescription>
            </DialogHeader>

            {routingLoading ? (
              <p className="py-6 text-sm text-muted-foreground">Đang tải phương án phân phòng…</p>
            ) : routingError ? (
              <p role="alert" className="border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                {routingError}
              </p>
            ) : routing ? (
              <div className="space-y-4">
                <div className="grid gap-3 border bg-slate-50 p-4 text-sm sm:grid-cols-3">
                  <div>
                    <p className="text-xs text-muted-foreground">Mã lịch</p>
                    <p className="font-semibold text-[#173b57]">{routing.appointment.code}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Giờ khám</p>
                    <p className="font-semibold text-[#173b57]">
                      {dateTimeFormatter.format(routing.appointment.appointmentDate)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">SĐT</p>
                    <p className="font-semibold text-[#173b57]">{routing.appointment.phone || "Chưa có"}</p>
                  </div>
                </div>

                <div className="grid max-h-72 gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
                  {routing.rooms.map((room) => (
                    <label
                      key={room.uuid}
                      className={cn(
                        "border p-3.5 text-sm transition-colors",
                        room.canSelect
                          ? "cursor-pointer hover:border-primary/50"
                          : "cursor-not-allowed bg-slate-50 opacity-65",
                        selectedRoomUuid === room.uuid && room.canSelect && "border-primary bg-cyan-50/70 ring-1 ring-primary",
                      )}
                    >
                      <input
                        type="radio"
                        name="quick-checkin-room"
                        value={room.uuid}
                        checked={selectedRoomUuid === room.uuid}
                        disabled={!room.canSelect}
                        onChange={() => setSelectedRoomUuid(room.uuid)}
                        className="sr-only"
                      />
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#173b57]">{room.name}</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {room.scheduledDoctorNames.length
                              ? `BS: ${room.scheduledDoctorNames.join(", ")}`
                              : "Chưa xếp bác sĩ trong ca"}
                          </p>
                        </div>
                        {room.isRecommended ? <StatusPill tone="green">Đề xuất</StatusPill> : null}
                      </div>
                      <div className="mt-3 flex items-center gap-4 border-t pt-2.5 text-xs text-muted-foreground">
                        <span>{room.waitingCount} đang chờ</span>
                        <span>{room.slotLoadCount} trong ca</span>
                      </div>
                      {room.unavailableReason ? (
                        <p className="mt-2 text-xs font-medium text-red-700">{room.unavailableReason}</p>
                      ) : null}
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCheckInTarget(null)}
                disabled={savingCheckIn}
              >
                Hủy
              </Button>
              <Button
                type="button"
                disabled={savingCheckIn || routingLoading || !selectedRoomUuid}
                onClick={() => void confirmQuickCheckIn()}
              >
                <UserCheck className="size-4" />
                {savingCheckIn ? "Đang check-in..." : "Xác nhận check-in"}
              </Button>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}

function OverviewContent({
  overview,
  queueTab,
  setQueueTab,
  search,
  setSearch,
  roomFilterUuid,
  setRoomFilterUuid,
  page,
  setPage,
  pageSize,
  setPageSize,
  roomFilter,
  setRoomFilter,
  doctorFilter,
  setDoctorFilter,
  onWarningAction,
  onOpenDetail,
  onOpenCheckIn,
}: {
  overview: ReceptionOverview;
  queueTab: QueueTab;
  setQueueTab: (tab: QueueTab) => void;
  search: string;
  setSearch: (value: string) => void;
  roomFilterUuid: string;
  setRoomFilterUuid: (value: string) => void;
  page: number;
  setPage: (value: number) => void;
  pageSize: number;
  setPageSize: (value: number) => void;
  roomFilter: RoomFilter;
  setRoomFilter: (filter: RoomFilter) => void;
  doctorFilter: DoctorFilter;
  setDoctorFilter: (filter: DoctorFilter) => void;
  onWarningAction: (warning: ReceptionWarning) => void;
  onOpenDetail: (item: ReceptionOverviewAppointment) => void;
  onOpenCheckIn: (item: ReceptionOverviewAppointment) => void;
}) {
  const { summary, appointments, rooms, workingDoctors, warnings } = overview;

  const activeRoomsCount = rooms.filter((item) => item.status === "Available" || item.status === "Occupied").length;
  const overloadedRoomsCount = rooms.filter((item) => item.isOverloaded).length;
  const inactiveRoomsCount = rooms.length - activeRoomsCount;
  const onDutyDoctorsCount = workingDoctors.filter((item) => item.isOnDutyNow).length;
  const examiningDoctorsCount = workingDoctors.filter((item) => item.workState === "Examining").length;
  const unconfirmedTotal = summary.pendingCount + summary.unconfirmedCount;
  const highWarningCount = warnings.filter((item) => item.severity === "high").length;
  const activeDenominator = Math.max(summary.totalAppointments - summary.cancelledCount, 0);
  const completionRate = activeDenominator > 0 ? Math.round((summary.doneCount / activeDenominator) * 100) : 0;

  const filteredAppointments = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase("vi");
    return appointments.filter((item) => {
      if (queueTab === "UnconfirmedGroup") {
        if (item.status !== "Pending" && item.status !== "Unconfirmed") return false;
      } else if (queueTab === "LongWait") {
        if (!item.isLongWait) return false;
      } else if (queueTab !== "All" && item.status !== queueTab) {
        return false;
      }

      if (roomFilterUuid !== "all" && item.roomUuid !== roomFilterUuid) return false;

      if (!keyword) return true;
      return (
        item.patientName.toLocaleLowerCase("vi").includes(keyword) ||
        item.code.toLocaleLowerCase("vi").includes(keyword) ||
        item.medicalCode.toLocaleLowerCase("vi").includes(keyword) ||
        item.phone.toLocaleLowerCase("vi").includes(keyword) ||
        (item.roomName?.toLocaleLowerCase("vi").includes(keyword) ?? false) ||
        (item.doctorName?.toLocaleLowerCase("vi").includes(keyword) ?? false)
      );
    });
  }, [appointments, queueTab, roomFilterUuid, search]);

  const totalPages = Math.max(1, Math.ceil(filteredAppointments.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleAppointments = filteredAppointments.slice((safePage - 1) * pageSize, safePage * pageSize);

  const visibleRooms = useMemo(() => {
    return rooms.filter((room) => {
      if (roomFilter === "overloaded") return room.isOverloaded;
      if (roomFilter === "active") return room.status === "Available" || room.status === "Occupied";
      if (roomFilter === "inactive") return room.status === "Maintenance" || room.status === "Disabled";
      return true;
    });
  }, [rooms, roomFilter]);

  const visibleDoctors = useMemo(() => {
    return workingDoctors.filter((doctor) => {
      if (doctorFilter === "on_duty") return doctor.isOnDutyNow;
      if (doctorFilter === "examining") return doctor.workState === "Examining";
      return true;
    });
  }, [workingDoctors, doctorFilter]);

  const queueTabs: Array<{ key: QueueTab; label: string; count: number }> = [
    { key: "All", label: "Tất cả", count: summary.totalAppointments },
    { key: "Approved", label: "Chờ check-in", count: summary.approvedCount },
    { key: "CheckedIn", label: "Đã check-in", count: summary.checkedInCount },
    { key: "InProgress", label: "Đang khám", count: summary.inProgressCount },
    { key: "Done", label: "Hoàn thành", count: summary.doneCount },
    { key: "UnconfirmedGroup", label: "Chưa xác nhận", count: unconfirmedTotal },
    { key: "Cancelled", label: "Đã hủy", count: summary.cancelledCount },
  ];

  const appointmentRows = visibleAppointments.map((item) => [
    <div key={`${item.uuid}-patient`} className="min-w-44">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-[#173b57]">{item.patientName}</span>
        {item.isWalkIn ? <StatusPill tone="neutral">Vãng lai</StatusPill> : null}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {item.code}
        {item.medicalCode ? ` · BHYT: ${item.medicalCode}` : ""}
        {item.phone ? ` · ${item.phone}` : ""}
      </p>
    </div>,
    <div key={`${item.uuid}-time`} className="whitespace-nowrap">
      <p className="font-medium text-[#173b57]">{timeFormatter.format(item.appointmentDate)}</p>
      <p className="mt-1 text-xs text-muted-foreground">{item.timeSlotLabel || "Theo giờ hẹn"}</p>
    </div>,
    <div key={`${item.uuid}-target`} className="max-w-52 whitespace-normal">
      <p className="font-medium text-foreground">{item.targetName}</p>
      <p className="mt-1 text-xs text-muted-foreground">{getAppointmentTypeLabel(item.type)}</p>
    </div>,
    <div key={`${item.uuid}-room`} className="min-w-36">
      <p className="font-medium text-[#173b57]">{item.roomName || "Chưa xếp phòng"}</p>
      <p className="mt-1 text-xs text-muted-foreground">{item.doctorName || "Chưa gán bác sĩ"}</p>
    </div>,
    <WaitBadge key={`${item.uuid}-wait`} item={item} />,
    <AppointmentStatusBadge key={`${item.uuid}-status`} status={item.status} />,
    <div key={`${item.uuid}-actions`} className="flex items-center justify-center gap-2">
      {item.status === "Approved" ? (
        <Button type="button" size="sm" onClick={() => onOpenCheckIn(item)}>
          <UserCheck className="size-3.5" />
          Check-in
        </Button>
      ) : null}
      <Button type="button" size="sm" variant="outline" onClick={() => onOpenDetail(item)}>
        <Eye className="size-3.5" />
        Chi tiết
      </Button>
    </div>,
  ]);

  return (
    <>
      <MetricGrid>
        <MetricCard
          label="Lịch hẹn trong ngày"
          value={number.format(summary.totalAppointments)}
          detail={`${number.format(summary.walkInCount)} vãng lai · ${number.format(summary.totalAppointments - summary.walkInCount)} đặt trước`}
          icon={<CalendarDays className="size-5" />}
          tone="blue"
        />
        <MetricCard
          label="Chờ check-in"
          value={number.format(summary.approvedCount)}
          detail={`${number.format(unconfirmedTotal)} lịch chưa xác nhận`}
          icon={<Clock3 className="size-5" />}
          tone="amber"
        />
        <MetricCard
          label="Đã check-in (Hàng chờ)"
          value={number.format(summary.checkedInCount)}
          detail={
            summary.longWaitCount > 0
              ? `${number.format(summary.longWaitCount)} chờ lâu (≥ ${overview.longWaitThresholdMinutes} phút)`
              : "Chưa có bệnh nhân chờ lâu"
          }
          icon={<UserCheck className="size-5" />}
          tone={summary.longWaitCount > 0 ? "red" : "cyan"}
        />
        <MetricCard
          label="Đang khám / Hoàn thành"
          value={`${number.format(summary.inProgressCount)} / ${number.format(summary.doneCount)}`}
          detail={`Hoàn thành ${completionRate}% · ${number.format(summary.cancelledCount)} đã hủy`}
          icon={<Stethoscope className="size-5" />}
          tone="green"
        />
        <MetricCard
          label="Phòng khám hoạt động"
          value={`${number.format(activeRoomsCount)} / ${number.format(rooms.length)}`}
          detail={`${number.format(overloadedRoomsCount)} quá tải · ${number.format(inactiveRoomsCount)} bảo trì/ngưng`}
          icon={<DoorOpen className="size-5" />}
          tone={overloadedRoomsCount > 0 ? "red" : "cyan"}
        />
        <MetricCard
          label="Bác sĩ đang làm việc"
          value={`${number.format(onDutyDoctorsCount)} / ${number.format(workingDoctors.length)}`}
          detail={`${number.format(examiningDoctorsCount)} bác sĩ đang khám`}
          icon={<UsersRound className="size-5" />}
          tone="blue"
        />
        <MetricCard
          label="Lịch chưa xác nhận"
          value={number.format(unconfirmedTotal)}
          detail={`${number.format(summary.pendingCount)} chờ duyệt · ${number.format(summary.unconfirmedCount)} chưa xác nhận`}
          icon={<AlertCircle className="size-5" />}
          tone={unconfirmedTotal > 0 ? "amber" : "green"}
        />
        <MetricCard
          label="Cảnh báo vận hành"
          value={number.format(warnings.length)}
          detail={
            warnings.length > 0
              ? `${number.format(highWarningCount)} cảnh báo ưu tiên cao`
              : "Vận hành tiếp nhận ổn định"
          }
          icon={<AlertTriangle className="size-5" />}
          tone={highWarningCount > 0 ? "red" : warnings.length > 0 ? "amber" : "green"}
        />
      </MetricGrid>

      <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <PortalSection
          title="Cảnh báo tiếp nhận & điều phối"
          description={`Tự động phát hiện chờ lâu (≥ ${overview.longWaitThresholdMinutes} phút), lịch chưa xác nhận và phòng quá tải (≥ ${overview.roomOverloadWaitingThreshold} chờ).`}
          action={
            warnings.length > 0 ? (
              <StatusPill tone={highWarningCount > 0 ? "red" : "amber"}>
                {warnings.length} cảnh báo
              </StatusPill>
            ) : (
              <StatusPill tone="green">Ổn định</StatusPill>
            )
          }
        >
          {warnings.length > 0 ? (
            <ul className="divide-y">
              {warnings.map((warning, index) => (
                <li
                  key={`${warning.type}-${index}`}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill
                        tone={
                          warning.severity === "high"
                            ? "red"
                            : warning.severity === "medium"
                              ? "amber"
                              : "blue"
                        }
                      >
                        {warning.severity === "high"
                          ? "Ưu tiên cao"
                          : warning.severity === "medium"
                            ? "Cần xử lý"
                            : "Theo dõi"}
                      </StatusPill>
                      <span className="text-sm font-semibold text-[#173b57]">{warning.title}</span>
                    </div>
                    <p className="text-sm text-muted-foreground">{warning.message}</p>
                  </div>
                  {warning.targetTab ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="shrink-0"
                      onClick={() => onWarningAction(warning)}
                    >
                      Kiểm tra
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex items-center gap-3 px-5 py-8 text-sm text-muted-foreground">
              <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
              <span>Không phát hiện bệnh nhân chờ lâu, lịch chưa xác nhận hoặc phòng quá tải trong ngày.</span>
            </div>
          )}
        </PortalSection>

        <PortalSection
          title="Tiến độ tiếp nhận trong ngày"
          description="Nhấn vào từng trạng thái để lọc nhanh danh sách bệnh nhân bên dưới."
        >
          <div className="space-y-4 p-5">
            <ReceptionPipelineBar summary={summary} />
            <div className="space-y-2.5 pt-1">
              <PipelineRow
                label="Chờ duyệt / Chưa xác nhận"
                count={unconfirmedTotal}
                total={summary.totalAppointments}
                dotClass="bg-amber-400"
                onClick={() => setQueueTab("UnconfirmedGroup")}
              />
              <PipelineRow
                label="Đã xác nhận · Chờ check-in"
                count={summary.approvedCount}
                total={summary.totalAppointments}
                dotClass="bg-sky-500"
                onClick={() => setQueueTab("Approved")}
              />
              <PipelineRow
                label="Đã check-in · Trong hàng chờ"
                count={summary.checkedInCount}
                total={summary.totalAppointments}
                dotClass="bg-blue-600"
                onClick={() => setQueueTab("CheckedIn")}
              />
              <PipelineRow
                label="Đang khám bệnh"
                count={summary.inProgressCount}
                total={summary.totalAppointments}
                dotClass="bg-violet-500"
                onClick={() => setQueueTab("InProgress")}
              />
              <PipelineRow
                label="Đã hoàn thành"
                count={summary.doneCount}
                total={summary.totalAppointments}
                dotClass="bg-emerald-500"
                onClick={() => setQueueTab("Done")}
              />
              <PipelineRow
                label="Đã hủy"
                count={summary.cancelledCount}
                total={summary.totalAppointments}
                dotClass="bg-slate-400"
                onClick={() => setQueueTab("Cancelled")}
              />
            </div>
          </div>
        </PortalSection>
      </div>

      <div id="reception-queue-section">
        <PortalSection
          title="Hàng chờ và tình trạng tiếp nhận bệnh nhân"
          description={`Hiển thị ${number.format(filteredAppointments.length)} / ${number.format(appointments.length)} lượt trong ngày ${overview.date}.`}
          action={
            queueTab !== "All" || search || roomFilterUuid !== "all" ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setQueueTab("All");
                  setSearch("");
                  setRoomFilterUuid("all");
                }}
              >
                Đặt lại bộ lọc
              </Button>
            ) : undefined
          }
        >
          <div className="space-y-3 border-b bg-[#fbfdfe] p-4">
            <div className="flex flex-wrap gap-2">
              {queueTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setQueueTab(tab.key)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                    queueTab === tab.key
                      ? "border-primary bg-primary text-white"
                      : "border-slate-200 bg-white text-[#173b57] hover:bg-slate-50",
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[11px]",
                      queueTab === tab.key ? "bg-white/20 text-white" : "bg-slate-100 text-muted-foreground",
                    )}
                  >
                    {number.format(tab.count)}
                  </span>
                </button>
              ))}
              {summary.longWaitCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setQueueTab("LongWait")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                    queueTab === "LongWait"
                      ? "border-red-600 bg-red-600 text-white"
                      : "border-red-200 bg-red-50 text-red-700 hover:bg-red-100",
                  )}
                >
                  <span>Chờ lâu</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[11px]",
                      queueTab === "LongWait" ? "bg-white/20 text-white" : "bg-red-100 text-red-700",
                    )}
                  >
                    {number.format(summary.longWaitCount)}
                  </span>
                </button>
              ) : null}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <label className="relative min-w-0 flex-1">
                <span className="sr-only">Tìm kiếm bệnh nhân</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Tìm theo tên bệnh nhân, mã lịch, mã BHYT, SĐT, phòng hoặc bác sĩ..."
                  className="h-9 bg-white pl-9"
                />
              </label>
              <label className="sm:w-56">
                <span className="sr-only">Lọc theo phòng</span>
                <select
                  aria-label="Lọc theo phòng khám"
                  value={roomFilterUuid}
                  onChange={(event) => setRoomFilterUuid(event.target.value)}
                  className="h-9 w-full rounded-md border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                >
                  <option value="all">Tất cả phòng khám</option>
                  {rooms.map((room) => (
                    <option key={room.uuid} value={room.uuid}>
                      {room.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {appointmentRows.length > 0 ? (
            <>
              <PortalTable
                caption="Danh sách tiếp nhận và hàng chờ trong ngày"
                columns={[
                  "Bệnh nhân",
                  "Giờ hẹn / Ca",
                  "Nội dung khám",
                  "Phòng & Bác sĩ",
                  "Thời gian chờ",
                  "Trạng thái",
                  "Thao tác",
                ]}
                rows={appointmentRows}
              />
              <PortalPagination
                page={safePage}
                pageSize={pageSize}
                totalItems={filteredAppointments.length}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                alwaysVisible
              />
            </>
          ) : (
            <p className="p-8 text-center text-sm text-muted-foreground">
              Không có lượt tiếp nhận nào phù hợp với bộ lọc hiện tại.
            </p>
          )}
        </PortalSection>
      </div>

      <div id="reception-rooms-section" className="grid gap-6 xl:grid-cols-2">
        <PortalSection
          title="Tình trạng phòng khám"
          description={`${number.format(activeRoomsCount)} phòng hoạt động · ${number.format(overloadedRoomsCount)} phòng quá tải`}
          action={
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", "Tất cả"],
                  ["overloaded", "Quá tải"],
                  ["active", "Hoạt động"],
                  ["inactive", "Bảo trì / Ngưng"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRoomFilter(key)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                    roomFilter === key
                      ? "border-primary bg-primary text-white"
                      : "border-slate-200 bg-white text-muted-foreground hover:bg-slate-50",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          }
        >
          {visibleRooms.length > 0 ? (
            <div className="divide-y">
              {visibleRooms.map((room) => (
                <RoomStatusRow
                  key={room.uuid}
                  room={room}
                  overloadThreshold={overview.roomOverloadWaitingThreshold}
                />
              ))}
            </div>
          ) : (
            <p className="p-8 text-center text-sm text-muted-foreground">
              Không có phòng khám nào phù hợp với bộ lọc.
            </p>
          )}
        </PortalSection>

        <PortalSection
          title="Bác sĩ đang làm việc"
          description={`${number.format(onDutyDoctorsCount)} bác sĩ đang trong ca trực · ${number.format(workingDoctors.length)} bác sĩ có lịch trong ngày`}
          action={
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", "Tất cả"],
                  ["on_duty", "Đang trực"],
                  ["examining", "Đang khám"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDoctorFilter(key)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                    doctorFilter === key
                      ? "border-primary bg-primary text-white"
                      : "border-slate-200 bg-white text-muted-foreground hover:bg-slate-50",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          }
        >
          {visibleDoctors.length > 0 ? (
            <div className="divide-y">
              {visibleDoctors.map((doctor) => (
                <DoctorStatusRow key={doctor.doctorUuid} doctor={doctor} />
              ))}
            </div>
          ) : (
            <p className="p-8 text-center text-sm text-muted-foreground">
              Chưa có bác sĩ được phân ca làm việc phù hợp.
            </p>
          )}
        </PortalSection>
      </div>
    </>
  );
}

function ReceptionPipelineBar({ summary }: { summary: ReceptionOverview["summary"] }) {
  const total = summary.totalAppointments;
  if (total <= 0) {
    return <div className="h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true" />;
  }

  const segments = [
    { key: "unconfirmed", count: summary.pendingCount + summary.unconfirmedCount, color: "bg-amber-400" },
    { key: "approved", count: summary.approvedCount, color: "bg-sky-500" },
    { key: "checkedIn", count: summary.checkedInCount, color: "bg-blue-600" },
    { key: "inProgress", count: summary.inProgressCount, color: "bg-violet-500" },
    { key: "done", count: summary.doneCount, color: "bg-emerald-500" },
    { key: "cancelled", count: summary.cancelledCount, color: "bg-slate-300" },
  ];

  return (
    <div className="flex h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
      {segments.map((segment) =>
        segment.count > 0 ? (
          <div
            key={segment.key}
            className={segment.color}
            style={{ width: `${(segment.count / total) * 100}%` }}
          />
        ) : null,
      )}
    </div>
  );
}

function PipelineRow({
  label,
  count,
  total,
  dotClass,
  onClick,
}: {
  label: string;
  count: number;
  total: number;
  dotClass: string;
  onClick: () => void;
}) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-slate-50"
    >
      <span className="flex items-center gap-2 text-foreground">
        <span className={cn("size-2.5 rounded-full", dotClass)} aria-hidden="true" />
        {label}
      </span>
      <span className="tabular-nums font-semibold text-[#173b57]">
        {number.format(count)} <span className="font-normal text-muted-foreground">({pct}%)</span>
      </span>
    </button>
  );
}

function RoomStatusRow({
  room,
  overloadThreshold,
}: {
  room: ReceptionRoomStatusItem;
  overloadThreshold: number;
}) {
  const roomStateMeta: Record<
    ReceptionRoomStatusItem["status"],
    { label: string; tone: "green" | "blue" | "amber" | "red" }
  > = {
    Available: { label: "Sẵn sàng", tone: "green" },
    Occupied: { label: "Đang sử dụng", tone: "blue" },
    Maintenance: { label: "Bảo trì", tone: "amber" },
    Disabled: { label: "Ngưng hoạt động", tone: "red" },
  };
  const loadMeta: Record<
    ReceptionRoomStatusItem["loadStatus"],
    { label: string; tone: "green" | "amber" | "red" | "neutral" }
  > = {
    Normal: { label: "Ổn định", tone: "green" },
    Busy: { label: "Đông", tone: "amber" },
    Overloaded: { label: "Quá tải", tone: "red" },
    Inactive: { label: "Tạm ngưng", tone: "neutral" },
  };

  const stateBadge = roomStateMeta[room.status];
  const loadBadge = loadMeta[room.loadStatus];
  const loadPercent = overloadThreshold > 0 ? Math.min(100, Math.round((room.waitingCount / overloadThreshold) * 100)) : 0;

  return (
    <div className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BedDouble className="size-4 shrink-0 text-primary" />
            <p className="font-semibold text-[#173b57]">{room.name}</p>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {room.scheduledDoctors.length > 0
              ? room.scheduledDoctors
                  .map(
                    (doc) =>
                      `${doc.doctorName} (${doc.shiftLabel}${doc.isOnDutyNow ? " · Đang trực" : ""})`,
                  )
                  .join(" · ")
              : "Chưa xếp lịch bác sĩ trong ngày"}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <StatusPill tone={stateBadge.tone}>{stateBadge.label}</StatusPill>
          <StatusPill tone={loadBadge.tone}>{loadBadge.label}</StatusPill>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              room.loadStatus === "Overloaded"
                ? "bg-red-500"
                : room.loadStatus === "Busy"
                  ? "bg-amber-400"
                  : "bg-emerald-500",
            )}
            style={{ width: `${loadPercent}%` }}
          />
        </div>
        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span>
            <strong className="text-[#173b57]">{number.format(room.waitingCount)}</strong> chờ khám
          </span>
          <span>
            <strong className="text-violet-700">{number.format(room.inProgressCount)}</strong> đang khám
          </span>
          <span>
            <strong className="text-emerald-700">{number.format(room.doneCount)}</strong> hoàn thành
          </span>
        </div>
      </div>
    </div>
  );
}

function DoctorStatusRow({ doctor }: { doctor: ReceptionWorkingDoctor }) {
  const workMeta: Record<
    ReceptionWorkingDoctor["workState"],
    { label: string; tone: "purple" | "green" | "blue" }
  > = {
    Examining: { label: "Đang khám", tone: "purple" },
    Ready: { label: "Đang trực · Sẵn sàng", tone: "green" },
    Scheduled: { label: "Có lịch hôm nay", tone: "blue" },
  };
  const badge = workMeta[doctor.workState];

  return (
    <div className="flex flex-col gap-2.5 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-[#173b57]">{doctor.doctorName}</p>
          <StatusPill tone={badge.tone}>{badge.label}</StatusPill>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {doctor.departmentDisplay || doctor.specialty || "Bác sĩ khám bệnh"}
          {doctor.currentRoomName ? ` · ${doctor.currentRoomName}` : ""}
        </p>
        {doctor.shiftLabels.length > 0 ? (
          <p className="mt-1 text-xs text-primary">Ca trực: {doctor.shiftLabels.join(", ")}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-3 text-xs text-muted-foreground sm:text-right">
        <span>
          <strong className="text-[#173b57]">{number.format(doctor.waitingCount)}</strong> chờ
        </span>
        <span>
          <strong className="text-violet-700">{number.format(doctor.inProgressCount)}</strong> đang khám
        </span>
        <span>
          <strong className="text-emerald-700">{number.format(doctor.doneCount)}</strong> xong
        </span>
      </div>
    </div>
  );
}

function WaitBadge({ item }: { item: ReceptionOverviewAppointment }) {
  if (item.status === "CheckedIn") {
    return (
      <StatusPill tone={item.isLongWait ? "red" : "blue"}>
        {item.waitMinutes > 0 ? `Chờ ${item.waitMinutes} phút` : "Vừa check-in"}
      </StatusPill>
    );
  }
  if (item.status === "Approved" && item.waitMinutes > 0) {
    return (
      <StatusPill tone={item.isLongWait ? "amber" : "neutral"}>
        Trễ {item.waitMinutes} phút
      </StatusPill>
    );
  }
  return <span className="text-xs text-muted-foreground">—</span>;
}

function AppointmentStatusBadge({ status }: { status: ReceptionAppointmentStatus }) {
  const { label, tone } = getStatusPillProps(status);
  return <StatusPill tone={tone}>{label}</StatusPill>;
}

function getAppointmentTypeLabel(type: ReceptionOverviewAppointment["type"]) {
  if (type === "Doctor") return "Khám theo bác sĩ";
  if (type === "Service") return "Khám dịch vụ";
  return "Khám tại bệnh viện";
}

function getErrorMessage(error: unknown, fallback: string) {
  if (isAxiosError(error) && typeof error.response?.data?.message === "string") {
    return error.response.data.message;
  }
  return error instanceof Error ? error.message : fallback;
}

function PaymentDispensingScreen() {
  return (
    <ApiImplementationRequired
      title="Thanh toán và cấp thuốc"
      description="Chưa có API dành cho lễ tân để lấy hàng chờ thanh toán và cấp thuốc."
    />
  );
}

function StaffReviewsScreen() {
  return <HospitalReviewsManagementScreen />;
}
