"use client";

import { ArrowLeft, Bot, CalendarPlus, ExternalLink, LoaderCircle, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import {
  AppointmentStatusBadge,
  canChangeAppointment,
  canEditAppointment,
} from "@/components/appointments/appointment-ui";
import { AppointmentPrescriptionSection } from "@/components/appointments/appointment-prescription-section";
import { AppointmentReviewSection } from "@/components/appointments/appointment-review-section";
import { BookingInsuranceField, getInsuranceCardCode } from "@/components/booking/booking-insurance-field";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/data-state";
import { useToast } from "@/components/toast/toast-context";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { genderOptions } from "@/lib/auth/options";
import { insuranceService, InsuranceServiceError } from "@/lib/services/insurance/InsuranceService";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getVietnamToday, toAppointmentIso } from "@/lib/booking/working-hours";
import { openChatbot } from "@/lib/chatbot";
import { displayText, formatAppointmentDateTime, formatPrice } from "@/lib/format";
import type { AsyncState } from "@/lib/http/response";
import {
  AppointmentServiceError,
  appointmentService,
} from "@/lib/services/appointment/AppointmentService";
import { cn } from "@/lib/utils";
import type { AppointmentPresentation, Availability } from "@/types/appointments";
import { AppointmentStatus, Gender } from "@/types/models";

type AvailabilityState =
  | { status: "idle" }
  | { status: "success"; key: string; data: Availability }
  | { status: "error"; key: string; message: string };

export function AppointmentDetail({ uuid }: { uuid: string }) {
  const { session } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<AsyncState<AppointmentPresentation>>({ status: "loading" });

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    let active = true;
    appointmentService
      .getDetail(uuid, session.account.uuid, controller.signal)
      .then((response) => {
        if (active) setState({ status: "success", data: response.data });
      })
      .catch((error) => {
        if (!active) return;
        setState({
          status: "error",
          message:
            error instanceof AppointmentServiceError && error.status === 404
              ? "Không tìm thấy lịch hẹn hoặc bạn không có quyền xem lịch này."
              : "Không thể tải chi tiết lịch hẹn. Vui lòng thử lại.",
        });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt, session, uuid]);

  if (!session) return null;

  return (
    <div className="min-w-0">
      <Link href="/tai-khoan/lich-hen" className={cn(buttonVariants({ variant: "ghost" }), "-ml-2")}>
        <ArrowLeft aria-hidden="true" />
        Quay lại lịch hẹn
      </Link>
      {state.status === "loading" || state.status === "idle" ? (
        <div className="mt-6"><LoadingState label="Đang tải chi tiết lịch hẹn" /></div>
      ) : null}
      {state.status === "error" ? (
        <div className="mt-6"><ErrorState message={state.message} onRetry={() => setAttempt((value) => value + 1)} /></div>
      ) : null}
      {state.status === "success" ? (
        <DetailContent
          item={state.data}
          accountUuid={session.account.uuid}
          onUpdate={(item) => setState({ status: "success", data: item })}
        />
      ) : null}
    </div>
  );
}

function DetailContent({
  item,
  accountUuid,
  onUpdate,
}: {
  item: AppointmentPresentation;
  accountUuid: string;
  onUpdate: (item: AppointmentPresentation) => void;
}) {
  const { error: showError } = useToast();
  const router = useRouter();
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [insuranceState, setInsuranceState] = useState<InsuranceState>({ status: "idle" });
  const appointment = item.appointment;
  const canChange = canChangeAppointment(item, currentTime);
  const canEdit = canEditAppointment(item);
  const rebookParams = new URLSearchParams({
    hospital: appointment.hospitalUuid,
    rebook: appointment.uuid,
    patientName: appointment.patientName,
    gender: appointment.gender,
    medicalCode: getInsuranceCardCode(appointment.medicalCode),
  });
  const rebookHref = `/dat-lich/co-so-y-te?${rebookParams.toString()}`;

  useEffect(() => {
    const deadline = appointment.appointmentAt.getTime() - 86_400_000;
    const delay = deadline - Date.now();
    if (delay <= 0) return;
    const timer = window.setTimeout(
      () => setCurrentTime(Date.now()),
      Math.min(delay + 100, 2_147_483_647),
    );
    return () => window.clearTimeout(timer);
  }, [appointment.appointmentAt, currentTime]);

  useEffect(() => {
    const code = getInsuranceCardCode(appointment.medicalCode);
    if (!code) return;
    const controller = new AbortController();
    insuranceService.validate(code, controller.signal)
      .then((data) => setInsuranceState({ status: "success", code, data }))
      .catch((error) => {
        if (controller.signal.aborted) return;
        setInsuranceState({
          status: "error",
          code,
          message: error instanceof InsuranceServiceError ? error.message : "Không thể tải thông tin bảo hiểm y tế.",
        });
      });
    return () => controller.abort();
  }, [appointment.medicalCode]);

  return (
    <>
      <div className="mt-6 rounded-2xl border bg-card p-5 sm:p-7">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-primary">LỊCH HẸN</p>
            <h1 className="mt-2 break-words text-2xl font-bold tracking-tight sm:text-3xl">{item.targetName}</h1>
            <p className="mt-2 text-sm text-muted-foreground">Mã lịch: {appointment.uuid}</p>
          </div>
          <AppointmentStatusBadge status={appointment.status} />
        </div>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <Link href={`/co-so-y-te/${item.hospitalSlug}`} className={cn(buttonVariants({ variant: "outline" }), "w-full sm:w-auto")}>Xem cơ sở</Link>
          <button type="button" onClick={() => openChatbot({ type: "appointment", uuid: appointment.uuid })} className={cn(buttonVariants({ variant: "outline" }), "w-full sm:w-auto")}>
            <Bot aria-hidden="true" />
            Hỏi Chatbot
          </button>
          {appointment.status === "Done" ? (
            <Link href={rebookHref} className={cn(buttonVariants(), "w-full sm:w-auto")}>
              <CalendarPlus aria-hidden="true" />
              Đặt lịch tái khám
            </Link>
          ) : null}
          {canEdit || canChange ? (
            <AppointmentActions
              item={item}
              accountUuid={accountUuid}
              onUpdate={onUpdate}
              canEdit={canEdit}
              canCancel={canChange}
            />
          ) : null}
        </div>
      </div>

      <div className="mt-6 space-y-6">
        <DetailSection title="Thông tin phiếu đặt lịch">
          <DetailField label="Người khám" value={appointment.patientName} />
          <DetailField label="Giới tính" value={getGenderLabel(appointment.gender)} />
          <DetailField label="Số điện thoại" value={appointment.patientPhone || "Chưa cập nhật"} />
          <DetailField label="Ngày sinh" value={appointment.patientBirthdate ? formatDate(appointment.patientBirthdate) : "Chưa cập nhật"} />
           <InsuranceField state={insuranceState} code={getInsuranceCardCode(appointment.medicalCode)} />
          <DetailField label="Ghi chú" value={displayText(appointment.note)} />
          <DetailField label="Thời gian khám" value={formatAppointmentDateTime(appointment.appointmentAt)} />
          <DetailField label="Đã trả trước" value={formatPaidAmount(appointment.paidAmount)} />
         </DetailSection>
         {appointment.status === AppointmentStatus.Pending && appointment.paidAmount < 150_000 ? (
           <section className="rounded-xl border border-amber-200 bg-amber-50 p-5">
             <p className="text-sm font-semibold text-amber-900">Lịch hẹn chưa được xác nhận</p>
             <p className="mt-1 text-sm text-amber-800">Vui lòng thanh toán khoản đặt cọc 150.000 ₫ để xác nhận lịch hẹn.</p>
             <Button
               type="button"
               className="mt-4"
               disabled={paymentLoading}
               onClick={async () => {
                 setPaymentLoading(true);
                 try {
                   router.push(`/cong-thanh-toan/dat-coc?lich-hen=${encodeURIComponent(appointment.uuid)}`);
                 } catch (error) {
                   showError("Không thể tạo liên kết thanh toán", getActionError(error));
                 } finally {
                   setPaymentLoading(false);
                 }
               }}
             >
               {paymentLoading ? <LoaderCircle className="animate-spin" /> : null}
               Thanh toán đặt cọc 150.000 ₫
             </Button>
           </section>
         ) : null}

        <DetailSection title="Thông tin khám">
          <DetailField label="Bệnh viện" value={item.hospitalName} />
          <DetailField label="Bác sĩ" value={getDoctorName(item)} />
          <DetailField label="Phòng" value={item.roomName || "Chưa phân phòng"} />
        </DetailSection>

        <MedicalServicesSection item={item} />
        <AppointmentPrescriptionSection prescriptionUuid={item.prescriptionUuid} />
      </div>

      {appointment.status === "Done" ? (
        <AppointmentReviewSection appointmentUuid={appointment.uuid} />
      ) : null}

    </>
  );
}

function AppointmentActions({
  item,
  accountUuid,
  onUpdate,
  canEdit,
  canCancel,
}: {
  item: AppointmentPresentation;
  accountUuid: string;
  onUpdate: (item: AppointmentPresentation) => void;
  canEdit: boolean;
  canCancel: boolean;
}) {
  const { success, error: showError } = useToast();
  const [editOpen, setEditOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [patientName, setPatientName] = useState(item.appointment.patientName);
  const [patientPhone, setPatientPhone] = useState(item.appointment.patientPhone ?? "");
  const [patientBirthdate, setPatientBirthdate] = useState(() => item.appointment.patientBirthdate ? toVietnamDate(item.appointment.patientBirthdate) : "");
  const [gender, setGender] = useState<Gender>(item.appointment.gender);
  const [medicalCode, setMedicalCode] = useState(item.appointment.medicalCode);
  const [note, setNote] = useState(item.appointment.note);
  const [date, setDate] = useState(() => toVietnamDate(item.appointment.appointmentAt));
  const [time, setTime] = useState(() => toVietnamTime(item.appointment.appointmentAt));
  const [availability, setAvailability] = useState<AvailabilityState>({ status: "idle" });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const actionLock = useRef(false);

  useEffect(() => {
    if (!editOpen || !date) return;
    const controller = new AbortController();
    let active = true;
    const key = date;
    appointmentService
      .getAvailability(
        {
          hospitalUuid: item.appointment.hospitalUuid,
          doctorUuid: item.appointment.doctorUuid ?? undefined,
          accountUuid,
          date,
        },
        controller.signal,
      )
      .then((response) => {
        if (active) {
          setAvailability({
            status: "success",
            key,
            data: {
              ...response.data,
              slots: response.data.slots.map((slot) => ({
                ...slot,
                isAvailable:
                  slot.isAvailable ||
                  (date === toVietnamDate(item.appointment.appointmentAt) &&
                    slot.time === toVietnamTime(item.appointment.appointmentAt)),
              })),
            },
          });
        }
      })
      .catch((error) => {
        if (active) setAvailability({ status: "error", key, message: getActionError(error) });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [accountUuid, date, editOpen, item.appointment.appointmentAt, item.appointment.doctorUuid, item.appointment.hospitalUuid]);

  function openEditor() {
    setPatientName(item.appointment.patientName);
    setPatientPhone(item.appointment.patientPhone ?? "");
    setPatientBirthdate(item.appointment.patientBirthdate ? toVietnamDate(item.appointment.patientBirthdate) : "");
    setGender(item.appointment.gender);
    setMedicalCode(item.appointment.medicalCode);
    setNote(item.appointment.note);
    setDate(toVietnamDate(item.appointment.appointmentAt));
    setTime(toVietnamTime(item.appointment.appointmentAt));
    setAvailability({ status: "idle" });
    setEditOpen(true);
  }

  async function updateAppointment() {
    if (!patientName.trim() || !isValidPhone(patientPhone) || !patientBirthdate || !date || !time || actionLock.current) return;
    actionLock.current = true;
    setIsSubmitting(true);
    try {
      await appointmentService.update(item.appointment.uuid, {
        patientName: patientName.trim(),
        patientPhone: patientPhone.trim(),
        patientBirthdate: new Date(`${patientBirthdate}T00:00:00+07:00`).toISOString(),
        gender,
        medicalCode: medicalCode.trim(),
        note: note.trim(),
        appointmentDate: toAppointmentIso(date, time),
      });
      const response = await appointmentService.getDetail(item.appointment.uuid, accountUuid);
      onUpdate(response.data);
      success("Cập nhật thành công", "Thông tin lịch hẹn đã được cập nhật.");
      setEditOpen(false);
    } catch (error) {
      showError("Không thể cập nhật lịch hẹn", getActionError(error));
    } finally {
      actionLock.current = false;
      setIsSubmitting(false);
    }
  }

  async function cancel() {
    if (actionLock.current) return;
    actionLock.current = true;
    setIsSubmitting(true);
    try {
      const response = await appointmentService.cancel(item.appointment.uuid, accountUuid);
      onUpdate(response.data);
      success("Hủy lịch thành công", "Đã hủy lịch hẹn thành công.");
      setCancelOpen(false);
    } catch (error) {
      showError("Không thể hủy lịch", getActionError(error));
    } finally {
      actionLock.current = false;
      setIsSubmitting(false);
    }
  }

  const availableSlots = availability.status === "success" && availability.key === date
    ? availability.data.slots.filter(
        (slot) => slot.isAvailable,
      )
    : [];

  return (
    <>
      {canEdit ? (
        <Button type="button" className="w-full sm:w-auto" onClick={openEditor}>
          <Pencil aria-hidden="true" />Cập nhật lịch hẹn
        </Button>
      ) : null}
      {canCancel ? <Button type="button" variant="destructive" className="w-full sm:w-auto" onClick={() => setCancelOpen(true)}>Hủy lịch</Button> : null}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Cập nhật lịch hẹn</DialogTitle>
            <DialogDescription>Bạn có thể sửa thông tin khi phiếu đặt lịch vẫn đang chờ xác nhận.</DialogDescription>
          </DialogHeader>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="edit-appointment-name">Họ và tên người khám</Label>
              <Input id="edit-appointment-name" value={patientName} maxLength={100} onChange={(event) => setPatientName(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-appointment-phone">Số điện thoại</Label>
              <Input id="edit-appointment-phone" type="tel" value={patientPhone} onChange={(event) => setPatientPhone(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-appointment-birthdate">Ngày sinh</Label>
              <Input id="edit-appointment-birthdate" type="date" max={getVietnamToday()} value={patientBirthdate} onChange={(event) => setPatientBirthdate(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-appointment-gender">Giới tính</Label>
              <Select items={genderOptions} value={gender} onValueChange={(value) => setGender(value as Gender)}>
                <SelectTrigger id="edit-appointment-gender" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{genderOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <BookingInsuranceField id="edit-appointment-insurance" value={medicalCode} onChange={setMedicalCode} />
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="edit-appointment-note">Mô tả / ghi chú</Label>
              <Textarea id="edit-appointment-note" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="edit-appointment-date">Ngày khám</Label>
              <Input id="edit-appointment-date" type="date" min={getVietnamToday()} max={addDays(getVietnamToday(), 14)} value={date} onChange={(event) => { setDate(event.target.value); setTime(""); }} />
            </div>
            <div className="sm:col-span-2">
              {date && (availability.status === "idle" || availability.key !== date) ? <LoadingState label="Đang tải thời gian khả dụng" /> : null}
              {availability.status === "error" && availability.key === date ? <ErrorState message={availability.message} /> : null}
              {availability.status === "success" && availability.key === date ? availableSlots.length ? (
                <div><p className="text-sm font-medium">Giờ khám</p><div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">{availableSlots.map((slot) => <Button key={slot.appointmentAt} type="button" variant={time === slot.time ? "default" : "outline"} onClick={() => setTime(slot.time)}>{slot.time}</Button>)}</div></div>
              ) : <EmptyState message="Ngày này không còn giờ khám khả dụng." /> : null}
            </div>
          </div>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={isSubmitting} />}>Hủy</DialogClose>
            <Button type="button" disabled={!patientName.trim() || !isValidPhone(patientPhone) || !patientBirthdate || !time || isSubmitting} onClick={updateAppointment}>
              {isSubmitting ? <><LoaderCircle aria-hidden="true" className="animate-spin" />Đang lưu...</> : "Lưu thay đổi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Xác nhận hủy lịch</DialogTitle>
            <DialogDescription>Lịch sau khi hủy sẽ chuyển sang trạng thái kết thúc và không thể khôi phục.</DialogDescription>
          </DialogHeader>
          <p className="mt-5 rounded-lg bg-muted p-4 text-sm font-medium">{formatAppointmentDateTime(item.appointment.appointmentAt)} · {item.targetName}</p>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={isSubmitting} />}>Giữ lịch</DialogClose>
            <Button type="button" variant="destructive" disabled={isSubmitting} onClick={cancel}>
              {isSubmitting ? <><LoaderCircle aria-hidden="true" className="animate-spin" />Đang hủy...</> : "Xác nhận hủy"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded-xl border bg-card p-5"><h2 className="text-lg font-bold">{title}</h2><dl className="mt-4 grid gap-4 sm:grid-cols-2">{children}</dl></section>;
}

function MedicalServicesSection({ item }: { item: AppointmentPresentation }) {
  const services = item.medicalServices ?? [];
  return (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="text-lg font-bold">Danh sách dịch vụ khám</h2>
      {services.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[42rem] text-left text-sm">
            <thead className="border-b text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-3 font-medium">STT</th>
                <th className="px-3 py-3 font-medium">Tên</th>
                <th className="px-3 py-3 font-medium">Mô tả</th>
                <th className="px-3 py-3 text-right font-medium">Giá tiền</th>
              </tr>
            </thead>
            <tbody>
          {services.map((service) => (
            <tr key={service.uuid} className="border-b last:border-b-0">
              <td className="px-3 py-4 align-top text-muted-foreground">{services.indexOf(service) + 1}</td>
              <td className="px-3 py-4 align-top font-semibold">{service.name}</td>
              <td className="px-3 py-4 align-top text-muted-foreground">{service.description || "—"}</td>
              <td className="whitespace-nowrap px-3 py-4 text-right align-top font-semibold">
                <div>{service.price == null ? "—" : formatPrice(service.price)}</div>
                {service.slug ? (
                  <a href={`/dich-vu/${service.slug}`} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                    <ExternalLink aria-hidden="true" className="size-3" /> Xem dịch vụ
                  </a>
                ) : null}
              </td>
            </tr>
          ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">Chưa có dịch vụ khám được ghi nhận.</p>
      )}
      <div className="mt-4 flex justify-end border-t pt-4 text-sm font-semibold">
        Tổng tiền: {formatTotalPrice(item.appointment.totalPrice)}
      </div>
    </section>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-xs font-medium text-muted-foreground">{label}</dt><dd className="mt-1 break-words text-sm font-semibold leading-6">{value}</dd></div>;
}

type InsuranceState =
  | { status: "idle" | "loading" }
  | { status: "success"; code: string; data: import("@/types/insurance").InsuranceIdentity }
  | { status: "error"; code: string; message: string };

function InsuranceField({ code, state }: { code: string; state: InsuranceState }) {
  if (!code) return <DetailField label="Mã bảo hiểm y tế" value="Lịch hẹn không sử dụng bảo hiểm y tế." />;
  if (state.status === "success" && state.code === code) {
    const { medical, patient } = state.data;
    return (
      <div className="min-w-0 sm:col-span-2">
        <dt className="text-xs font-medium text-muted-foreground">Mã bảo hiểm y tế</dt>
        <dd className="mt-1 grid gap-1 text-sm font-semibold leading-6 sm:grid-cols-2">
          <span>Mã thẻ: {medical.insuranceCardCode}</span>
          <span>Mã tham chiếu: {medical.refCode}</span>
          <span>Người tham gia: {patient.name}</span>
          <span>Thời hạn: {medical.validFrom} - {medical.validTo}</span>
        </dd>
      </div>
    );
  }
  if (state.status === "error" && state.code === code) {
    return <DetailField label="Mã bảo hiểm y tế" value={state.message || "Mã bảo hiểm không đúng cấu trúc."} />;
  }
  return <DetailField label="Mã bảo hiểm y tế" value={`${code} (Đang tra cứu thông tin...)`} />;
}

function getGenderLabel(value: string) {
  if (value === "Male") return "Nam";
  if (value === "Female") return "Nữ";
  return "Khác";
}

function getDoctorName(item: AppointmentPresentation) {
  if (item.doctorName) return item.doctorName;
  if (item.appointment.doctorUuid) return "Bác sĩ đã được phân công";
  return "Chưa phân bác sĩ";
}

function formatPaidAmount(amount: number) {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;
}

function formatTotalPrice(amount: number) {
  return amount === 0 ? "0 ₫" : formatPrice(amount);
}

function toVietnamDate(value: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

function toVietnamTime(value: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(value);
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(value);
}

function isValidPhone(value: string) {
  return /^(?:\+84|0)(?:3|5|7|8|9)\d{8}$/.test(value.trim());
}

function getActionError(error: unknown) {
  return error instanceof AppointmentServiceError
    ? error.message
    : "Không thể thực hiện thao tác. Vui lòng thử lại.";
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T12:00:00+07:00`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
