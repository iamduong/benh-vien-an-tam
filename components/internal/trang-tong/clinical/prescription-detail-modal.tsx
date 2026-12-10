"use client";

import { isAxiosError } from "axios";
import { useState } from "react";
import { StatusPill } from "@/components/internal/portal-ui";
import { Button } from "@/components/ui/button";
import {
    X,
    FileText,
    User,
    Stethoscope,
    Pill,
    AlertCircle,
    Eye,
    ShieldCheck,
    Loader2,
    AlertTriangle,
} from "lucide-react";
import type { PrescriptionDetail } from "@/types/prescription-doc";

export interface PrescriptionDetailModalProps {
    isOpen: boolean;
    data?: PrescriptionDetail | null;
    isLoading?: boolean;
    error?: string | null;
    onClose: () => void;
    onEdit?: (data: PrescriptionDetail) => void;
    onCancel?: (data: PrescriptionDetail, reason: string) => Promise<void> | void;
    onViewAppointment?: (appointmentUuid: string) => void;
}

const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
});

function formatCreatedAt(value: string): string {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    return dateTimeFormatter.format(parsed);
}

function getCancelErrorMessage(error: unknown): string {
    if (isAxiosError(error) && typeof error.response?.data?.message === "string") {
        return error.response.data.message;
    }
    return error instanceof Error ? error.message : "Không thể hủy đơn thuốc. Vui lòng thử lại.";
}

export function PrescriptionDetailModal({
    isOpen,
    data,
    isLoading = false,
    error = null,
    onClose,
    onEdit,
    onCancel,
    onViewAppointment,
}: PrescriptionDetailModalProps) {
    const [showCancelConfirm, setShowCancelConfirm] = useState(false);
    const [cancelReason, setCancelReason] = useState("");
    const [isCancelling, setIsCancelling] = useState(false);
    const [cancelError, setCancelError] = useState<string | null>(null);

    if (!isOpen) return null;

    const handleConfirmCancel = async () => {
        if (!data) return;
        setCancelError(null);
        try {
            setIsCancelling(true);
            await onCancel?.(data, cancelReason.trim() || "Bác sĩ hủy đơn thuốc");
            setShowCancelConfirm(false);
            setCancelReason("");
        } catch (err) {
            console.error("Lỗi khi hủy đơn thuốc:", err);
            setCancelError(getCancelErrorMessage(err));
        } finally {
            setIsCancelling(false);
        }
    };

    const handleCloseModal = () => {
        setShowCancelConfirm(false);
        setCancelReason("");
        setCancelError(null);
        onClose();
    };

    const hasPatientInsurance = Boolean(
        data?.patient?.insuranceCode && data.patient.insuranceCode.trim() !== "",
    );

    const totalPrice =
        data?.details
            ?.filter((item) => !item.isExternal)
            .reduce((sum, item) => sum + item.price * item.quantity, 0) ?? 0;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 animate-in fade-in duration-200 md:p-6">
            <div className="relative flex h-full max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border bg-white shadow-xl animate-in zoom-in-95 duration-200">
                {/* Header Modal */}
                <div className="flex flex-none items-center justify-between border-b bg-white px-5 py-4">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-cyan-50 text-primary">
                            <FileText className="h-5 w-5" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                 <h3 className="text-lg font-bold text-[#173b57]">
                                    Chi tiết đơn thuốc: {data?.rxCode || "..."}
                                </h3>
                                {data?.status === "Paid" && (
                                    <StatusPill tone="green">Đã thanh toán</StatusPill>
                                )}
                                {data?.status === "Unpaid" && (
                                    <StatusPill tone="amber">Chưa thanh toán</StatusPill>
                                )}
                                {data?.status === "Cancelled" && (
                                    <StatusPill tone="red">Đã hủy</StatusPill>
                                )}
                            </div>
                            {data?.createdAt && (
                                 <p className="text-xs text-muted-foreground">
                                    Kê đơn lúc: {formatCreatedAt(data.createdAt)}
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Nút đóng duy nhất góc trên phải */}
                    <button
                        type="button"
                        onClick={handleCloseModal}
                        title="Đóng cửa sổ"
                        className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Thân Modal */}
                {isLoading ? (
                    <div className="flex flex-1 flex-col items-center justify-center space-y-3 p-12">
                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                        <p className="text-sm text-muted-foreground">Đang tải chi tiết đơn thuốc...</p>
                    </div>
                ) : error ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-2 p-12 text-center">
                         <AlertCircle className="h-8 w-8 text-destructive" />
                         <p className="text-sm font-medium text-destructive">{error}</p>
                    </div>
                ) : !data ? (
                     <div className="flex flex-1 items-center justify-center p-12 text-muted-foreground">
                        Không tìm thấy dữ liệu đơn thuốc.
                    </div>
                ) : (
                     <div className="min-h-0 flex-1 space-y-5 overflow-y-auto bg-[#fbfdfe] p-5">
                        {/* 1. Thông tin bệnh nhân & Mã BHYT */}
                         <div className="rounded-md border bg-white p-4">
                             <div className="mb-3 flex items-center gap-2 font-semibold text-[#173b57]">
                                 <User className="h-4 w-4 text-primary" />
                                <span>Thông tin bệnh nhân</span>
                            </div>
                            <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3 md:grid-cols-5">
                                <div>
                                     <span className="block text-xs text-muted-foreground">Mã bệnh nhân</span>
                                     <span className="font-mono font-semibold text-foreground">
                                        {data.patient.patientCode || data.patient.uuid || "—"}
                                    </span>
                                </div>
                                <div>
                                     <span className="block text-xs text-muted-foreground">Mã BHYT</span>
                                    {hasPatientInsurance ? (
                                         <span className="inline-flex items-center gap-1 font-semibold text-primary">
                                             <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                                            {data.patient.insuranceCode}
                                        </span>
                                    ) : (
                                         <span className="font-medium text-muted-foreground">Không có</span>
                                    )}
                                </div>
                                <div>
                                     <span className="block text-xs text-muted-foreground">Họ và tên</span>
                                     <span className="font-semibold text-foreground">
                                        {data.patient.name}
                                    </span>
                                </div>
                                <div>
                                     <span className="block text-xs text-muted-foreground">Giới tính</span>
                                     <span className="text-foreground">{data.patient.gender}</span>
                                </div>
                                <div>
                                     <span className="block text-xs text-muted-foreground">Ngày sinh / Tuổi</span>
                                     <span className="text-foreground">{data.patient.birthdate}</span>
                                </div>
                            </div>
                        </div>

                        {/* 2. Thông tin ca khám & Chẩn đoán */}
                         <div className="space-y-3 rounded-md border bg-white p-4">
                             <div className="flex items-center justify-between border-b pb-2">
                                 <div className="flex items-center gap-2 font-semibold text-[#173b57]">
                                     <Stethoscope className="h-4 w-4 text-primary" />
                                    <span>Thông tin ca khám & Chẩn đoán</span>
                                </div>

                                {data.appointment?.uuid && onViewAppointment && (
                                    <button
                                        type="button"
                                        onClick={() => onViewAppointment(data.appointment!.uuid)}
                                         className="inline-flex items-center gap-1 rounded-md border bg-white px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                                    >
                                         <Eye className="h-3 w-3 text-muted-foreground" />
                                        <span>Xem chi tiết ca khám</span>
                                    </button>
                                )}
                            </div>

                             <div className="grid grid-cols-2 gap-3 rounded-md border bg-[#fbfdfe] p-3 text-xs md:grid-cols-4">
                                <div>
                                     <span className="block text-muted-foreground">Mã ca khám</span>
                                     <span className="font-semibold text-foreground">
                                        {data.appointment?.code || data.appointment?.uuid || "—"}
                                    </span>
                                </div>
                                <div>
                                     <span className="block text-muted-foreground">Loại lịch khám</span>
                                     <span className="mt-0.5 inline-block rounded-md border border-cyan-200 bg-cyan-50 px-1.5 py-0.5 font-medium text-cyan-700">
                                        {data.appointment?.type || "Khám thường"}
                                    </span>
                                </div>
                                <div>
                                     <span className="block text-muted-foreground">Thời gian khám</span>
                                     <span className="font-medium text-foreground">
                                        {data.appointment?.time || "Theo lịch hẹn"}
                                    </span>
                                </div>
                                <div>
                                     <span className="block text-muted-foreground">Phòng khám</span>
                                     <span className="font-medium text-foreground">
                                        {data.appointment?.roomName || "Chưa xếp phòng"}
                                    </span>
                                </div>
                            </div>

                            <div>
                                 <span className="mb-1 block text-xs font-medium text-muted-foreground">
                                    Chẩn đoán của bác sĩ:
                                </span>
                                 <div className="rounded-md border bg-[#fbfdfe] p-3">
                                     <p className="text-sm font-medium text-foreground">
                                        {data.appointment?.doctorNote || "Chưa có ghi nhận chẩn đoán."}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* 3. Danh sách thuốc chỉ định */}
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                 <div className="flex items-center gap-2 font-semibold text-[#173b57]">
                                     <Pill className="h-4 w-4 text-primary" />
                                    <span>Danh mục thuốc chỉ định</span>
                                </div>
                                 <span className="text-xs text-muted-foreground">
                                    Tổng: {data.details?.length || 0} loại thuốc
                                </span>
                            </div>

                             <div className="overflow-x-auto rounded-md border">
                                 <table className="w-full text-left text-sm text-foreground">
                                     <thead className="sticky top-0 z-10 border-b bg-[#f6f9fb] text-xs font-semibold uppercase text-muted-foreground">
                                        <tr>
                                            <th className="px-4 py-3">Tên thuốc</th>
                                            <th className="px-3 py-3 text-center">Đơn vị</th>
                                            <th className="px-3 py-3 text-center">Số lượng</th>
                                            <th className="px-3 py-3 text-center">Mức giảm BHYT</th>
                                            <th className="px-4 py-3">Liều dùng & Cách dùng</th>
                                            <th className="px-4 py-3 text-right">Đơn giá</th>
                                            <th className="px-4 py-3 text-right">Thành tiền</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 bg-white">
                                        {data.details?.map((item, idx) => {
                                            const lineTotal = item.price * item.quantity;
                                            const discountPercent =
                                                hasPatientInsurance && !item.isExternal && item.isInsured
                                                    ? item.insuranceCap ?? 0
                                                    : 0;

                                            return (
                                                 <tr key={idx} className="hover:bg-[#f8fbfc]">
                                                    <td className="px-4 py-3">
                                                         <div className="font-medium text-foreground">
                                                            {item.medicineName}
                                                        </div>
                                                        {item.isExternal && (
                                                             <span className="mt-1 inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-700">
                                                                 <AlertCircle className="h-3 w-3" /> Thuốc ngoài kho
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-3 text-center text-xs">{item.unit}</td>
                                                         <td className="px-3 py-3 text-center font-semibold text-foreground">
                                                        {item.quantity}
                                                    </td>
                                                    <td className="px-3 py-3 text-center text-xs">
                                                        {discountPercent > 0 ? (
                                                             <span className="font-medium text-muted-foreground">
                                                                {discountPercent}%
                                                            </span>
                                                        ) : (
                                                             <span className="font-medium text-muted-foreground">0%</span>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3 text-xs">
                                                         <div className="font-medium text-foreground">
                                                            {item.quantityPerDose} {item.unit}/lần × {item.dosesPerDay} lần/ngày ({item.duration} ngày)
                                                        </div>
                                                         <div className="mt-0.5 italic text-muted-foreground">
                                                            HD: {item.note}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3 text-right text-xs">
                                                         {item.isExternal ? "—" : `${item.price.toLocaleString("vi-VN")} đ`}
                                                    </td>
                                                     <td className="px-4 py-3 text-right font-medium text-foreground">
                                                         {item.isExternal ? "—" : `${lineTotal.toLocaleString("vi-VN")} đ`}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* 4. Ghi chú dặn dò & Tổng tiền */}
                         <div className="flex flex-col items-start justify-between gap-4 rounded-md border bg-white p-4 md:flex-row">
                            <div className="max-w-lg space-y-1">
                                 <span className="text-xs font-semibold text-muted-foreground">
                                    Ghi chú / Dặn dò của bác sĩ:
                                </span>
                                 <p className="text-sm italic text-foreground">
                                    {data.note || "Không có ghi chú thêm."}
                                </p>
                            </div>

                            <div className="w-full space-y-1 border-t pt-3 text-right md:w-auto md:border-t-0 md:pt-0">
                                 <div className="text-xs text-muted-foreground">Tổng tiền đơn thuốc:</div>
                                 <div className="text-xl font-bold text-primary">
                                    {totalPrice.toLocaleString("vi-VN")} đ
                                </div>
                                 <div className="text-[11px] text-muted-foreground">
                                    (Không bao gồm các thuốc mua ngoài)
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Footer Modal: Chỉ hiển thị nút Hủy & Chỉnh sửa khi đơn CHƯA THANH TOÁN */}
                {data?.status === "Unpaid" && !isLoading && !error && (
                     <div className="flex-none border-t bg-white px-5 py-3">
                        {showCancelConfirm ? (
                             <div className="flex flex-col gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 animate-in fade-in duration-150">
                                 <div className="flex items-center gap-2 text-xs font-bold text-destructive">
                                     <AlertTriangle className="h-4 w-4" />
                                    <span>Xác nhận hủy đơn thuốc {data.rxCode}?</span>
                                </div>
                                <input
                                    type="text"
                                    placeholder="Nhập lý do hủy đơn (không bắt buộc)..."
                                     className="h-8 w-full rounded-md border bg-white px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                                    value={cancelReason}
                                    onChange={(e) => {
                                        setCancelReason(e.target.value);
                                        if (cancelError) setCancelError(null);
                                    }}
                                />
                                {cancelError ? (
                                    <p role="alert" className="text-xs font-medium text-destructive">
                                        {cancelError}
                                    </p>
                                ) : null}
                                <div className="mt-1 flex items-center justify-end gap-2">
                                     <Button
                                         type="button"
                                         size="sm"
                                         disabled={isCancelling}
                                        onClick={() => {
                                            setShowCancelConfirm(false);
                                            setCancelError(null);
                                        }}
                                         variant="ghost"
                                     >
                                         Hủy bỏ
                                     </Button>
                                     <Button
                                         type="button"
                                         size="sm"
                                         disabled={isCancelling}
                                        onClick={() => void handleConfirmCancel()}
                                         variant="destructive"
                                     >
                                        {isCancelling && <Loader2 className="h-3 w-3 animate-spin" />}
                                        <span>Đồng ý hủy đơn</span>
                                     </Button>
                                </div>
                            </div>
                        ) : (
                            <div className="flex items-center justify-end gap-2">
                                 <Button
                                     type="button"
                                     size="sm"
                                    onClick={() => {
                                        setCancelError(null);
                                        setShowCancelConfirm(true);
                                    }}
                                     variant="destructive"
                                 >
                                     <span>Hủy đơn</span>
                                 </Button>

                                {onEdit && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        onClick={() => onEdit(data)}
                                        variant="outline"
                                     >
                                         <span>Chỉnh sửa</span>
                                    </Button>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
