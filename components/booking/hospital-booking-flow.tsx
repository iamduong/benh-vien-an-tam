"use client";

import {
  ArrowLeft,
  Building2,
  CalendarDays,
  Check,
  Clock3,
  DoorOpen,
  LoaderCircle,
  MapPin,
  Stethoscope,
  UserRoundCheck,
  WalletCards,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import {
  BookingInsuranceField,
  getInsuranceCardCode,
} from "@/components/booking/booking-insurance-field";
import { genderOptions } from "@/lib/auth/options";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/data-state";
import { SafeMarkdown } from "@/components/shared/safe-markdown";
import { useToast } from "@/components/toast/toast-context";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  getVietnamToday,
  isPastAppointmentTime,
  toAppointmentIso,
} from "@/lib/booking/working-hours";
import { formatAppointmentDateTime, formatPrice } from "@/lib/format";
import {
  AppointmentServiceError,
  appointmentService,
} from "@/lib/services/appointment/AppointmentService";
import { cn } from "@/lib/utils";
import type { Availability, BookingContext, BookingType } from "@/types/appointments";
import {
  Gender,
  type DoctorProfile,
  type Hospital,
  type MedicalService,
} from "@/types/models";

type ContextState =
  | { status: "loading" }
  | { status: "success"; data: BookingContext }
  | { status: "error"; message: string };

type AvailabilityState =
  | { status: "idle" }
  | { status: "success"; key: string; data: Availability }
  | { status: "error"; key: string; message: string };

export function HospitalBookingFlow() {
  return <SelectedTargetBookingFlow type="hospital" />;
}

export function DoctorBookingFlow() {
  return <SelectedTargetBookingFlow type="doctor" />;
}

export function MedicalServiceBookingFlow() {
  return <SelectedTargetBookingFlow type="medical-service" />;
}

function SelectedTargetBookingFlow({ type }: { type: BookingType }) {
  const { session } = useAuth();
  const { success, error: showError } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const targetParamName = type === "hospital" ? "hospital" : type === "doctor" ? "doctor" : "service";
  const targetParam = searchParams.get(targetParamName) || "";
  const hospitalParam = searchParams.get("hospital") || "";
  const rebookUuid = searchParams.get("rebook") || "";
  const prefillName = searchParams.get("patientName") || "";
  const prefillGender = searchParams.get("gender") || "";
  const prefillMedicalCode = searchParams.get("medicalCode") || "";
  const [contextAttempt, setContextAttempt] = useState(0);
  const [availabilityAttempt, setAvailabilityAttempt] = useState(0);
  const [context, setContext] = useState<ContextState>({ status: "loading" });
  const [availability, setAvailability] = useState<AvailabilityState>({
    status: "idle",
  });
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [patientName, setPatientName] = useState(prefillName);
  const [gender, setGender] = useState<Gender | "">(
    Object.values(Gender).includes(prefillGender as Gender)
      ? (prefillGender as Gender)
      : "",
  );
  const [medicalCode, setMedicalCode] = useState(prefillMedicalCode);
  const [note, setNote] = useState(
    rebookUuid ? `Đặt lịch tái khám từ lịch hẹn ${rebookUuid}.` : "",
  );
  const [step, setStep] = useState<"form" | "review">("form");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLock = useRef(false);
  const automaticNote = useRef(
    rebookUuid ? `Đặt lịch tái khám từ lịch hẹn ${rebookUuid}.` : "",
  );

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    appointmentService
      .getBookingContext(controller.signal)
      .then((response) => {
        if (active) setContext({ status: "success", data: response.data });
      })
      .catch(() => {
        if (active) {
          setContext({
            status: "error",
            message: "Không thể tải thông tin đặt lịch. Vui lòng thử lại.",
          });
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [contextAttempt]);

  const selectedTarget =
    context.status === "success"
      ? (type === "hospital"
          ? context.data.hospitals
          : type === "doctor"
            ? context.data.doctors
            : context.data.medicalServices
        ).find(
          (item) => item.uuid === targetParam || item.slug === targetParam,
        ) ?? null
      : null;
  const doctor = type === "doctor" ? selectedTarget as DoctorProfile | null : null;
  const medicalService = type === "medical-service"
    ? selectedTarget as MedicalService | null
    : null;
  const serviceHospitals =
    context.status === "success" && medicalService
      ? context.data.hospitals.filter((item) =>
          context.data.hospitalMedicalServices.some(
            (relation) =>
              relation.hospitalUuid === item.uuid &&
              relation.medicalServiceUuid === medicalService.uuid,
          ),
        )
      : [];
  const hospital =
    type === "hospital"
      ? selectedTarget as Hospital | null
      : type === "doctor" && context.status === "success" && doctor
        ? context.data.hospitals.find((item) => item.uuid === doctor.hospitalUuid) ?? null
        : type === "medical-service"
          ? serviceHospitals.find(
              (item) => item.uuid === hospitalParam || item.slug === hospitalParam,
            ) ?? null
          : null;

  useEffect(() => {
    const nextNote = hospital && doctor
      ? `Đặt lịch khám tại ${hospital.name} theo bác sĩ ${doctor.name}.`
      : hospital && medicalService
        ? `Đặt lịch khám tại ${hospital.name} theo dịch vụ ${medicalService.name}.`
        : "";
    if (!nextNote) return;

    setNote((current) => {
      if (!current || current === automaticNote.current) {
        automaticNote.current = nextNote;
        return nextNote;
      }
      return current;
    });
  }, [doctor, hospital, medicalService]);

  useEffect(() => {
    if (
      context.status === "success" &&
      (!selectedTarget || (type === "doctor" && !hospital))
    ) {
      router.replace(
        type === "hospital" ? "/co-so-y-te" : type === "doctor" ? "/bac-si" : "/dich-vu",
      );
    }
  }, [context.status, hospital, router, selectedTarget, type]);

  const availabilityKey = selectedTarget && hospital && date
    ? `${type}:${selectedTarget.uuid}:${hospital.uuid}:${date}:${availabilityAttempt}`
    : "";

  useEffect(() => {
    if (!session || !selectedTarget || !hospital || !date) return;
    const controller = new AbortController();
    let active = true;
    const key = `${type}:${selectedTarget.uuid}:${hospital.uuid}:${date}:${availabilityAttempt}`;
    appointmentService
      .getAvailability(
        {
          hospitalUuid: hospital.uuid,
          accountUuid: session.account.uuid,
          date,
          doctorUuid: type === "doctor" ? selectedTarget.uuid : undefined,
        },
        controller.signal,
      )
      .then((response) => {
        if (active) setAvailability({ status: "success", key, data: response.data });
      })
      .catch((error) => {
        if (!active) return;
        setAvailability({
          status: "error",
          key,
          message:
            error instanceof AppointmentServiceError
              ? error.message
              : "Không thể tải thời gian khả dụng.",
        });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [availabilityAttempt, date, hospital, selectedTarget, session, type]);

  if (!session) return null;
  if (context.status === "loading") {
    return (
      <div className="container-shell py-12">
        <LoadingState label="Đang chuẩn bị thông tin đặt lịch" />
      </div>
    );
  }
  if (context.status === "error") {
    return (
      <div className="container-shell py-12">
        <ErrorState
          message={context.message}
          onRetry={() => {
            setContext({ status: "loading" });
            setContextAttempt((value) => value + 1);
          }}
        />
      </div>
    );
  }
  if (!selectedTarget || (type !== "medical-service" && !hospital)) {
    return (
      <div className="container-shell py-12">
        <LoadingState
          label={`Đang chuyển về danh sách ${type === "hospital" ? "cơ sở" : type === "doctor" ? "bác sĩ" : "dịch vụ"}`}
        />
      </div>
    );
  }

  if (type === "medical-service" && medicalService && !hospital) {
    return (
      <ServiceHospitalSelection
        service={medicalService}
        hospitals={serviceHospitals}
      />
    );
  }

  const currentSession = session;
  const selectedHospital = hospital;
  const selectedDoctor = doctor;
  const selectedMedicalService = medicalService;

  const currentAvailability =
    availability.status === "success" && availability.key === availabilityKey
      ? availability.data
      : null;
  const availabilityError =
    availability.status === "error" && availability.key === availabilityKey
      ? availability.message
      : "";

  function continueToReview() {
    if (!patientName.trim() || !gender) {
      showError("Thiếu thông tin", "Vui lòng điền đầy đủ thông tin người khám.");
      return;
    }
    if (patientName.trim().length > 100) {
      showError("Thông tin chưa hợp lệ", "Họ và tên tối đa 100 ký tự.");
      return;
    }
    if (medicalCode.trim().length > 4096) {
      showError("Thông tin chưa hợp lệ", "Dữ liệu mã bảo hiểm y tế tối đa 4096 ký tự.");
      return;
    }
    if (!date || !time) {
      showError("Thiếu thông tin", "Vui lòng chọn đầy đủ ngày và giờ khám.");
      return;
    }
    if (!selectedHospital) {
      showError("Thiếu thông tin", "Vui lòng chọn cơ sở thực hiện dịch vụ.");
      return;
    }
    if (
      !currentAvailability?.slots.some(
        (slot) =>
          slot.time === time &&
          slot.isAvailable &&
          !isPastAppointmentTime(date, slot.time),
      )
    ) {
      showError("Khung giờ không khả dụng", "Thời gian đã chọn không còn khả dụng.");
      return;
    }
    if (note.trim().length > 500) {
      showError("Thông tin chưa hợp lệ", "Ghi chú tối đa 500 ký tự.");
      return;
    }
    setStep("review");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function confirmAppointment() {
    if (submitLock.current || !date || !time || !selectedHospital || !selectedTarget) return;
    submitLock.current = true;
    setIsSubmitting(true);
    try {
      const common = {
        patientName: patientName.trim(),
        gender: gender,
        note: note.trim(),
         medicalCode: medicalCode.trim(),
        appointmentAt: toAppointmentIso(date, time),
        accountUuid: currentSession.account.uuid,
        hospitalUuid: selectedHospital.uuid,
      };
       const response = await appointmentService.create(type === "doctor" ? { ...common, type, doctorUuid: selectedTarget.uuid }
         : type === "medical-service" ? { ...common, type, medicalServiceUuid: selectedTarget.uuid }
           : { ...common, type });
       if (response.data.payment?.endpoint) {
         router.push(`/cong-thanh-toan/dat-coc?lich-hen=${encodeURIComponent(response.data.uuid)}`);
         return;
       }
       success("Đặt lịch thành công", "Yêu cầu đặt lịch khám đã được gửi.");
      router.replace("/tai-khoan/lich-hen");
    } catch (error) {
      if (
        error instanceof AppointmentServiceError &&
        error.code === "SLOT_CONFLICT"
      ) {
        showError("Trùng khung giờ", error.message);
        setTime("");
        setStep("form");
        setAvailabilityAttempt((value) => value + 1);
      } else {
        showError(
          "Không thể đặt lịch",
          error instanceof AppointmentServiceError
            ? error.message
            : "Vui lòng thử lại.",
        );
      }
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <div className="container-shell py-8 sm:py-12">
      <Link
        href={type === "hospital" ? "/co-so-y-te" : type === "doctor" ? "/bac-si" : "/dich-vu"}
        className={cn(buttonVariants({ variant: "ghost" }), "-ml-2")}
      >
        <ArrowLeft aria-hidden="true" />
        Chọn {type === "hospital" ? "cơ sở" : type === "doctor" ? "bác sĩ" : "dịch vụ"} khác
      </Link>

      <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-primary">
            {type === "hospital"
              ? "Đặt lịch tại cơ sở"
              : type === "doctor"
                ? "Đăng ký tại nơi bác sĩ làm việc"
                : "Chọn bệnh viện cung cấp dịch vụ"}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
            {step === "form" ? "Điền thông tin đặt lịch" : "Kiểm tra phiếu đặt lịch"}
          </h1>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <StepBadge number={1} label="Thông tin" active={step === "form"} done={step === "review"} />
          <span className="h-px w-6 bg-border" />
          <StepBadge number={2} label="Xác nhận" active={step === "review"} />
        </div>
      </div>

      <div className="mt-7 grid min-w-0 gap-6 lg:grid-cols-[minmax(19rem,0.8fr)_minmax(0,1.2fr)] xl:grid-cols-[minmax(22rem,0.8fr)_minmax(0,1.2fr)]">
        <div className="self-start space-y-6 lg:sticky lg:top-32">
          {selectedDoctor && selectedHospital ? (
            <DoctorSummary doctor={selectedDoctor} hospital={selectedHospital} />
          ) : null}
          {selectedMedicalService ? (
            <MedicalServiceSummary service={selectedMedicalService} />
          ) : null}
          {selectedHospital ? (
            <HospitalSummary hospital={selectedHospital} />
          ) : null}
        </div>

        <section className="min-w-0 border border-t-4 border-t-primary bg-card p-5 sm:p-7">
          {step === "form" ? (
            <BookingForm
              patientName={patientName}
              gender={gender}
              medicalCode={medicalCode}
              date={date}
              time={time}
              note={note}
              hospitalOptions={type === "medical-service" ? serviceHospitals : []}
              hospitalUuid={selectedHospital?.uuid || ""}
              availability={currentAvailability}
              availabilityError={availabilityError}
              isLoadingAvailability={Boolean(selectedHospital && date) && !currentAvailability && !availabilityError}
              onHospitalChange={(value) => {
                const params = new URLSearchParams(searchParams.toString());
                params.set("hospital", value);
                setDate("");
                setTime("");
                router.replace(`/dat-lich/dich-vu?${params.toString()}`, { scroll: false });
              }}
              onDateChange={(value) => {
                setDate(value);
                setTime("");
              }}
              onTimeChange={(value) => {
                setTime(value);
              }}
              onNoteChange={setNote}
              onPatientNameChange={setPatientName}
              onGenderChange={setGender}
              onMedicalCodeChange={setMedicalCode}
              onFillFromAccount={() => {
                setPatientName(currentSession.patientProfile.name);
                setGender(currentSession.patientProfile.gender);
                setMedicalCode(currentSession.patientProfile.medicalCode);
                success("Đã điền thông tin từ tài khoản");
              }}
              onRetryAvailability={() =>
                setAvailabilityAttempt((value) => value + 1)
              }
              onNext={continueToReview}
            />
          ) : selectedHospital ? (
              <AppointmentReview
                hospital={selectedHospital}
              patientName={patientName.trim()}
              gender={getGenderLabel(gender)}
              medicalCode={getInsuranceCardCode(medicalCode)}
              appointmentAt={toAppointmentIso(date, time)}
              note={note}
              isSubmitting={isSubmitting}
              onBack={() => {
                setStep("form");
              }}
              onConfirm={confirmAppointment}
            />
          ) : null}
        </section>
      </div>
    </div>
  );
}

function HospitalSummary({ hospital }: { hospital: Hospital }) {
  return (
    <aside className="overflow-hidden border border-t-4 border-t-primary bg-card">
      <div className="relative aspect-[16/9] bg-muted">
        <Image
          src={hospital.image}
          alt={`Hình minh họa ${hospital.name}`}
          fill
          sizes="(min-width: 1024px) 36vw, 100vw"
          className="object-cover"
        />
      </div>
      <div className="p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">
          Cơ sở đã chọn
        </p>
        <h2 className="mt-2 text-xl font-bold leading-7">{hospital.name}</h2>
        <HospitalFact icon={MapPin} value={hospital.address} />
        <HospitalFact icon={Clock3} value={hospital.workingHour} />
        <HospitalFact icon={DoorOpen} value={`${hospital.numberOfRoom} phòng`} />
        <div className="mt-5 border-t pt-5 text-sm">
          <SafeMarkdown content={hospital.description} showImages={false} />
        </div>
        <Link
          href={`/co-so-y-te/${hospital.slug}`}
          className="mt-5 inline-flex text-sm font-semibold text-primary hover:underline"
        >
          Xem chi tiết cơ sở
        </Link>
      </div>
    </aside>
  );
}

function DoctorSummary({
  doctor,
  hospital,
}: {
  doctor: DoctorProfile;
  hospital: Hospital;
}) {
  return (
    <aside className="overflow-hidden border border-t-4 border-t-primary bg-card">
      <div className="relative aspect-[16/9] bg-muted">
        <Image
          src={doctor.avatar}
          alt={`Bác sĩ ${doctor.name}`}
          fill
          sizes="(min-width: 1024px) 36vw, 100vw"
          className="object-cover object-top"
        />
      </div>
      <div className="p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">
          Bác sĩ tham khảo
        </p>
        <h2 className="mt-2 text-xl font-bold leading-7">{doctor.name}</h2>
        <HospitalFact icon={Stethoscope} value={doctor.specialty || doctor.departmentDisplay} />
        <HospitalFact icon={Building2} value={hospital.name} />
        <HospitalFact icon={MapPin} value={doctor.workplace || hospital.address} />
        <div className="mt-5 border-t pt-5 text-sm">
          <SafeMarkdown content={doctor.introduction} showImages={false} />
        </div>
        <Link
          href={`/bac-si/${doctor.slug}`}
          className="mt-5 inline-flex text-sm font-semibold text-primary hover:underline"
        >
          Xem chi tiết bác sĩ
        </Link>
      </div>
    </aside>
  );
}

function MedicalServiceSummary({ service }: { service: MedicalService }) {
  return (
    <aside className="overflow-hidden border border-t-4 border-t-primary bg-card">
      <div className="relative aspect-[16/9] bg-muted">
        <Image
          src={service.image}
          alt={`Dịch vụ ${service.name}`}
          fill
          sizes="(min-width: 1024px) 36vw, 100vw"
          className="object-cover"
        />
      </div>
      <div className="p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">
          Dịch vụ đã chọn
        </p>
        <h2 className="mt-2 text-xl font-bold leading-7">{service.name}</h2>
        <HospitalFact icon={WalletCards} value={`Chi phí: ${formatPrice(service.price)}`} />
        <div className="mt-5 border-t pt-5 text-sm">
          <SafeMarkdown content={service.description} showImages={false} />
        </div>
        <Link
          href={`/dich-vu/${service.slug}`}
          className="mt-5 inline-flex text-sm font-semibold text-primary hover:underline"
        >
          Xem chi tiết dịch vụ
        </Link>
      </div>
    </aside>
  );
}

function ServiceHospitalSelection({
  service,
  hospitals,
}: {
  service: MedicalService;
  hospitals: Hospital[];
}) {
  return (
    <div className="container-shell py-8 sm:py-12">
      <Link
        href={`/dich-vu/${service.slug}`}
        className={cn(buttonVariants({ variant: "ghost" }), "-ml-2")}
      >
        <ArrowLeft aria-hidden="true" />
        Quay lại chi tiết dịch vụ
      </Link>

      <div className="mt-5 max-w-3xl">
        <p className="text-sm font-semibold text-primary">Đăng ký khám tại bệnh viện</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
          Chọn bệnh viện cung cấp dịch vụ
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground sm:text-base">
          Các bệnh viện dưới đây đang cung cấp <strong className="text-foreground">{service.name}</strong>.
          Sau khi chọn, bạn sẽ đăng ký thời gian dự kiến đến khám theo giờ làm việc của bệnh viện.
        </p>
      </div>

      {hospitals.length ? (
        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          {hospitals.map((hospital) => (
            <article key={hospital.uuid} className="overflow-hidden border border-t-4 border-t-primary bg-card">
              <div className="relative aspect-[16/7] bg-muted">
                <Image
                  src={hospital.image}
                  alt={`Hình minh họa ${hospital.name}`}
                  fill
                  sizes="(min-width: 1024px) 45vw, 100vw"
                  className="object-cover"
                />
              </div>
              <div className="p-5 sm:p-6">
                <h2 className="text-xl font-bold">{hospital.name}</h2>
                <HospitalFact icon={MapPin} value={hospital.address} />
                <HospitalFact icon={Clock3} value={hospital.workingHour} />
                <div className="mt-5 grid gap-2 sm:grid-cols-2">
                  <Link
                    href={`/co-so-y-te/${hospital.slug}`}
                    className={cn(buttonVariants({ variant: "outline" }), "w-full")}
                  >
                    Xem bệnh viện
                  </Link>
                  <Link
                    href={`/dat-lich/dich-vu?service=${encodeURIComponent(service.uuid)}&hospital=${encodeURIComponent(hospital.uuid)}`}
                    className={cn(buttonVariants(), "w-full")}
                  >
                    Chọn bệnh viện này
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="mt-8">
          <EmptyState message="Chưa có bệnh viện nào được cấu hình cung cấp dịch vụ này." />
        </div>
      )}
    </div>
  );
}

function BookingForm({
  patientName,
  gender,
  medicalCode,
  date,
  time,
  note,
  hospitalOptions,
  hospitalUuid,
  availability,
  availabilityError,
  isLoadingAvailability,
  onHospitalChange,
  onDateChange,
  onTimeChange,
  onNoteChange,
  onPatientNameChange,
  onGenderChange,
  onMedicalCodeChange,
  onFillFromAccount,
  onRetryAvailability,
  onNext,
}: {
  patientName: string;
  gender: Gender | "";
  medicalCode: string;
  date: string;
  time: string;
  note: string;
  hospitalOptions: Hospital[];
  hospitalUuid: string;
  availability: Availability | null;
  availabilityError: string;
  isLoadingAvailability: boolean;
  onHospitalChange: (value: string) => void;
  onDateChange: (value: string) => void;
  onTimeChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onPatientNameChange: (value: string) => void;
  onGenderChange: (value: Gender | "") => void;
  onMedicalCodeChange: (value: string) => void;
  onFillFromAccount: () => void;
  onRetryAvailability: () => void;
  onNext: () => void;
}) {
  const slots = availability?.slots ?? [];
  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-xl font-bold">Thông tin người khám</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Điền thông tin dùng trên phiếu khám hoặc lấy nhanh từ tài khoản của bạn.
          </p>
        </div>
        <Button type="button" variant="outline" onClick={onFillFromAccount}>
          <UserRoundCheck aria-hidden="true" />
          Điền từ tài khoản
        </Button>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="hospital-patient-name">Họ và tên người khám</Label>
          <Input
            id="hospital-patient-name"
            value={patientName}
            maxLength={100}
            autoComplete="name"
            placeholder="Nhập họ và tên"
            onChange={(event) => onPatientNameChange(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="hospital-patient-gender">Giới tính</Label>
          <select
            id="hospital-patient-gender"
            value={gender}
            onChange={(event) =>
              onGenderChange(event.currentTarget.value as Gender | "")
            }
            className="h-10 w-full rounded-md border bg-white px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="">Chọn giới tính</option>
            {genderOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <BookingInsuranceField
            id="hospital-medical-code"
            value={medicalCode}
            onChange={onMedicalCodeChange}
          />
        </div>
      </div>

      <div className="mt-8 grid gap-5 border-t pt-6 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <h3 className="text-base font-semibold">Lịch khám</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Chọn cơ sở, ngày và khung giờ phù hợp.
          </p>
        </div>
        {hospitalOptions.length ? (
          <div className="space-y-2">
            <Label htmlFor="service-hospital">Cơ sở thực hiện</Label>
            <select
              id="service-hospital"
              value={hospitalUuid}
              onChange={(event) => onHospitalChange(event.currentTarget.value)}
              className="h-10 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <option value="">Chọn cơ sở thực hiện dịch vụ</option>
              {hospitalOptions.map((hospital) => (
                <option key={hospital.uuid} value={hospital.uuid}>
                  {hospital.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="space-y-2">
          <Label htmlFor="hospital-appointment-date">Ngày khám</Label>
          <Input
            id="hospital-appointment-date"
            type="date"
            min={getVietnamToday()}
            max={addDays(getVietnamToday(), 14)}
            value={date}
            disabled={hospitalOptions.length > 0 && !hospitalUuid}
            onChange={(event) => onDateChange(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">Có thể chọn lịch trong 14 ngày tới.</p>
        </div>

        <div className="space-y-4 sm:col-span-2">
          {isLoadingAvailability ? (
            <LoadingState label="Đang tải giờ khám khả dụng" />
          ) : null}
          {availabilityError ? (
            <ErrorState message={availabilityError} onRetry={onRetryAvailability} />
          ) : null}
          {availability ? (
            slots.length ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label>Giờ khám</Label>
                  <span className="text-xs text-muted-foreground">
                    Khung giờ: {availability.workingHour}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
                  {slots.map((slot) => {
                    const disabled =
                      !slot.isAvailable || isPastAppointmentTime(date, slot.time);
                    return (
                      <Button
                        key={slot.appointmentAt}
                        type="button"
                        variant={time === slot.time ? "default" : "outline"}
                        disabled={disabled}
                        onClick={() => onTimeChange(slot.time)}
                      >
                        <span>{slot.time}</span>
                        {slot.capacity ? (
                          <span className="text-[0.68rem] font-normal opacity-80">
                            {slot.registeredCount ?? 0}/{slot.capacity}
                          </span>
                        ) : null}
                      </Button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <EmptyState message="Ngày này chưa còn giờ khám khả dụng." />
            )
          ) : null}
        </div>

        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="hospital-booking-note">Ghi chú cho cơ sở</Label>
          <Textarea
            id="hospital-booking-note"
            value={note}
            maxLength={500}
            placeholder="Triệu chứng chính, nhu cầu hỗ trợ hoặc thông tin cần lưu ý..."
            onChange={(event) => onNoteChange(event.target.value)}
          />
          <p className="text-right text-xs text-muted-foreground">{note.length}/500</p>
        </div>
      </div>

      <div className="mt-8 flex justify-end">
        <Button
          type="button"
          size="lg"
          disabled={
            !patientName.trim() ||
            !gender ||
            (hospitalOptions.length > 0 && !hospitalUuid) ||
            !date ||
            !time
          }
          onClick={onNext}
        >
          Tiếp theo
          <CalendarDays aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function AppointmentReview({
  hospital,
  patientName,
  gender,
  medicalCode,
  appointmentAt,
  note,
  isSubmitting,
  onBack,
  onConfirm,
}: {
  hospital: Hospital;
  patientName: string;
  gender: string;
  medicalCode: string;
  appointmentAt: string;
  note: string;
  isSubmitting: boolean;
  onBack: () => void;
  onConfirm: () => void;
}) {
  return (
    <div>
      <div className="flex items-start gap-3 border-b pb-5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Check aria-hidden="true" className="size-5" />
        </span>
        <div>
          <h2 className="text-xl font-bold">Phiếu đặt lịch khám</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Kiểm tra kỹ thông tin trước khi xác nhận. Bác sĩ, phòng khám và dịch vụ sẽ được điều phối sau khi bệnh viện tiếp nhận.
          </p>
        </div>
      </div>

      <dl className="mt-6 grid gap-x-6 gap-y-5 sm:grid-cols-2">
        <ReviewField label="Cơ sở y tế" value={hospital.name} />
        <ReviewField label="Thời gian khám" value={formatAppointmentDateTime(appointmentAt)} />
        <ReviewField label="Người khám" value={patientName} />
        <ReviewField label="Giới tính" value={gender} />
         <ReviewField label="Mã bảo hiểm" value={medicalCode.trim() || "Không áp dụng mã BHYT"} />
        <div className="sm:col-span-2">
          <ReviewField label="Địa chỉ" value={hospital.address} />
        </div>
        <div className="sm:col-span-2">
          <ReviewField label="Ghi chú" value={note.trim() || "Không có"} />
        </div>
      </dl>

      <div className="mt-8 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" size="lg" disabled={isSubmitting} onClick={onBack}>
          Quay lại chỉnh sửa
        </Button>
        <Button type="button" size="lg" disabled={isSubmitting} onClick={onConfirm}>
          {isSubmitting ? (
            <>
              <LoaderCircle aria-hidden="true" className="animate-spin" />
              Đang xác nhận...
            </>
          ) : (
            "Xác nhận đặt lịch"
          )}
        </Button>
      </div>
    </div>
  );
}

function StepBadge({
  number,
  label,
  active,
  done = false,
}: {
  number: number;
  label: string;
  active: boolean;
  done?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 text-muted-foreground",
        active && "font-semibold text-foreground",
      )}
      aria-current={active ? "step" : undefined}
    >
      <span
        className={cn(
          "flex size-7 items-center justify-center rounded-full border text-xs font-bold",
          (active || done) && "border-primary bg-primary text-primary-foreground",
        )}
      >
        {done ? <Check aria-hidden="true" className="size-4" /> : number}
      </span>
      <span className="hidden sm:inline">{label}</span>
    </span>
  );
}

function HospitalFact({
  icon: Icon,
  value,
}: {
  icon: typeof Building2;
  value: string;
}) {
  return (
    <p className="mt-3 flex items-start gap-2 text-sm leading-6 text-muted-foreground">
      <Icon aria-hidden="true" className="mt-1 size-4 shrink-0 text-primary" />
      <span>{value}</span>
    </p>
  );
}

function ReviewField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 border-l-2 border-primary/30 pl-3">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-semibold leading-6">{value}</dd>
    </div>
  );
}

function getGenderLabel(value: Gender | "") {
  if (value === "Male") return "Nam";
  if (value === "Female") return "Nữ";
  return "Khác";
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T12:00:00+07:00`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
