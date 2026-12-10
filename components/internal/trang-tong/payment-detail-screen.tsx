"use client";

import { ArrowLeft, Banknote, CreditCard, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorState, LoadingState } from "@/components/shared/data-state";
import { Button, buttonVariants } from "@/components/ui/button";
import { PortalPageHeader, PortalSection, StatusPill } from "@/components/internal/portal-ui";
import { hospitalService } from "@/lib/services/hospital/HospitalService";
import {
  hospitalPaymentService,
  type PaymentAppointmentDetail,
} from "@/lib/services/hospital/HospitalPaymentService";
import { cn } from "@/lib/utils";

export function PaymentDetailScreen({ appointmentUuid }: { appointmentUuid: string }) {
  const [detail, setDetail] = useState<PaymentAppointmentDetail | null>(null);
  const [hospitalUuid, setHospitalUuid] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void hospitalService.getBranchProfile(controller.signal)
      .then(({ data: hospital }) => {
        setHospitalUuid(hospital.uuid);
        return hospitalPaymentService.getDetail(hospital.uuid, appointmentUuid, controller.signal);
      })
      .then((response) => {
        const paymentDetail = response.data.data;
        setDetail(paymentDetail);
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) {
          setError(requestError instanceof Error ? requestError.message : "Không thể tải chi tiết thanh toán.");
        }
      });
    return () => controller.abort();
  }, [appointmentUuid]);

  if (!detail && !error) return <LoadingState label="Đang tải chi tiết thanh toán và cấp thuốc" />;
  if (error) {
    return (
      <div className="space-y-4">
        <Link href="/noi-bo/trang-tong/thanh-toan-cap-thuoc" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-2")}><ArrowLeft />Quay lại danh sách</Link>
        <ErrorState message={error} />
      </div>
    );
  }
  if (!detail) return null;

  return (
    <div className="space-y-6">
      <Link href="/noi-bo/trang-tong/thanh-toan-cap-thuoc" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-2")}><ArrowLeft />Danh sách thanh toán</Link>
      <PortalPageHeader
        eyebrow="Thanh toán & cấp thuốc"
        title={`Lịch hẹn của ${detail.patientName}`}
        description="Kiểm tra thông tin người bệnh, dịch vụ được chỉ định và đơn thuốc."
      />
      <div className="grid gap-6 xl:grid-cols-[0.72fr_1.28fr]">
        <div className="space-y-6">
          <PaymentPatientInfo detail={detail} />
          <PaymentInsuranceInfo detail={detail} />
        </div>
        <div className="space-y-6">
          <PaymentServiceSection
            detail={detail}
            hospitalUuid={hospitalUuid}
            onPaid={() => window.location.reload()}
          />
          <PaymentPrescriptionSection detail={detail} />
        </div>
      </div>
    </div>
  );
}

function PaymentPatientInfo({ detail }: { detail: PaymentAppointmentDetail }) {
  return (
    <div className="space-y-6">
      <PortalSection title="Thông tin người bệnh">
        <div className="space-y-4 p-5 text-sm">
          <Info label="Họ tên" value={detail.patientName} />
           <Info label="Mã bảo hiểm" value={detail.medicalCode || "-"} />
          <Info label="Phòng khám" value={detail.roomName} />
          <Info label="Bác sĩ" value={detail.doctorName || "Chưa phân công"} />
          <Info label="Thời gian" value={new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(detail.appointmentDate))} />
           <Info label="Ghi chú bệnh nhân" value={detail.note || "Không có ghi chú"} />
          <Info label="Ghi chú bác sĩ" value={detail.doctorNote || "Chưa có ghi chú"} />
        </div>
      </PortalSection>
    </div>
  );
}

function PaymentInsuranceInfo({
  detail,
}: {
  detail: PaymentAppointmentDetail;
}) {
  return (
    <PortalSection title="Thông tin bảo hiểm y tế">
      {!detail.hasInsurance ? (
        <p className="p-5 text-sm text-muted-foreground">Người bệnh không sử dụng bảo hiểm y tế cho lịch hẹn này.</p>
      ) : detail.insurance ? (
        <div className="grid gap-4 p-5 text-sm sm:grid-cols-2">
          <Info label="Mã thẻ BHYT" value={detail.insurance.medical.insuranceCardCode} />
          <Info label="Mã tham chiếu" value={detail.insurance.medical.refCode} />
          <Info label="Người tham gia" value={detail.insurance.patient.name} />
          <Info label="Giới tính" value={getGenderLabel(detail.insurance.patient.gender)} />
          <Info label="Ngày sinh" value={detail.insurance.patient.birthDate} />
          <Info label="CCCD/Định danh" value={detail.insurance.patient.identityCardCode} />
          <div className="sm:col-span-2">
            <Info label="Địa chỉ" value={detail.insurance.patient.address} />
          </div>
          <Info label="Ngày bắt đầu hiệu lực" value={detail.insurance.medical.validFrom} />
          <Info label="Ngày kết thúc hiệu lực" value={detail.insurance.medical.validTo === "-" ? "Không thời hạn" : detail.insurance.medical.validTo} />
          <div className="sm:col-span-2">
            <p className="text-xs text-muted-foreground">Mức hưởng áp dụng</p>
            <div className="mt-1">{detail.benefitLevel ? <StatusPill tone="green">Mức {detail.benefitLevel} · {Math.round(detail.benefitRate * 100)}%</StatusPill> : <StatusPill>Chưa xác định</StatusPill>}</div>
          </div>
        </div>
      ) : (
        <p className="p-5 text-sm text-muted-foreground">Đang tra cứu thông tin bảo hiểm y tế...</p>
      )}
    </PortalSection>
  );
}

function PaymentServiceSection({
  detail,
  hospitalUuid,
  onPaid,
}: {
  detail: PaymentAppointmentDetail;
  hospitalUuid: string;
  onPaid: () => void;
}) {
  const [method, setMethod] = useState<"cash" | "transfer">("cash");
  const [processing, setProcessing] = useState(false);
  const [paymentError, setPaymentError] = useState("");

  async function pay() {
    if (!hospitalUuid || detail.roundedPaymentAmount <= 0 || processing) return;
    setProcessing(true);
    setPaymentError("");
    try {
      if (method === "cash") {
        if (!window.confirm(`Xác nhận thanh toán tiền mặt ${formatMoney(detail.roundedPaymentAmount)}?`)) return;
        await hospitalPaymentService.createCashPayment(hospitalUuid, detail.uuid);
        onPaid();
        return;
      }
      const response = await hospitalPaymentService.createTransferPayment(hospitalUuid, detail.uuid);
      if (response.data.data.endpoint) {
        const endpoint = new URL(response.data.data.endpoint);
        endpoint.searchParams.set("returnUrl", window.location.href);
        window.location.assign(endpoint.toString());
      }
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : "Không thể ghi nhận thanh toán.");
    } finally {
      setProcessing(false);
    }
  }

  return (
    <PortalSection
      title="1. Dịch vụ khám bác sĩ chỉ định"
      description="Tiền BHYT được tính theo mức hưởng của người bệnh và giới hạn tối đa của từng dịch vụ."
      action={
        <div className="flex flex-wrap gap-2">
          <StatusPill tone={detail.status === "Done" ? "green" : detail.status === "Cancelled" ? "red" : "amber"}>
            Trạng thái lịch: {appointmentStatusLabel(detail.status)}
          </StatusPill>
          <StatusPill tone={detail.paymentStatus === "Paid" ? "green" : "amber"}>
            Thanh toán dịch vụ: {paymentStatusLabel(detail.paymentStatus)}
          </StatusPill>
        </div>
      }
    >
      <div className="space-y-4 p-5">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-b text-xs uppercase text-muted-foreground"><tr><th className="pb-3">Dịch vụ</th><th className="pb-3">Giá</th><th className="pb-3">BHYT trả</th><th className="pb-3">Người bệnh trả</th></tr></thead>
            <tbody className="divide-y">{detail.services.map((item) => <tr key={item.uuid}><td className="py-3"><p className="font-medium">{item.name}</p><p className="text-xs text-muted-foreground">{item.isInsured ? `Tối đa ${Math.round(item.serviceMaxRate * 100)}% · áp dụng ${Math.round(item.appliedRate * 100)}%` : "Không áp dụng BHYT"}</p></td><td className="py-3">{formatMoney(item.price)}</td><td className="py-3 text-emerald-700">{formatMoney(item.insuranceAmount)}</td><td className="py-3 font-semibold">{formatMoney(item.patientAmount)}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="grid gap-3 border-t pt-4 text-sm sm:grid-cols-3">
          <Info label="Tổng sau BHYT" value={formatMoney(detail.servicePatientAmount)} />
          <Info label="Đã đặt cọc" value={formatMoney(detail.paidAmount)} />
          <Info label="Cần thu (làm tròn)" value={formatMoney(detail.roundedPaymentAmount)} />
        </div>
        {detail.paymentStatus === "Paid" ? (
          <p className="border-t pt-4 text-sm font-medium text-emerald-700">
            Dịch vụ khám đã được thanh toán.
          </p>
        ) : (
          <>
            {paymentError ? <p className="text-sm text-destructive">{paymentError}</p> : null}
            <PaymentFooter
              amount={detail.roundedPaymentAmount}
              method={method}
              onMethodChange={setMethod}
              onPay={() => void pay()}
              label="Thanh toán dịch vụ"
              disabled={detail.roundedPaymentAmount <= 0}
              processing={processing}
            />
          </>
        )}
      </div>
    </PortalSection>
  );
}

function PaymentPrescriptionSection({ detail }: { detail: PaymentAppointmentDetail }) {
  const [method, setMethod] = useState<"cash" | "transfer">("cash");
  const prescription = detail.prescription;
  return (
    <PortalSection
      title="2. Đơn thuốc"
      description="Hiển thị chi tiết đơn thuốc; phép tính BHYT thuốc sẽ được triển khai sau."
      action={prescription ? <StatusPill tone={prescription.status === "Paid" ? "green" : prescription.status === "Cancelled" ? "red" : "amber"}>Thanh toán đơn thuốc: {prescriptionStatusLabel(prescription.status)}</StatusPill> : undefined}
    >
      {prescription ? <div className="space-y-4 p-5">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="border-b text-xs uppercase text-muted-foreground"><tr><th className="pb-3">Thuốc</th><th className="pb-3">Số lượng</th><th className="pb-3">Liều dùng</th><th className="pb-3">Thành tiền</th></tr></thead>
            <tbody className="divide-y">{prescription.medicines.map((item) => <tr key={item.uuid}><td className="py-3 font-medium">{item.name}<span className="ml-1 text-xs text-muted-foreground">({item.unit})</span></td><td className="py-3">{item.quantity}</td><td className="py-3">{item.quantityPerDose} lần × {item.dosesPerDay}/ngày × {item.duration} ngày</td><td className="py-3">{formatMoney(item.grossAmount)}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Tổng tạm tính đơn thuốc: <strong>{formatMoney(prescription.grossTotal)}</strong>. Chưa tính giảm BHYT thuốc.</div>
        <PaymentFooter amount={prescription.grossTotal} method={method} onMethodChange={setMethod} label="Thanh toán đơn thuốc" disabled />
      </div> : <p className="p-5 text-sm text-muted-foreground">Lịch hẹn chưa có đơn thuốc.</p>}
    </PortalSection>
  );
}

function PaymentFooter({ amount, method, onMethodChange, onPay, label, disabled = false, processing = false }: { amount: number; method: "cash" | "transfer"; onMethodChange: (value: "cash" | "transfer") => void; onPay?: () => void; label: string; disabled?: boolean; processing?: boolean }) {
  return (
    <div className="flex flex-col gap-4 border-t pt-4 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="text-xs text-muted-foreground">Số tiền cần thu</p><p className="text-xl font-bold text-[#173b57]">{formatMoney(amount)}</p></div>
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Phương thức thanh toán</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant={method === "cash" ? "default" : "outline"} onClick={() => onMethodChange("cash")}><Banknote />Tiền mặt</Button>
          <Button type="button" variant={method === "transfer" ? "default" : "outline"} onClick={() => onMethodChange("transfer")}><CreditCard />Chuyển khoản</Button>
          <Button type="button" variant="outline" disabled={disabled || processing} onClick={onPay}>{processing ? <LoaderCircle className="animate-spin" /> : null}{processing ? "Đang xử lý..." : label}</Button>
        </div>
        <p className="text-right text-xs text-muted-foreground">Giao dịch sẽ được lưu vào lịch sử thanh toán.</p>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-medium text-[#173b57]">{value}</p></div>;
}

function getGenderLabel(gender: string) {
  return gender === "Male" ? "Nam" : gender === "Female" ? "Nữ" : "Khác";
}

function appointmentStatusLabel(status: string) {
  return ({
    Pending: "Chờ xác nhận",
    Approved: "Đã xác nhận",
    Unconfirmed: "Không xác nhận",
    CheckedIn: "Đã check-in",
    InProgress: "Đang khám",
    Done: "Hoàn thành",
    Cancelled: "Đã hủy",
  } as Record<string, string>)[status] ?? status;
}

function prescriptionStatusLabel(status: string) {
  return ({
    Unpaid: "Chưa thanh toán",
    Paid: "Đã thanh toán",
    Cancelled: "Đã hủy",
  } as Record<string, string>)[status] ?? status;
}

function paymentStatusLabel(status: PaymentAppointmentDetail["paymentStatus"]) {
  return status === "Paid" ? "Đã thanh toán" : status === "Deposited" ? "Đã đặt cọc" : "Chưa thanh toán";
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(value);
}
