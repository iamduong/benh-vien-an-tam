"use client";

import { useEffect, useState, type FormEvent } from "react";
import { isAxiosError } from "axios";
import { Check, Search, X } from "lucide-react";

import { ErrorState, LoadingState } from "@/components/shared/data-state";
import { useToast } from "@/components/toast/toast-context";
import {
  INTERNAL_PAGE_SIZE,
  PortalPageHeader,
  PortalPagination,
  PortalSection,
  PortalTable,
  StatusPill,
} from "@/components/internal/portal-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  branchAppointmentService,
  type BranchAppointment,
  type CreateBranchAppointmentRequest,
} from "@/lib/services/hospital/BranchAppointmentService";
import { hospitalService } from "@/lib/services/hospital/HospitalService";
import { toAppointmentIso } from "@/lib/booking/working-hours";
import type { BookingType } from "@/types/appointments";
import { AppointmentStatus, Gender, type Hospital } from "@/types/models";

type ScreenState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "success"; hospital: Hospital; appointments: BranchAppointment[]; canCreate: boolean; canUpdate: boolean };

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
  const [showForm, setShowForm] = useState(false);
  const [draftFilters, setDraftFilters] = useState<Filters>(emptyFilters);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(1);
  const [patientName, setPatientName] = useState("");
  const [patientPhone, setPatientPhone] = useState("");
  const [gender, setGender] = useState<Gender>(Gender.Other);
  const [appointmentDate, setAppointmentDate] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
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
        canCreate: firstPage.data.canCreate,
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

  const { hospital, appointments, canCreate, canUpdate } = state;
  const totalPages = Math.max(1, Math.ceil(appointments.length / INTERNAL_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedAppointments = appointments.slice((safePage - 1) * INTERNAL_PAGE_SIZE, safePage * INTERNAL_PAGE_SIZE);

  function updateLocal(updated: BranchAppointment) {
    setState((current) => current.status === "success"
      ? { ...current, appointments: current.appointments.map((item) => item.uuid === updated.uuid ? updated : item) }
      : current);
  }

  async function createAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving || !canCreate) return;
    setIsSaving(true);
    setMessage("");
    const [date, time] = appointmentDate.split("T");
    const request: CreateBranchAppointmentRequest = {
      patientName: patientName.trim(), patientPhone: patientPhone.trim() || undefined,
      gender, appointmentDate: toAppointmentIso(date, time), note: note.trim(),
    };
    try {
      const response = await branchAppointmentService.create(hospital.uuid, request);
      setAttempt((value) => value + 1);
      setMessage(`Đã tạo lịch cho ${response.data.patientName}.`);
      setShowForm(false);
      setPatientName(""); setPatientPhone(""); setGender(Gender.Other); setAppointmentDate(""); setNote("");
    } catch (error) {
      setMessage(getError(error, "Không thể tạo lịch hẹn. Vui lòng thử lại."));
    } finally { setIsSaving(false); }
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

  const rows = paginatedAppointments.map((appointment) => [
    vietnamDateTime.format(appointment.appointmentDate),
    appointment.patientName,
    genderLabels[appointment.gender as Gender] ?? appointment.gender,
    <div key="type"><p>{appointment.isWalkIn ? "Khách vãng lai" : bookingTypeLabels[appointment.type]}</p>{appointment.targetName ? <p className="text-xs text-muted-foreground">{appointment.targetName}</p> : null}</div>,
    appointment.doctorName || "Chưa phân bác sĩ",
    appointment.roomName || "Chưa phân phòng",
    <AppointmentStatusPill key="status" status={appointment.status} />,
    canUpdate && appointment.status === AppointmentStatus.Pending ? (
      <div key="actions" className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={isSaving} onClick={() => void moderateAppointment(appointment, true)}><Check />Duyệt</Button>
        <Button type="button" size="sm" variant="outline" disabled={isSaving} onClick={() => void moderateAppointment(appointment, false)}><X />Từ chối</Button>
      </div>
    ) : null,
  ]);

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Tiếp nhận lịch hẹn"
        title="Lịch hẹn chi nhánh"
        description={`Quản lý lịch hẹn tại ${hospital.name} và tạo lịch cho khách vãng lai.`}
        actions={canCreate ? <Button type="button" onClick={() => { setShowForm((value) => !value); setMessage(""); }}>{showForm ? "Đóng biểu mẫu" : "Thêm lịch hẹn"}</Button> : undefined}
      />

      {message ? <p role={message.startsWith("Không thể") ? "alert" : "status"} className={`border px-4 py-3 text-sm ${message.startsWith("Không thể") ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>{message}</p> : null}

      {showForm && canCreate ? (
        <PortalSection title="Tạo lịch khách vãng lai" description="Lịch được lưu không gắn tài khoản người bệnh và không tự phân bác sĩ hoặc phòng khám.">
          <form onSubmit={createAppointment} className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Họ tên khách" htmlFor="branch-appointment-patient"><Input id="branch-appointment-patient" value={patientName} onChange={(event) => setPatientName(event.currentTarget.value)} minLength={2} maxLength={100} required disabled={isSaving} /></Field>
            <Field label="Số điện thoại" htmlFor="branch-appointment-phone"><Input id="branch-appointment-phone" type="tel" value={patientPhone} onChange={(event) => setPatientPhone(event.currentTarget.value)} maxLength={20} disabled={isSaving} /></Field>
            <Field label="Giới tính" htmlFor="branch-appointment-gender"><GenderSelect id="branch-appointment-gender" value={gender} onChange={setGender} disabled={isSaving} /></Field>
            <Field label="Ngày và giờ" htmlFor="branch-appointment-date"><Input id="branch-appointment-date" type="datetime-local" value={appointmentDate} onChange={(event) => setAppointmentDate(event.currentTarget.value)} required disabled={isSaving} /></Field>
            <div className="space-y-2 sm:col-span-2"><Label htmlFor="branch-appointment-note">Ghi chú</Label><Textarea id="branch-appointment-note" value={note} onChange={(event) => setNote(event.currentTarget.value)} maxLength={1000} rows={3} disabled={isSaving} /></div>
            <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={isSaving}>{isSaving ? "Đang tạo..." : "Tạo lịch"}</Button><Button type="button" variant="outline" disabled={isSaving} onClick={() => setShowForm(false)}>Hủy</Button></div>
          </form>
        </PortalSection>
      ) : null}

      <PortalSection title="Danh sách lịch hẹn" description={`${appointments.length} lịch theo điều kiện lọc`}>
        <form
          className="space-y-3 border-b bg-[#fbfdfe] p-4"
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
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
            <label className="relative xl:col-span-2"><span className="sr-only">Tìm bệnh nhân hoặc mã lịch</span><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={draftFilters.search} onChange={(event) => { const search = event.currentTarget.value; setDraftFilters((value) => ({ ...value, search })); }} placeholder="Tên hoặc mã lịch" className="pl-9" /></label>
            <select aria-label="Lọc trạng thái lịch hẹn" value={draftFilters.status} onChange={(event) => { const status = event.currentTarget.value as Filters["status"]; setDraftFilters((value) => ({ ...value, status })); }} className="h-10 rounded-md border bg-white px-3 text-sm">
              <option value="all">Mọi trạng thái</option>
              {Object.values(AppointmentStatus).map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
            </select>
            <select aria-label="Lọc loại lịch hẹn" value={draftFilters.type} onChange={(event) => setDraftFilters({ ...draftFilters, type: event.currentTarget.value as Filters["type"] })} className="h-10 rounded-md border bg-white px-3 text-sm">
              <option value="all">Tất cả loại lịch</option>
              <option value="walk-in">Khách vãng lai</option>
              {Object.entries(bookingTypeLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
            </select>
            <Input aria-label="Ngày bắt đầu" type="date" value={draftFilters.fromDate} onChange={(event) => { const fromDate = event.currentTarget.value; setDraftFilters((value) => ({ ...value, fromDate })); }} />
            <Input aria-label="Ngày kết thúc" type="date" value={draftFilters.toDate} onChange={(event) => { const toDate = event.currentTarget.value; setDraftFilters((value) => ({ ...value, toDate })); }} />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="outline" className="h-10" onClick={() => { setMessage(""); setState({ status: "loading" }); setDraftFilters({ ...emptyFilters }); setFilters({ ...emptyFilters }); setPage(1); }}>Đặt lại</Button>
            <Button type="submit" className="h-10">Lọc</Button>
          </div>
        </form>
        {rows.length ? <PortalTable caption="Lịch hẹn thuộc chi nhánh" columns={["Ngày giờ", "Bệnh nhân", "Giới tính", "Loại lịch", "Bác sĩ", "Phòng", "Trạng thái", "Hành động"]} rows={rows} /> : <p className="p-8 text-center text-sm text-muted-foreground">Không có lịch hẹn phù hợp.</p>}
        <PortalPagination page={safePage} totalItems={appointments.length} onPageChange={setPage} alwaysVisible />
      </PortalSection>

    </div>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return <div className="space-y-2"><Label htmlFor={htmlFor}>{label}</Label>{children}</div>;
}

function GenderSelect({ id, value, onChange, disabled }: { id: string; value: Gender; onChange: (value: Gender) => void; disabled: boolean }) {
  return <select id={id} value={value} onChange={(event) => onChange(event.currentTarget.value as Gender)} className="h-10 w-full rounded-md border bg-white px-3 text-sm" disabled={disabled}>{Object.values(Gender).map((item) => <option key={item} value={item}>{genderLabels[item]}</option>)}</select>;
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
