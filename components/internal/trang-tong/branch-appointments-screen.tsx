"use client";

import { useEffect, useState } from "react";
import { isAxiosError } from "axios";
import { CalendarCheck, Check, Eye, Search, X } from "lucide-react";

import { ErrorState, LoadingState } from "@/components/shared/data-state";
import { useToast } from "@/components/toast/toast-context";
import {
  INTERNAL_PAGE_SIZE,
  PortalPageHeader,
  PortalPagination,
  PortalSection,
  PortalTable,
  MetricCard,
  MetricGrid,
  StatusPill,
} from "@/components/internal/portal-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  branchAppointmentService,
  type BranchAppointment,
} from "@/lib/services/hospital/BranchAppointmentService";
import { hospitalService } from "@/lib/services/hospital/HospitalService";
import { insuranceService } from "@/lib/services/insurance/InsuranceService";
import type { BookingType } from "@/types/appointments";
import { AppointmentStatus, Gender, type Hospital } from "@/types/models";
import type { InsuranceIdentity } from "@/types/insurance";

type ScreenState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "success"; hospital: Hospital; appointments: BranchAppointment[]; canUpdate: boolean };

type Filters = {
  search: string;
  fromDate: string;
  toDate: string;
  status: AppointmentStatus | "all";
  type: BookingType | "walk-in" | "all";
};

const emptyFilters: Filters = { search: "", fromDate: "", toDate: "", status: "all", type: "all" };
const bookingTypeLabels: Record<BookingType, string> = { hospital: "Cơ sở y tế", doctor: "Bác sĩ", "medical-service": "Dịch vụ" };

const statusLabels: Record<AppointmentStatus, string> = {
  [AppointmentStatus.Pending]: "Chờ duyệt",
  [AppointmentStatus.Approved]: "Đã duyệt",
  [AppointmentStatus.Unconfirmed]: "Không xác nhận",
  [AppointmentStatus.CheckedIn]: "Đang khám",
  [AppointmentStatus.InProgress]: "Đang khám bệnh",
  [AppointmentStatus.Done]: "Hoàn thành",
  [AppointmentStatus.Cancelled]: "Đã hủy",
};

const serviceStatusLabels: Record<string, string> = {
  InProgress: "Đang thực hiện",
  Completed: "Hoàn thành",
};

const genderLabels: Record<Gender, string> = {
  [Gender.Other]: "Khác",
  [Gender.Male]: "Nam",
  [Gender.Female]: "Nữ",
};

const vietnamDateTime = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Ho_Chi_Minh",
});
export function BranchAppointmentsScreen() {
  const { success, error: showError } = useToast();
  const [attempt, setAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [draftFilters, setDraftFilters] = useState<Filters>(emptyFilters);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);
  const [message, setMessage] = useState("");
  const [viewedAppointment, setViewedAppointment] = useState<BranchAppointment | null>(null);
  const [insurance, setInsurance] = useState<InsuranceIdentity | null>(null);
  const [insuranceLoading, setInsuranceLoading] = useState(false);
  const [insuranceError, setInsuranceError] = useState("");
  const [state, setState] = useState<ScreenState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const query = {
      search: filters.search.trim() || undefined,
      status: filters.status === "all" ? undefined : filters.status,
      type: filters.type === "all" ? undefined : filters.type,
      from: filters.fromDate || undefined,
      to: filters.toDate || undefined,
      page: 1,
      pageSize: 100,
    };

    hospitalService.getBranchProfile(controller.signal).then(async ({ data: hospital }) => {
      const firstPage = await branchAppointmentService.getAll(hospital.uuid, query, controller.signal);
      const remainingPages = await Promise.all(
        Array.from({ length: Math.max(firstPage.data.TotalPages - 1, 0) }, (_, index) =>
          branchAppointmentService.getAll(hospital.uuid, { ...query, page: index + 2 }, controller.signal)),
      );
      if (!active) return;
      setState({
        status: "success",
        hospital,
        appointments: [...firstPage.data.Items, ...remainingPages.flatMap((item) => item.data.Items)],
        canUpdate: firstPage.data.canUpdate,
      });
    }).catch((error: unknown) => {
      if (active) setState({ status: "error", message: getError(error, "Không thể tải lịch hẹn chi nhánh. Vui lòng thử lại.") });
    });
    return () => { active = false; controller.abort(); };
  }, [attempt, filters]);

  if (state.status === "loading") return <LoadingState label="Đang tải lịch hẹn chi nhánh" />;
  if (state.status === "error") {
    return <ErrorState message={state.message} onRetry={() => { setState({ status: "loading" }); setAttempt((value) => value + 1); }} />;
  }

  const { hospital, appointments, canUpdate } = state;
  const totalPages = Math.max(1, Math.ceil(appointments.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedAppointments = appointments.slice((safePage - 1) * pageSize, safePage * pageSize);

  function updateLocal(updated: BranchAppointment) {
    setState((current) => current.status === "success"
      ? { ...current, appointments: current.appointments.map((item) => item.uuid === updated.uuid ? updated : item) }
      : current);
  }

  async function moderateAppointment(appointment: BranchAppointment, approve: boolean) {
    if (isSaving || !canUpdate) return;
    setIsSaving(true);
    try {
      const response = await branchAppointmentService.updateStatus(hospital.uuid, appointment.uuid,
        approve ? AppointmentStatus.Approved : AppointmentStatus.Unconfirmed);
      updateLocal(response.data);
      setAttempt((value) => value + 1);
      success(`Đã ${approve ? "duyệt" : "từ chối"} lịch hẹn của ${appointment.patientName}.`);
    } catch (error) {
      showError("Không thể cập nhật lịch hẹn", getError(error, "Vui lòng thử lại."));
    } finally { setIsSaving(false); }
  }

  async function cancelAppointment(appointment: BranchAppointment) {
    if (isSaving || !canUpdate || ![AppointmentStatus.Pending, AppointmentStatus.Approved].includes(appointment.status)) return;
    setIsSaving(true);
    try {
      const response = await branchAppointmentService.updateStatus(
        hospital.uuid,
        appointment.uuid,
        AppointmentStatus.Cancelled,
      );
      updateLocal(response.data);
      setViewedAppointment(response.data);
      success(`Đã hủy lịch hẹn của ${appointment.patientName}.`);
    } catch (error) {
      showError("Không thể hủy lịch hẹn", getError(error, "Vui lòng thử lại."));
    } finally {
      setIsSaving(false);
    }
  }

  function viewAppointment(appointment: BranchAppointment) {
    setViewedAppointment(appointment);
    setInsurance(null);
    setInsuranceError("");
    const code = appointment.medicalCode.trim();
    if (!/^(?:[A-Z]{2}[1-5]\d{12}|\d{10})$/.test(code)) return;
    setInsuranceLoading(true);
    void insuranceService.validate(code)
      .then(setInsurance)
      .catch((error: unknown) => setInsuranceError(getError(error, "Không thể tra cứu thông tin bảo hiểm y tế.")))
      .finally(() => setInsuranceLoading(false));
  }

  const rows = paginatedAppointments.map((appointment) => [
    vietnamDateTime.format(appointment.appointmentDate),
    appointment.patientName,
    genderLabels[appointment.gender as Gender] ?? appointment.gender,
    <div key="services">
      {appointment.services.length
        ? <p>{appointment.services.map((service) => service.name).join(", ")}</p>
        : <p>{appointment.isWalkIn ? "Khách vãng lai" : appointment.targetName || bookingTypeLabels[appointment.type]}</p>}
    </div>,
    appointment.doctorName || "Chưa phân bác sĩ",
    appointment.roomName || "Chưa phân phòng",
    <AppointmentStatusPill key="status" status={appointment.status} />,
    <div key="actions" className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" disabled={isSaving} onClick={() => viewAppointment(appointment)}><Eye />Chi tiết</Button>
      {canUpdate && appointment.status === AppointmentStatus.Pending ? (
        <>
          <Button type="button" size="sm" disabled={isSaving} onClick={() => void moderateAppointment(appointment, true)}><Check />Duyệt</Button>
          <Button type="button" size="sm" variant="outline" disabled={isSaving} onClick={() => void moderateAppointment(appointment, false)}><X />Từ chối</Button>
        </>
      ) : null}
    </div>,
  ]);

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Tiếp nhận lịch hẹn"
        title="Lịch hẹn chi nhánh"
        description={`Quản lý lịch hẹn và các dịch vụ khám tại ${hospital.name}.`}
      />

      {message ? <p role={message.startsWith("Không thể") ? "alert" : "status"} className={`border px-4 py-3 text-sm ${message.startsWith("Không thể") ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>{message}</p> : null}

      <MetricGrid>
        <MetricCard label="Tổng lịch hẹn" value={String(appointments.length)} detail="Theo điều kiện lọc hiện tại" icon={<CalendarCheck className="size-5" />} />
        <MetricCard label="Chờ duyệt" value={String(appointments.filter((item) => item.status === AppointmentStatus.Pending).length)} detail="Cần tiếp nhận" icon={<CalendarCheck className="size-5" />} tone="amber" />
        <MetricCard label="Đã duyệt" value={String(appointments.filter((item) => item.status === AppointmentStatus.Approved).length)} detail="Sẵn sàng phục vụ" icon={<Check className="size-5" />} tone="blue" />
        <MetricCard label="Đã thanh toán" value={String(appointments.filter((item) => item.isPaid).length)} detail="Đã hoàn tất tiền đặt cọc" icon={<Check className="size-5" />} tone="green" />
      </MetricGrid>

      <Dialog open={Boolean(viewedAppointment)} onOpenChange={(open) => { if (!open && !isSaving) setViewedAppointment(null); }}>
        {viewedAppointment ? (
          <DialogContent className="max-h-[calc(100vh-3rem)] max-w-6xl">
            <DialogHeader>
              <DialogTitle className="text-[#173b57]">Chi tiết lịch hẹn</DialogTitle>
            </DialogHeader>
            <div className="grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.35fr)]">
              <div className="space-y-7">
                <section>
                  <h3 className="mb-4 text-lg font-semibold text-[#173b57]">Thông tin phiếu khám</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Detail label="Bệnh nhân" value={viewedAppointment.patientName} />
                    <Detail label="Số điện thoại" value={viewedAppointment.patientPhone || "Chưa có"} />
                    <Detail label="Giới tính" value={genderLabels[viewedAppointment.gender as Gender] ?? viewedAppointment.gender} />
                    <Detail label="Ngày sinh" value={viewedAppointment.patientBirthdate ? vietnamDateTime.format(viewedAppointment.patientBirthdate).split(",")[0] : "Chưa có"} />
                    <Detail label="Ngày giờ" value={vietnamDateTime.format(viewedAppointment.appointmentDate)} />
                    <Detail label="Trạng thái" value={<AppointmentStatusPill status={viewedAppointment.status} />} />
                    <Detail label="Bác sĩ" value={viewedAppointment.doctorName || "Chưa phân bác sĩ"} />
                    <Detail label="Phòng" value={viewedAppointment.roomName || "Chưa phân phòng"} />
                  </div>
                  <div className="mt-5 border-t pt-4">
                    <Detail label="Mô tả" value={viewedAppointment.note || "Không có mô tả."} />
                  </div>
                </section>

                <section className="border-t pt-6">
                  <h3 className="mb-4 text-lg font-semibold text-[#173b57]">Thông tin bảo hiểm y tế</h3>
                  {insuranceLoading ? <p className="text-sm text-muted-foreground">Đang tra cứu thông tin bảo hiểm y tế...</p> : null}
                  {insuranceError ? <p role="alert" className="text-sm text-amber-700">{insuranceError}</p> : null}
                  {!insuranceLoading && !insuranceError && insurance ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Detail label="Mã BHYT" value={viewedAppointment.medicalCode} />
                      <Detail label="Mã thẻ" value={insurance.medical.insuranceCardCode} />
                      <Detail label="Mã tham chiếu" value={insurance.medical.refCode} />
                      <Detail label="Người tham gia" value={insurance.patient.name} />
                      <Detail label="Thời hạn" value={`${insurance.medical.validFrom} - ${insurance.medical.validTo}`} />
                      <Detail label="CCCD" value={insurance.patient.identityCardCode} />
                      <Detail label="Địa chỉ" value={insurance.patient.address} />
                    </div>
                  ) : null}
                  {!insuranceLoading && !insuranceError && !insurance ? (
                    <p className="text-sm text-muted-foreground">
                      {viewedAppointment.medicalCode ? "Chưa có thông tin bảo hiểm hợp lệ." : "Lịch hẹn không sử dụng bảo hiểm y tế."}
                    </p>
                  ) : null}
                </section>
              </div>

              <section className="flex min-h-0 flex-col border-l pl-0 lg:h-[calc(100vh-12rem)] lg:pl-8">
                <div className="min-h-0 flex-1 overflow-y-auto lg:pr-2">
                  <h3 className="mb-4 text-lg font-semibold text-[#173b57]">Dịch vụ khám</h3>
                  {viewedAppointment.services.length ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[38rem] text-left text-sm">
                      <thead className="border-b text-xs text-muted-foreground">
                        <tr>
                          <th className="px-2 py-3 font-medium">Tên</th>
                          <th className="px-2 py-3 font-medium">Mô tả</th>
                          <th className="px-2 py-3 font-medium">Giá</th>
                          <th className="px-2 py-3 font-medium">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody>
                        {viewedAppointment.services.map((service) => (
                          <tr key={service.uuid} className="border-b last:border-b-0">
                            <td className="px-2 py-4 align-top font-medium text-[#173b57]">{service.name}</td>
                            <td className="max-w-xs px-2 py-4 align-top text-muted-foreground">{service.description || "—"}</td>
                            <td className="whitespace-nowrap px-2 py-4 align-top">{formatCurrency(service.price)}</td>
                            <td className="whitespace-nowrap px-2 py-4 align-top">{serviceStatusLabels[service.status] ?? service.status}</td>
                          </tr>
                        ))}
                      </tbody>
                      </table>
                    </div>
                  ) : <p className="text-sm text-muted-foreground">Lịch hẹn chưa có dịch vụ khám.</p>}
                </div>
                <section className="mt-6 shrink-0 border-t pt-5">
                  <h3 className="mb-4 text-lg font-semibold text-[#173b57]">Thông tin hóa đơn</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Detail label="Tổng tiền" value={formatCurrency(viewedAppointment.totalPrice)} />
                    <Detail label="Đã trả" value={formatCurrency(viewedAppointment.paidAmount)} />
                  </div>
                </section>
              </section>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setViewedAppointment(null)} disabled={isSaving}>Đóng</Button>
              {canUpdate && [AppointmentStatus.Pending, AppointmentStatus.Approved].includes(viewedAppointment.status) ? (
                <Button type="button" variant="destructive" onClick={() => void cancelAppointment(viewedAppointment)} disabled={isSaving}>
                  {isSaving ? "Đang hủy..." : "Hủy lịch hẹn"}
                </Button>
              ) : null}
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>

      <PortalSection title="Danh sách lịch hẹn" description={`${appointments.length} lịch theo điều kiện lọc`}>
        <form
          className="flex flex-wrap items-center gap-3 border-b bg-[#fbfdfe] p-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (draftFilters.fromDate && draftFilters.toDate && draftFilters.fromDate > draftFilters.toDate) {
              setMessage("Không thể lọc: Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.");
              return;
            }
            setMessage("");
            setState({ status: "loading" });
            setPage(1);
            setFilters({ ...draftFilters });
          }}
        >
          <label className="relative min-w-56 flex-1"><span className="sr-only">Tìm bệnh nhân hoặc mã lịch</span><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={draftFilters.search} onChange={(event) => { const search = event.currentTarget.value; setDraftFilters((value) => ({ ...value, search })); }} placeholder="Tên hoặc mã lịch" className="h-10 pl-9" /></label>
            <select aria-label="Lọc trạng thái lịch hẹn" value={draftFilters.status} onChange={(event) => { const status = event.currentTarget.value as Filters["status"]; setDraftFilters((value) => ({ ...value, status })); }} className="h-10 w-full rounded-md border bg-white px-3 text-sm sm:w-48">
              <option value="all">Mọi trạng thái</option>
              {Object.values(AppointmentStatus).map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
            </select>
            <select aria-label="Lọc loại lịch hẹn" value={draftFilters.type} onChange={(event) => setDraftFilters({ ...draftFilters, type: event.currentTarget.value as Filters["type"] })} className="h-10 w-full rounded-md border bg-white px-3 text-sm sm:w-44">
              <option value="all">Tất cả loại</option>
              <option value="walk-in">Khách vãng lai</option>
              {Object.entries(bookingTypeLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
            </select>
            <Input className="h-10 w-full sm:w-40" aria-label="Ngày bắt đầu" type="date" value={draftFilters.fromDate} onChange={(event) => { const fromDate = event.currentTarget.value; setDraftFilters((value) => ({ ...value, fromDate })); }} />
            <Input className="h-10 w-full sm:w-40" aria-label="Ngày kết thúc" type="date" value={draftFilters.toDate} onChange={(event) => { const toDate = event.currentTarget.value; setDraftFilters((value) => ({ ...value, toDate })); }} />
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="outline" className="h-10 px-4" onClick={() => { setMessage(""); setState({ status: "loading" }); setDraftFilters({ ...emptyFilters }); setFilters({ ...emptyFilters }); setPage(1); }}>Đặt lại</Button>
            <Button type="submit" className="h-10 px-4">Lọc</Button>
          </div>
        </form>
        {rows.length ? <PortalTable caption="Lịch hẹn thuộc chi nhánh" columns={["Ngày giờ", "Bệnh nhân", "Giới tính", "Các dịch vụ", "Bác sĩ", "Phòng", "Trạng thái", "Hành động"]} rows={rows} /> : <p className="p-8 text-center text-sm text-muted-foreground">Không có lịch hẹn phù hợp.</p>}
        <PortalPagination
          page={safePage}
          pageSize={pageSize}
          totalItems={appointments.length}
          onPageChange={setPage}
          onPageSizeChange={(value) => {
            setPageSize(value);
            setPage(1);
          }}
          alwaysVisible
        />
      </PortalSection>

    </div>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-1 break-words text-sm text-[#173b57]">{value}</div>
    </div>
  );
}

function formatCurrency(value: number | null | undefined) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value ?? 0 : 0);
}

function AppointmentStatusPill({ status }: { status: AppointmentStatus }) {
  const tone = status === AppointmentStatus.Pending ? "amber" : status === AppointmentStatus.Approved ? "blue" : status === AppointmentStatus.Done ? "green" : status === AppointmentStatus.Cancelled ? "red" : "neutral";
  return <StatusPill tone={tone}>{statusLabels[status]}</StatusPill>;
}

function getError(error: unknown, fallback: string) {
  if (isAxiosError<{ message?: string; errors?: Record<string, string[]> }>(error)) {
    const validationMessage = error.response?.data.errors && Object.values(error.response.data.errors).flat()[0];
    return validationMessage ?? error.response?.data.message ?? fallback;
  }
  return error instanceof Error ? error.message : fallback;
}
