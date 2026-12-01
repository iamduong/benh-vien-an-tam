"use client";

import { useEffect, useState, type FormEvent } from "react";
import { isAxiosError } from "axios";
import { Check, LoaderCircle, Pencil, QrCode, Search } from "lucide-react";

import { ErrorState, LoadingState } from "@/components/shared/data-state";
import { QrScannerDialog } from "@/components/shared/qr-scanner-dialog";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  branchAppointmentService,
  type BranchAppointment,
  type CreateBranchAppointmentRequest,
  type UpdateBranchAppointmentRequest,
} from "@/lib/services/hospital/BranchAppointmentService";
import { hospitalService } from "@/lib/services/hospital/HospitalService";
import { InsuranceServiceError, insuranceService } from "@/lib/services/insurance/InsuranceService";
import { receptionService, type ReceptionRouting } from "@/lib/services/reception/ReceptionService";
import { getVietnamDateTimeParts, getVietnamToday, toAppointmentIso } from "@/lib/booking/working-hours";
import type { Availability } from "@/types/appointments";
import { AppointmentStatus, Gender, type Hospital } from "@/types/models";
import type { InsuranceIdentity } from "@/types/insurance";

type ScreenState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "success"; hospital: Hospital; appointments: BranchAppointment[] };

type Filters = {
  search: string;
  fromDate: string;
  toDate: string;
  status: AppointmentStatus | "all";
};

const emptyFilters: Filters = { search: "", fromDate: "", toDate: "", status: "all" };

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
});
const vietnamDate = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});
const maximumBirthdate = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

export function BranchAppointmentsScreen() {
  const { success, error: showError } = useToast();
  const [attempt, setAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [draftFilters, setDraftFilters] = useState<Filters>(emptyFilters);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<BranchAppointment | null>(null);
  const [patientName, setPatientName] = useState("");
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

  const { hospital, appointments } = state;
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
    if (isSaving) return;
    setIsSaving(true);
    setMessage("");
    const request: CreateBranchAppointmentRequest = {
      patientName: patientName.trim(), gender, appointmentDate: new Date(appointmentDate).toISOString(), note: note.trim(),
    };
    try {
      const response = await branchAppointmentService.create(hospital.uuid, request);
      setState((current) => current.status === "success"
        ? { ...current, appointments: [response.data, ...current.appointments] }
        : current);
      setMessage(`Đã tạo lịch cho ${response.data.patientName}.`);
      setShowForm(false);
      setPatientName(""); setGender(Gender.Other); setAppointmentDate(""); setNote("");
    } catch (error) {
      setMessage(getError(error, "Không thể tạo lịch hẹn. Vui lòng thử lại."));
    } finally { setIsSaving(false); }
  }

  async function approveAppointment(appointment: BranchAppointment) {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const response = await branchAppointmentService.updateStatus(hospital.uuid, appointment.uuid, AppointmentStatus.Approved);
      updateLocal(response.data);
      success(`Đã duyệt lịch hẹn của ${appointment.patientName}.`);
    } catch (error) {
      showError("Không thể duyệt lịch hẹn", getError(error, "Vui lòng thử lại."));
    } finally { setIsSaving(false); }
  }

  const rows = paginatedAppointments.map((appointment) => [
    vietnamDateTime.format(appointment.appointmentDate),
    appointment.patientName,
    genderLabels[appointment.gender as Gender] ?? appointment.gender,
    appointment.doctorName || "Chưa phân bác sĩ",
    appointment.roomName || "Chưa phân phòng",
    <AppointmentStatusPill key="status" status={appointment.status} />,
    <div key="actions" className="flex gap-2">
      {appointment.status === AppointmentStatus.Pending ? <Button type="button" size="sm" disabled={isSaving} onClick={() => void approveAppointment(appointment)}><Check />Duyệt</Button> : null}
      <Button type="button" size="sm" variant="outline" disabled={!canEditAppointment(appointment)} onClick={() => setEditing(appointment)}><Pencil />Sửa</Button>
    </div>,
  ]);

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Tiếp nhận lịch hẹn"
        title="Lịch hẹn chi nhánh"
        description={`Quản lý lịch hẹn tại ${hospital.name} và tạo lịch cho khách vãng lai.`}
        actions={<Button type="button" onClick={() => { setShowForm((value) => !value); setMessage(""); }}>{showForm ? "Đóng biểu mẫu" : "Thêm lịch hẹn"}</Button>}
      />

      {message ? <p role={message.startsWith("Không thể") ? "alert" : "status"} className={`border px-4 py-3 text-sm ${message.startsWith("Không thể") ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>{message}</p> : null}

      {showForm ? (
        <PortalSection title="Tạo lịch khách vãng lai" description="Lịch được lưu không gắn tài khoản người bệnh và không tự phân bác sĩ hoặc phòng khám.">
          <form onSubmit={createAppointment} className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Họ tên khách" htmlFor="branch-appointment-patient"><Input id="branch-appointment-patient" value={patientName} onChange={(event) => setPatientName(event.currentTarget.value)} minLength={2} maxLength={100} required disabled={isSaving} /></Field>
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
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <label className="relative xl:col-span-2"><span className="sr-only">Tìm bệnh nhân hoặc mã lịch</span><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={draftFilters.search} onChange={(event) => { const search = event.currentTarget.value; setDraftFilters((value) => ({ ...value, search })); }} placeholder="Tên hoặc mã lịch" className="pl-9" /></label>
            <select aria-label="Lọc trạng thái lịch hẹn" value={draftFilters.status} onChange={(event) => { const status = event.currentTarget.value as Filters["status"]; setDraftFilters((value) => ({ ...value, status })); }} className="h-10 rounded-md border bg-white px-3 text-sm">
              <option value="all">Mọi trạng thái</option>
              {Object.values(AppointmentStatus).map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
            </select>
            <Input aria-label="Ngày bắt đầu" type="date" value={draftFilters.fromDate} onChange={(event) => { const fromDate = event.currentTarget.value; setDraftFilters((value) => ({ ...value, fromDate })); }} />
            <Input aria-label="Ngày kết thúc" type="date" value={draftFilters.toDate} onChange={(event) => { const toDate = event.currentTarget.value; setDraftFilters((value) => ({ ...value, toDate })); }} />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="outline" className="h-10" onClick={() => { setMessage(""); setState({ status: "loading" }); setDraftFilters({ ...emptyFilters }); setFilters({ ...emptyFilters }); setPage(1); }}>Đặt lại</Button>
            <Button type="submit" className="h-10">Lọc</Button>
          </div>
        </form>
        {rows.length ? <PortalTable caption="Lịch hẹn thuộc chi nhánh" columns={["Ngày giờ", "Bệnh nhân", "Giới tính", "Bác sĩ", "Phòng", "Trạng thái", "Hành động"]} rows={rows} /> : <p className="p-8 text-center text-sm text-muted-foreground">Không có lịch hẹn phù hợp.</p>}
        <PortalPagination page={safePage} totalItems={appointments.length} onPageChange={setPage} alwaysVisible />
      </PortalSection>

      <EditAppointmentDialog key={editing?.uuid ?? "no-edit"} appointment={editing} open={Boolean(editing)} isSaving={isSaving} onOpenChange={(open) => { if (!open) setEditing(null); }} onSave={async (request) => {
        if (!editing) return;
        setIsSaving(true); setMessage("");
        try {
          const response = await branchAppointmentService.update(hospital.uuid, editing.uuid, request);
          updateLocal(response.data); setEditing(null); setMessage(`Đã cập nhật phiếu ${response.data.uuid}.`);
        } catch (error) { setMessage(getError(error, "Không thể cập nhật thông tin phiếu. Vui lòng thử lại.")); }
        finally { setIsSaving(false); }
      }} />
    </div>
  );
}

function EditAppointmentDialog({ appointment, open, isSaving, onOpenChange, onSave }: {
  appointment: BranchAppointment | null;
  open: boolean;
  isSaving: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (request: UpdateBranchAppointmentRequest) => Promise<void>;
}) {
  const initialDateTime = appointment ? getVietnamDateTimeParts(appointment.appointmentDate) : { date: "", time: "" };
  const [name, setName] = useState(appointment?.patientName ?? "");
  const [phone, setPhone] = useState(appointment?.patientPhone ?? "");
  const [gender, setGender] = useState<Gender>((appointment?.gender as Gender | undefined) ?? Gender.Other);
  const [birthdate, setBirthdate] = useState(appointment?.patientBirthdate?.toISOString().slice(0, 10) ?? "");
  const [note, setNote] = useState(appointment?.note ?? "");
  const [medicalCode, setMedicalCode] = useState(appointment && isInsurancePayload(appointment.medicalCode) ? appointment.medicalCode : "");
  const [insurance, setInsurance] = useState<InsuranceIdentity | null>(null);
  const [insuranceError, setInsuranceError] = useState("");
  const [isValidatingInsurance, setIsValidatingInsurance] = useState(Boolean(appointment && isInsurancePayload(appointment.medicalCode)));
  const [qrOpen, setQrOpen] = useState(false);
  const [date, setDate] = useState(initialDateTime.date);
  const [time, setTime] = useState("");
  const [availability, setAvailability] = useState<{ status: "loading" | "success" | "error"; data?: Availability; message?: string }>({ status: "loading" });
  const [routing, setRouting] = useState<ReceptionRouting | null>(null);
  const [routingLoading, setRoutingLoading] = useState(false);
  const [routingError, setRoutingError] = useState("");
  const [roomUuid, setRoomUuid] = useState(appointment?.roomUuid ?? "");

  useEffect(() => {
    if (!appointment || !date) return;
    const controller = new AbortController();
    branchAppointmentService.getAvailability(appointment.hospitalUuid, appointment.uuid, date, controller.signal)
      .then((response) => setAvailability({ status: "success", data: response.data }))
      .catch((error) => {
        if (!controller.signal.aborted) setAvailability({ status: "error", message: getError(error, "Không thể tải giờ khám khả dụng.") });
      });
    return () => controller.abort();
  }, [appointment, date]);

  useEffect(() => {
    if (!appointment || !isInsurancePayload(appointment.medicalCode)) return;
    const controller = new AbortController();
    insuranceService.validate(appointment.medicalCode, controller.signal)
      .then((result) => { setInsurance(result); setInsuranceError(""); })
      .catch((error) => {
        if (!controller.signal.aborted) setInsuranceError(error instanceof InsuranceServiceError ? error.message : "Không thể kiểm tra mã bảo hiểm y tế.");
      })
      .finally(() => { if (!controller.signal.aborted) setIsValidatingInsurance(false); });
    return () => controller.abort();
  }, [appointment]);

  async function selectTime(nextTime: string) {
    if (!appointment) return;
    setTime(nextTime); setRoomUuid(""); setRouting(null); setRoutingError("");
    if (appointment.status !== AppointmentStatus.Approved) return;
    setRoutingLoading(true);
    try {
      const result = await receptionService.getRouting(appointment.uuid, undefined, toAppointmentIso(date, nextTime));
      setRouting(result);
      setRoomUuid(result.recommendedRoomUuid ?? "");
    } catch (error) {
      setRoutingError(getError(error, "Không thể tải phòng khám phù hợp."));
    } finally { setRoutingLoading(false); }
  }

  async function handleInsuranceDetected(value: string) {
    setQrOpen(false); setIsValidatingInsurance(true); setInsuranceError("");
    try {
      const result = await insuranceService.validate(value.trim());
      setMedicalCode(value.trim()); setInsurance(result);
    } catch (error) {
      setInsuranceError(error instanceof InsuranceServiceError ? error.message : "Không thể kiểm tra mã bảo hiểm y tế.");
    } finally { setIsValidatingInsurance(false); }
  }

  if (!appointment) return null;
  const pending = appointment.status === AppointmentStatus.Pending;
  const availableSlots = availability.status === "success" ? availability.data?.slots.filter((slot) => slot.isAvailable) ?? [] : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader><DialogTitle>Sửa lịch hẹn</DialogTitle><DialogDescription className="break-all">Mã phiếu: {appointment.uuid}</DialogDescription></DialogHeader>
        <form className="mt-6 space-y-6" onSubmit={(event) => {
          event.preventDefault();
          const appointmentAt = toAppointmentIso(date, time);
          void onSave(pending
            ? { patientName: name.trim(), patientPhone: phone.trim(), patientBirthdate: new Date(`${birthdate}T00:00:00.000Z`).toISOString(), gender, medicalCode, note: note.trim(), appointmentDate: appointmentAt }
            : { appointmentDate: appointmentAt, roomUuid });
        }}>
          <section>
            <h3 className="mb-4 font-bold text-[#173b57]">Thông tin bệnh nhân</h3>
            {pending ? <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Họ và tên" htmlFor="edit-patient-name"><Input id="edit-patient-name" value={name} onChange={(event) => setName(event.currentTarget.value)} minLength={2} maxLength={100} required disabled={isSaving} /></Field>
              <Field label="Số điện thoại" htmlFor="edit-patient-phone"><Input id="edit-patient-phone" type="tel" value={phone} onChange={(event) => setPhone(event.currentTarget.value)} pattern="(?:\+84|0)[0-9]{9,10}" required disabled={isSaving} /></Field>
              <Field label="Giới tính" htmlFor="edit-patient-gender"><GenderSelect id="edit-patient-gender" value={gender} onChange={setGender} disabled={isSaving} /></Field>
              <Field label="Ngày sinh" htmlFor="edit-patient-birthdate"><Input id="edit-patient-birthdate" type="date" value={birthdate} onChange={(event) => setBirthdate(event.currentTarget.value)} max={maximumBirthdate} required disabled={isSaving} /></Field>
              <div className="space-y-2 sm:col-span-2">
                <Label>Mã bảo hiểm y tế</Label>
                <div className="flex gap-2"><Input value={insurance?.medical.insuranceCardCode ?? ""} readOnly placeholder="Chưa có thẻ bảo hiểm" className="bg-muted/50" /><Button type="button" variant="outline" disabled={isSaving || isValidatingInsurance} onClick={() => setQrOpen(true)}>{isValidatingInsurance ? <LoaderCircle className="animate-spin" /> : <QrCode />}Quét QR</Button></div>
                {insuranceError ? <p className="text-sm text-destructive">{insuranceError}</p> : null}
              </div>
              <div className="space-y-2 sm:col-span-2"><Label htmlFor="edit-patient-note">Ghi chú</Label><Textarea id="edit-patient-note" value={note} onChange={(event) => setNote(event.currentTarget.value)} maxLength={1000} rows={3} disabled={isSaving} /></div>
            </div> : <div className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
              <InlineDetail label="Họ và tên" value={appointment.patientName} />
              <InlineDetail label="Số điện thoại" value={appointment.patientPhone || "Chưa cập nhật"} />
              <InlineDetail label="Ngày sinh" value={appointment.patientBirthdate ? vietnamDate.format(appointment.patientBirthdate) : "Chưa cập nhật"} />
              <InlineDetail label="Giới tính" value={genderLabels[appointment.gender as Gender] ?? appointment.gender} />
              <InlineDetail label="Bác sĩ" value={appointment.doctorName || "Chưa phân bác sĩ"} />
            </div>}
          </section>

          <section className="border-t pt-5">
            <h3 className="mb-4 font-bold text-[#173b57]">{pending ? "Khung giờ khám" : "Thông tin điều chỉnh"}</h3>
            <Field label="Ngày khám" htmlFor="edit-appointment-date"><Input id="edit-appointment-date" type="date" min={getVietnamToday()} max={addDays(getVietnamToday(), 14)} value={date} onChange={(event) => { setDate(event.currentTarget.value); setTime(""); setAvailability({ status: "loading" }); setRouting(null); setRoutingError(""); setRoomUuid(""); }} required disabled={isSaving} /></Field>
            <div className="mt-4">
              <p className="text-sm font-medium">Giờ khám {availability.status === "success" ? <span className="font-normal text-muted-foreground">({availability.data?.workingHour})</span> : null}</p>
              {availability.status === "loading" ? <div className="mt-3"><LoadingState label="Đang tải giờ khám khả dụng" /></div> : null}
              {availability.status === "error" ? <p className="mt-2 text-sm text-destructive">{availability.message}</p> : null}
              {availability.status === "success" ? <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">{availableSlots.map((slot) => <Button key={slot.appointmentAt} type="button" variant={time === slot.time ? "default" : "outline"} onClick={() => void selectTime(slot.time)}>{slot.time}</Button>)}</div> : null}
              {availability.status === "success" && !availableSlots.length ? <p className="mt-2 text-sm text-muted-foreground">Không còn khung giờ khả dụng.</p> : null}
            </div>
            {!pending && time ? <div className="mt-4 space-y-2">
              <Label htmlFor="edit-room">Phòng khám</Label>
              {routingLoading ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Đang tìm phòng có bác sĩ phù hợp...</p> : <select id="edit-room" value={roomUuid} onChange={(event) => setRoomUuid(event.currentTarget.value)} className="h-10 w-full rounded-md border bg-white px-3 text-sm" required>
                <option value="">Chọn phòng khám</option>
                {routing?.rooms.map((room) => <option key={room.uuid} value={room.uuid} disabled={!room.canSelect}>{room.name} · {room.scheduledDoctorNames.join(", ") || room.unavailableReason}</option>)}
              </select>}
              {routing?.recommendation ? <p className="text-xs text-muted-foreground">{routing.recommendation}</p> : null}
              {routingError ? <p className="text-sm text-destructive">{routingError}</p> : null}
            </div> : null}
          </section>
          <DialogFooter><Button type="button" variant="outline" disabled={isSaving} onClick={() => onOpenChange(false)}>Hủy</Button><Button type="submit" disabled={isSaving || !time || (!pending && !roomUuid) || (pending && Boolean(medicalCode) && !insurance)}>{isSaving ? <><LoaderCircle className="animate-spin" />Đang lưu...</> : "Lưu thay đổi"}</Button></DialogFooter>
        </form>
        <QrScannerDialog open={qrOpen} onOpenChange={setQrOpen} onDetected={(value) => void handleInsuranceDetected(value)} />
      </DialogContent>
    </Dialog>
  );
}

function InlineDetail({ label, value }: { label: string; value: string }) {
  return <p><span className="font-medium text-muted-foreground">{label}:</span> <span className="font-medium">{value}</span></p>;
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

function canEditAppointment(appointment: BranchAppointment) {
  return appointment.status === AppointmentStatus.Pending || appointment.status === AppointmentStatus.Approved;
}

function isInsurancePayload(value: string) {
  return value.trim().split("|").length === 15;
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function getError(error: unknown, fallback: string) {
  if (isAxiosError<{ message?: string; errors?: Record<string, string[]> }>(error)) {
    const validationMessage = error.response?.data.errors && Object.values(error.response.data.errors).flat()[0];
    return validationMessage ?? error.response?.data.message ?? fallback;
  }
  return error instanceof Error ? error.message : fallback;
}
