"use client";

import { CircleCheck, Clock3, Eye, Pill, Search, ShieldCheck, Stethoscope } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { ErrorState, LoadingState } from "@/components/shared/data-state";
import {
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
import { useToast } from "@/components/toast/toast-context";
import { hospitalService } from "@/lib/services/hospital/HospitalService";
import { hospitalPaymentService, type PaymentAppointmentDetail, type PaymentAppointmentSummary } from "@/lib/services/hospital/HospitalPaymentService";

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const dateTime = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});
const statusLabels: Record<string, string> = {
  Pending: "Chờ duyệt",
  Approved: "Đã duyệt",
  CheckedIn: "Đã tiếp nhận",
  InProgress: "Đang khám",
  Done: "Hoàn thành",
  Cancelled: "Đã hủy",
  Unconfirmed: "Không xác nhận",
};
type PaymentFilters = {
  search: string;
  room: string;
  status: string;
  paymentStatus: "all" | "paid" | "unpaid";
};
const emptyFilters: PaymentFilters = { search: "", room: "", status: "", paymentStatus: "all" };

export function PaymentDispensingScreen() {
  const { error: showError } = useToast();
  const router = useRouter();
  const [items, setItems] = useState<PaymentAppointmentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [draftFilters, setDraftFilters] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  async function load(activeFilters: PaymentFilters = filters) {
    setLoading(true);
    setError("");
    try {
      const hospital = await hospitalService.getBranchProfile();
      const response = await hospitalPaymentService.getAppointments(hospital.data.uuid, {
        search: activeFilters.search.trim() || undefined,
        room: activeFilters.room.trim() || undefined,
        status: activeFilters.status || undefined,
        isPaid: activeFilters.paymentStatus === "all" ? undefined : activeFilters.paymentStatus === "paid",
      });
      setItems(response.data.data);
      setPage(1);
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "Không thể tải dữ liệu thanh toán.";
      setError(message);
      showError("Tải thanh toán thất bại", message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void load(emptyFilters), 0);
    return () => window.clearTimeout(timer);
    // Filters are applied by the explicit search button to avoid request per keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rooms = useMemo(() => Array.from(new Set(items.map((item) => item.roomName).filter(Boolean))), [items]);
  const visibleItems = items.slice((page - 1) * pageSize, page * pageSize);
  const paidCount = items.filter((item) => item.servicePaymentStatus === "Paid").length;
  const unpaidCount = items.filter((item) => item.servicePaymentStatus === "Unpaid" || item.servicePaymentStatus === "Deposited").length;
  const prescriptionCount = items.filter((item) => item.hasPrescription).length;
  const paidPrescriptionCount = items.filter((item) => item.prescriptionStatus === "Paid").length;
  const insuredCount = items.filter((item) => item.hasInsurance).length;

  if (loading) return <LoadingState label="Đang tải danh sách thanh toán và cấp thuốc" />;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Tiếp nhận và điều phối"
        title="Thanh toán & cấp thuốc"
        description="Kiểm tra quyền lợi BHYT, tính tiền dịch vụ khám và xem chi tiết đơn thuốc."
      />
      <MetricGrid>
        <MetricCard label="Tổng lịch hẹn" value={String(items.length)} detail="Theo bộ lọc hiện tại" icon={<Stethoscope className="size-5" />} />
        <MetricCard label="Dịch vụ đã thanh toán" value={String(paidCount)} detail="Chi phí khám đã thu đủ" icon={<CircleCheck className="size-5" />} tone="green" />
        <MetricCard label="Dịch vụ chưa thanh toán" value={String(unpaidCount)} detail="Chi phí khám còn chờ thu" icon={<Clock3 className="size-5" />} tone="amber" />
        <MetricCard label="Đơn thuốc" value={String(prescriptionCount)} detail={`${paidPrescriptionCount} đã thanh toán · ${prescriptionCount - paidPrescriptionCount} chưa thanh toán`} icon={<Pill className="size-5" />} tone="cyan" />
        <MetricCard label="Có BHYT" value={String(insuredCount)} detail="Có thông tin quyền lợi BHYT" icon={<ShieldCheck className="size-5" />} tone="cyan" />
      </MetricGrid>

      <PortalSection title="Bộ lọc" description="Tìm theo tên bệnh nhân, mã BHYT, phòng khám hoặc trạng thái.">
        <form className="flex flex-col gap-3 bg-[#fbfdfe] p-4 lg:flex-row lg:items-center" onSubmit={(event) => {
          event.preventDefault();
          setFilters(draftFilters);
          void load(draftFilters);
        }}>
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={draftFilters.search} onChange={(event) => setDraftFilters({ ...draftFilters, search: event.target.value })} placeholder="Tên bệnh nhân hoặc mã BHYT" className="pl-9" />
          </label>
          <select value={draftFilters.room} onChange={(event) => setDraftFilters({ ...draftFilters, room: event.target.value })} className="h-10 rounded-md border bg-white px-3 text-sm">
            <option value="">Tất cả phòng khám</option>
            {rooms.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={draftFilters.status} onChange={(event) => setDraftFilters({ ...draftFilters, status: event.target.value })} className="h-10 rounded-md border bg-white px-3 text-sm">
            <option value="">Tất cả trạng thái</option>
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select value={draftFilters.paymentStatus} onChange={(event) => setDraftFilters({ ...draftFilters, paymentStatus: event.target.value as PaymentFilters["paymentStatus"] })} className="h-10 rounded-md border bg-white px-3 text-sm">
            <option value="all">Tất cả thanh toán</option>
            <option value="paid">Đã thanh toán</option>
            <option value="unpaid">Chưa thanh toán</option>
          </select>
          <Button type="button" variant="outline" onClick={() => { setDraftFilters(emptyFilters); setFilters(emptyFilters); void load(emptyFilters); }}>Đặt lại</Button>
          <Button type="submit">Lọc</Button>
        </form>
      </PortalSection>

      <PortalSection title="Danh sách lịch hẹn" description={`${items.length} lịch hẹn trong kết quả hiện tại.`}>
        {items.length ? (
          <>
            <PortalTable
              caption="Danh sách lịch hẹn thanh toán"
              columns={["Tên bệnh nhân", "Mã bảo hiểm", "Bác sĩ", "Phòng khám", "Giờ khám", "Trạng thái ca khám", "Dịch vụ khám", "Đơn thuốc", "Thao tác"]}
              rows={visibleItems.map((item) => [
                item.patientName,
                item.hasInsurance ? item.medicalCode || "-" : "-",
                item.doctorName || "Chưa phân công",
                item.roomName,
                dateTime.format(new Date(item.appointmentDate)),
                <StatusPill key="status" tone={item.status === "Done" ? "green" : item.status === "Cancelled" ? "red" : "amber"}>{statusLabels[item.status] ?? item.status}</StatusPill>,
                <div key="service-payment" className="space-y-1">
                  <p className="text-xs text-muted-foreground">{item.serviceCount} dịch vụ</p>
                  <StatusPill tone={servicePaymentTone(item.servicePaymentStatus)}>{servicePaymentLabel(item.servicePaymentStatus)}</StatusPill>
                </div>,
                <div key="prescription-payment" className="space-y-1">
                  {item.hasPrescription ? (
                    <>
                      <p className="text-xs text-muted-foreground">{item.prescriptionMedicineCount} loại thuốc</p>
                      <StatusPill tone={prescriptionPaymentTone(item.prescriptionStatus)}>{prescriptionPaymentLabel(item.prescriptionStatus)}</StatusPill>
                    </>
                  ) : <span className="text-xs text-muted-foreground">Chưa có đơn</span>}
                </div>,
                <Button key="detail" type="button" size="sm" variant="outline" onClick={() => router.push(`/noi-bo/trang-tong/thanh-toan-cap-thuoc/${item.uuid}`)}><Eye />Chi tiết</Button>,
              ])}
            />
            <PortalPagination page={page} pageSize={pageSize} totalItems={items.length} onPageChange={setPage} onPageSizeChange={(value) => { setPageSize(value); setPage(1); }} />
          </>
        ) : <p className="p-8 text-center text-sm text-muted-foreground">Không có lịch hẹn phù hợp.</p>}
      </PortalSection>

    </div>
  );
}

export function PaymentDetail({ detail }: { detail: PaymentAppointmentDetail }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-3 rounded-lg border bg-[#fbfdfe] p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Info label="Bệnh nhân" value={detail.patientName} />
        <Info label="Mã BHYT" value={detail.medicalCode || "-"} />
        <Info label="Phòng khám" value={detail.roomName} />
        <Info label="Bác sĩ" value={detail.doctorName || "Chưa phân công"} />
        <Info label="Thời gian" value={dateTime.format(new Date(detail.appointmentDate))} />
        <Info label="Trạng thái" value={statusLabels[detail.status] ?? detail.status} />
        <Info label="Mức BHYT" value={detail.hasInsurance ? `Mức ${detail.benefitLevel} · ${Math.round(detail.benefitRate * 100)}%` : "Không áp dụng"} />
        <Info label="Tiền dịch vụ cần thu" value={money.format(detail.servicePatientAmount)} />
        <Info label="Trạng thái dịch vụ" value={servicePaymentLabel(detail.servicePaymentStatus)} />
        <Info label="Đơn thuốc" value={detail.hasPrescription ? `${detail.prescriptionMedicineCount} loại thuốc · ${prescriptionPaymentLabel(detail.prescriptionStatus)}` : "Chưa có đơn"} />
      </div>

      <section className="rounded-lg border">
         <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 font-semibold text-[#173b57]"><span className="flex items-center gap-2"><Stethoscope className="size-5" />Chi tiết dịch vụ khám bác sĩ kê</span><StatusPill tone={servicePaymentTone(detail.servicePaymentStatus)}>{servicePaymentLabel(detail.servicePaymentStatus)}</StatusPill></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-[#f6f9fb] text-xs uppercase text-muted-foreground"><tr><th className="p-3">Dịch vụ</th><th className="p-3">Giá</th><th className="p-3">Tối đa DV</th><th className="p-3">Mức áp dụng</th><th className="p-3">BHYT trả</th><th className="p-3">Người bệnh trả</th></tr></thead>
            <tbody className="divide-y">
              {detail.services.map((item) => <tr key={item.uuid}><td className="p-3"><p className="font-medium">{item.name}</p><p className="text-xs text-muted-foreground">{item.description || item.status}</p></td><td className="p-3">{money.format(item.price)}</td><td className="p-3">{item.isInsured ? `${Math.round(item.serviceMaxRate * 100)}%` : "Không áp dụng"}</td><td className="p-3">{item.isInsured ? `${Math.round(item.appliedRate * 100)}%` : "0%"}</td><td className="p-3 text-emerald-700">{money.format(item.insuranceAmount)}</td><td className="p-3 font-semibold">{money.format(item.patientAmount)}</td></tr>)}
            </tbody>
            <tfoot className="border-t bg-[#fbfdfe] font-semibold"><tr><td className="p-3" colSpan={4}>Tổng dịch vụ khám</td><td className="p-3 text-emerald-700">{money.format(detail.serviceInsuranceAmount)}</td><td className="p-3">{money.format(detail.servicePatientAmount)}</td></tr></tfoot>
          </table>
        </div>
      </section>

      <section className="rounded-lg border">
        <div className="flex items-center gap-2 border-b px-4 py-3 font-semibold text-[#173b57]"><Pill className="size-5" />Chi tiết đơn thuốc</div>
        {detail.prescription ? (
          <>
             <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3 text-sm"><StatusPill tone={prescriptionPaymentTone(detail.prescription.status)}>{prescriptionPaymentLabel(detail.prescription.status)}</StatusPill><span>{detail.prescription.medicines.length} loại thuốc · Tổng giá thuốc: <strong>{money.format(detail.prescription.grossTotal)}</strong></span><span className="text-amber-700">Tính BHYT thuốc sẽ thực hiện ở bước tiếp theo.</span></div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="bg-[#f6f9fb] text-xs uppercase text-muted-foreground"><tr><th className="p-3">Thuốc</th><th className="p-3">SL</th><th className="p-3">Liều dùng</th><th className="p-3">Đơn giá</th><th className="p-3">Thành tiền</th><th className="p-3">Tối đa thuốc</th><th className="p-3">Ghi chú</th></tr></thead>
                <tbody className="divide-y">{detail.prescription.medicines.map((item) => <tr key={item.uuid}><td className="p-3 font-medium">{item.name} <span className="text-xs text-muted-foreground">({item.unit})</span></td><td className="p-3">{item.quantity}</td><td className="p-3">{item.quantityPerDose} lần × {item.dosesPerDay}/ngày × {item.duration} ngày</td><td className="p-3">{money.format(item.price)}</td><td className="p-3">{money.format(item.grossAmount)}</td><td className="p-3">{item.isInsured ? `${Math.round(item.medicineMaxRate * 100)}%` : "Không áp dụng"}</td><td className="p-3">{item.note || "—"}</td></tr>)}</tbody>
              </table>
            </div>
          </>
        ) : <p className="p-6 text-sm text-muted-foreground">Lịch hẹn chưa có đơn thuốc.</p>}
      </section>
    </div>
  );
}

function servicePaymentLabel(status: string) {
  if (status === "Paid") return "Đã thanh toán";
  if (status === "Deposited") return "Đã đặt cọc";
  if (status === "None") return "Không có dịch vụ";
  return "Chưa thanh toán";
}

function servicePaymentTone(status: string): "green" | "amber" | "neutral" {
  if (status === "Paid") return "green";
  if (status === "None") return "neutral";
  return "amber";
}

function prescriptionPaymentLabel(status: string) {
  if (status === "Paid") return "Đã thanh toán";
  if (status === "Cancelled") return "Đã hủy";
  if (status === "None") return "Chưa có đơn";
  return "Chưa thanh toán";
}

function prescriptionPaymentTone(status: string): "green" | "amber" | "red" | "neutral" {
  if (status === "Paid") return "green";
  if (status === "Cancelled") return "red";
  if (status === "None") return "neutral";
  return "amber";
}

function Info({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-medium text-[#173b57]">{value}</p></div>;
}
