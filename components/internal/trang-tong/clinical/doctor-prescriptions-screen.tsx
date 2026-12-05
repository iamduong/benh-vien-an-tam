"use client";

import { isAxiosError } from "axios";
import { Activity, CheckCircle2, Clock3, Eye, Loader2, Pill, Plus, Search, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
    INTERNAL_PAGE_SIZE,
    MetricCard,
    MetricGrid,
    PortalPageHeader,
    PortalPagination,
    PortalSection,
    PortalTable,
    StatusPill,
} from "@/components/internal/portal-ui";
import { useToast } from "@/components/toast/toast-context";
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
import { getVietnamToday } from "@/lib/booking/working-hours";
import { prescriptionDocService } from "@/lib/services/prescription/PrescriptionDocService";
import type {
    PrescriptionDetail,
    PrescriptionListItem,
    PrescriptionMetrics,
    PrescriptionStatus,
} from "@/types/prescription-doc";
import { PrescriptionDetailModal } from "./prescription-detail-modal";

type PrescriptionFilters = {
    search: string;
    status: string;
    fromDate: string;
    toDate: string;
};

function createDefaultFilters(): PrescriptionFilters {
    const today = getVietnamToday();
    return {
        search: "",
        status: "all",
        fromDate: today,
        toDate: today,
    };
}

function parseFilterDate(value: string): Date | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split("-").map(Number);
    const parsed = new Date(year, month - 1, day);
    if (
        parsed.getFullYear() !== year ||
        parsed.getMonth() !== month - 1 ||
        parsed.getDate() !== day
    ) {
        return null;
    }
    return parsed;
}

function getRequestError(error: unknown, fallback: string): string {
    if (isAxiosError(error) && typeof error.response?.data?.message === "string") {
        return error.response.data.message;
    }
    return error instanceof Error ? error.message : fallback;
}

const statusToneMap: Record<PrescriptionStatus, "amber" | "green" | "red"> = {
    Unpaid: "amber",
    Paid: "green",
    Cancelled: "red",
};

const statusLabelMap: Record<PrescriptionStatus, string> = {
    Unpaid: "Chưa thanh toán",
    Paid: "Đã thanh toán",
    Cancelled: "Đã hủy",
};

export function DoctorPrescriptionsScreen() {
    const router = useRouter();
    const { success, error: showError } = useToast();

    // Filter input states (chỉ áp dụng khi nhấn nút Lọc / Đặt lại)
    const [defaultFilters] = useState<PrescriptionFilters>(createDefaultFilters);
    const [searchTerm, setSearchTerm] = useState(defaultFilters.search);
    const [statusFilter, setStatusFilter] = useState(defaultFilters.status);
    const [fromDate, setFromDate] = useState(defaultFilters.fromDate);
    const [toDate, setToDate] = useState(defaultFilters.toDate);
    const [filterError, setFilterError] = useState("");
    const fromDateInputRef = useRef<HTMLInputElement>(null);
    const toDateInputRef = useRef<HTMLInputElement>(null);

    const [appliedFilters, setAppliedFilters] = useState<PrescriptionFilters>(defaultFilters);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);
    const [reloadTick, setReloadTick] = useState(0);

    // API States
    const [metrics, setMetrics] = useState<PrescriptionMetrics | null>(null);
    const [items, setItems] = useState<PrescriptionListItem[]>([]);
    const [totalItems, setTotalItems] = useState(0);
    const [listLoading, setListLoading] = useState(true);
    const [listError, setListError] = useState<string | null>(null);

    // Detail Modal States
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [detailData, setDetailData] = useState<PrescriptionDetail | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState<string | null>(null);
    const detailAbortRef = useRef<AbortController | null>(null);

    // Dialog thông báo thêm đơn thuốc
    const [isAddPromptOpen, setIsAddPromptOpen] = useState(false);

    const load = useCallback(
        async (
            filters: PrescriptionFilters,
            currentPage: number,
            currentPageSize: number,
            signal?: AbortSignal,
        ) => {
            setListLoading(true);
            setListError(null);
            try {
                const [metricsResponse, listResponse] = await Promise.all([
                    prescriptionDocService.getMetrics(
                        filters.toDate || filters.fromDate || undefined,
                        signal,
                    ),
                    prescriptionDocService.getPrescriptions(
                        {
                            search: filters.search,
                            fromDate: filters.fromDate,
                            toDate: filters.toDate,
                            status: filters.status !== "all" ? filters.status : undefined,
                            page: currentPage,
                             pageSize: currentPageSize,
                        },
                        signal,
                    ),
                ]);

                if (signal?.aborted) return;

                setMetrics(metricsResponse.data);
                setItems(listResponse.data.items);
                setTotalItems(listResponse.data.totalItems);
            } catch (err) {
                if (signal?.aborted) return;
                console.error("Lỗi khi tải dữ liệu đơn thuốc:", err);
                setListError(
                    getRequestError(err, "Không thể tải danh sách đơn thuốc. Vui lòng thử lại sau."),
                );
            } finally {
                if (!signal?.aborted) {
                    setListLoading(false);
                }
            }
        },
        [],
    );

    useEffect(() => {
        const controller = new AbortController();
        void Promise.resolve().then(() => load(appliedFilters, page, pageSize, controller.signal));
        return () => controller.abort();
    }, [appliedFilters, load, page, pageSize, reloadTick]);

    useEffect(() => {
        return () => {
            detailAbortRef.current?.abort();
        };
    }, []);

    function applyFilters(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const parsedFrom = fromDate ? parseFilterDate(fromDate) : null;
        if (fromDateInputRef.current?.validity.badInput || (fromDate && !parsedFrom)) {
            setFilterError("Từ ngày không hợp lệ.");
            return;
        }
        const parsedTo = toDate ? parseFilterDate(toDate) : null;
        if (toDateInputRef.current?.validity.badInput || (toDate && !parsedTo)) {
            setFilterError("Đến ngày không hợp lệ.");
            return;
        }
        if (parsedFrom && parsedTo && parsedFrom.getTime() > parsedTo.getTime()) {
            setFilterError("Từ ngày không được lớn hơn đến ngày.");
            return;
        }

        setFilterError("");
        setPage(1);
        setAppliedFilters({
            search: searchTerm.trim(),
            status: statusFilter,
            fromDate,
            toDate,
        });
        setReloadTick((current) => current + 1);
    }

    function resetFilters() {
        const freshDefaults = createDefaultFilters();
        setSearchTerm(freshDefaults.search);
        setStatusFilter(freshDefaults.status);
        setFromDate(freshDefaults.fromDate);
        setToDate(freshDefaults.toDate);
        if (fromDateInputRef.current) fromDateInputRef.current.value = freshDefaults.fromDate;
        if (toDateInputRef.current) toDateInputRef.current.value = freshDefaults.toDate;
        setFilterError("");
        setAppliedFilters(freshDefaults);
        setPage(1);
        setReloadTick((current) => current + 1);
    }

    // Mở modal & Tải dữ liệu chi tiết đơn
    const handleOpenDetail = async (uuid: string) => {
        detailAbortRef.current?.abort();
        const controller = new AbortController();
        detailAbortRef.current = controller;

        setIsModalOpen(true);
        setDetailLoading(true);
        setDetailError(null);
        setDetailData(null);
        try {
            const response = await prescriptionDocService.getPrescriptionDetail(uuid, controller.signal);
            if (controller.signal.aborted) return;
            setDetailData(response.data);
        } catch (err) {
            if (controller.signal.aborted) return;
            console.error("Lỗi khi tải chi tiết đơn thuốc:", err);
            setDetailError(
                getRequestError(err, "Không thể tải chi tiết đơn thuốc. Vui lòng thử lại sau."),
            );
            setDetailData(null);
        } finally {
            if (!controller.signal.aborted) {
                setDetailLoading(false);
            }
        }
    };

    // Xử lý Hủy đơn thuốc
    const handleCancelPrescription = async (data: PrescriptionDetail, reason: string) => {
        try {
            const response = await prescriptionDocService.cancelPrescription(data.uuid, { reason });
            setIsModalOpen(false);
            setDetailData(null);
            setDetailError(null);
            success("Hủy đơn thuốc thành công", response.message || `Đã hủy đơn ${data.rxCode}.`);
            setReloadTick((current) => current + 1);
        } catch (err) {
            const message = getRequestError(err, "Không thể hủy đơn thuốc. Vui lòng thử lại.");
            showError("Không thể hủy đơn thuốc", message);
            throw err;
        }
    };

    const handleNavigateToSchedule = () => {
        setIsAddPromptOpen(false);
        router.push("/noi-bo/trang-tong/lich-kham");
    };

    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(page, totalPages);

    const rows = items.map((item) => {
        const formattedDate = item.createdAt
            ? new Date(item.createdAt).toLocaleString("vi-VN", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
            })
            : "—";

        const insuranceCode = item.insuranceCode?.trim();

        return [
            <span key={`${item.uuid}-code`} className="font-mono font-semibold text-[#173b57]">
                {item.rxCode}
            </span>,
            <span key={`${item.uuid}-patient`} className="font-medium text-foreground">
                {item.patientName}
            </span>,
            insuranceCode ? (
                <span
                    key={`${item.uuid}-bhyt`}
                    className="inline-flex items-center gap-1 font-mono font-medium text-blue-700"
                >
                    <ShieldCheck className="size-3.5 text-blue-600" aria-hidden="true" />
                    {insuranceCode}
                </span>
            ) : (
                <span key={`${item.uuid}-bhyt`} className="text-muted-foreground">
                    Không có
                </span>
            ),
            <StatusPill key={`${item.uuid}-status`} tone={statusToneMap[item.status] || "amber"}>
                {statusLabelMap[item.status] || item.status}
            </StatusPill>,
            formattedDate,
            <div key={`${item.uuid}-actions`} className="flex min-w-max flex-wrap gap-1">
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    aria-label={`Xem chi tiết ${item.rxCode}`}
                    title="Xem chi tiết"
                    onClick={() => void handleOpenDetail(item.uuid)}
                >
                    <Eye className="size-4" aria-hidden="true" />
                    Xem chi tiết
                </Button>
            </div>,
        ];
    });

    return (
        <div className="space-y-6">
            <PortalPageHeader
                eyebrow="Đơn do tôi kê"
                title="Đơn thuốc"
                description="Quản lý đơn thuốc thuộc các ca được phân công; đơn đã thanh toán chỉ được xem."
                actions={
                    <Button type="button" onClick={() => setIsAddPromptOpen(true)}>
                        <Plus className="size-4" aria-hidden="true" />
                        Thêm đơn thuốc
                    </Button>
                }
            />

            <MetricGrid>
                <MetricCard
                    label="Đơn tháng này"
                    value={metrics?.monthlyCount?.toString() ?? "—"}
                    detail={
                        metrics?.monthlyDiffFromLastMonth !== undefined
                            ? `${metrics.monthlyDiffFromLastMonth >= 0 ? "Tăng" : "Giảm"} ${Math.abs(
                                metrics.monthlyDiffFromLastMonth,
                            )} đơn so với tháng trước`
                            : "Đang tải..."
                    }
                    trend={
                        metrics?.monthlyDiffFromLastMonth !== undefined &&
                            metrics.monthlyDiffFromLastMonth < 0
                            ? "down"
                            : "up"
                    }
                    icon={<Pill className="size-5" />}
                />
                <MetricCard
                    label="Chưa thanh toán"
                    value={metrics?.unpaidCount?.toString() ?? "—"}
                    detail="Có thể chỉnh sửa hoặc hủy"
                    icon={<Clock3 className="size-5" />}
                    tone="amber"
                />
                <MetricCard
                    label="Đã thanh toán"
                    value={metrics?.paidCount?.toString() ?? "—"}
                    detail="Chỉ đọc"
                    icon={<CheckCircle2 className="size-5" />}
                    tone="green"
                />
                <MetricCard
                    label="Đã hủy"
                    value={metrics?.cancelledCount?.toString() ?? "—"}
                    detail="Đều có ghi nhận lý do"
                    icon={<Activity className="size-5" />}
                    tone="red"
                />
            </MetricGrid>

            <PortalSection
                title="Danh sách đơn thuốc"
                description={listLoading ? "Đang tải danh sách đơn thuốc..." : `${totalItems} đơn thuốc`}
            >
                <form onSubmit={applyFilters} noValidate className="space-y-3 border-b bg-[#fbfdfe] p-4">
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4 xl:items-end">
                        <label className="relative">
                            <span className="sr-only">Tìm đơn thuốc</span>
                            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                value={searchTerm}
                                onChange={(event) => setSearchTerm(event.target.value)}
                                placeholder="Tìm mã đơn hoặc bệnh nhân..."
                                className="pl-9"
                            />
                        </label>

                        <FilterSelect
                            label="Trạng thái"
                            value={statusFilter}
                            onChange={setStatusFilter}
                            options={[
                                { value: "all", label: "Tất cả trạng thái" },
                                { value: "Unpaid", label: "Chưa thanh toán" },
                                { value: "Paid", label: "Đã thanh toán" },
                                { value: "Cancelled", label: "Đã hủy" },
                            ]}
                        />

                        <label>
                            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                Từ ngày
                            </span>
                            <Input
                                ref={fromDateInputRef}
                                aria-label="Từ ngày"
                                type="date"
                                value={fromDate}
                                onChange={(event) => {
                                    setFromDate(event.target.value);
                                    if (filterError) setFilterError("");
                                }}
                                onInput={() => {
                                    if (filterError) setFilterError("");
                                }}
                            />
                        </label>

                        <label>
                            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                Đến ngày
                            </span>
                            <Input
                                ref={toDateInputRef}
                                aria-label="Đến ngày"
                                type="date"
                                value={toDate}
                                onChange={(event) => {
                                    setToDate(event.target.value);
                                    if (filterError) setFilterError("");
                                }}
                                onInput={() => {
                                    if (filterError) setFilterError("");
                                }}
                            />
                        </label>
                    </div>

                    {filterError ? (
                        <p
                            role="alert"
                            className="border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                        >
                            {filterError}
                        </p>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button type="button" variant="outline" className="h-10" onClick={resetFilters}>
                            Đặt lại
                        </Button>
                        <Button type="submit" className="h-10">
                            Lọc
                        </Button>
                    </div>
                </form>

                {listLoading ? (
                    <div className="flex items-center justify-center space-x-2 p-12 text-slate-500">
                        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
                        <span className="text-sm">Đang tải danh sách đơn thuốc...</span>
                    </div>
                ) : listError ? (
                    <div className="p-8 text-center text-sm text-red-600">{listError}</div>
                ) : rows.length ? (
                    <>
                        <PortalTable
                            caption="Đơn thuốc của bác sĩ"
                            columns={[
                                "Mã đơn",
                                "Bệnh nhân",
                                "BHYT",
                                "Trạng thái",
                                "Ngày kê đơn",
                                "Thao tác",
                            ]}
                            rows={rows}
                        />
                        <PortalPagination
                            page={safePage}
                            pageSize={pageSize}
                            totalItems={totalItems}
                            onPageChange={setPage}
                            onPageSizeChange={(value) => {
                                setPageSize(value);
                                setPage(1);
                            }}
                            alwaysVisible
                        />
                    </>
                ) : (
                    <p className="p-10 text-center text-sm text-muted-foreground">
                        Không tìm thấy đơn thuốc nào trong khoảng ngày đã chọn.
                    </p>
                )}
            </PortalSection>

            {/* Cửa sổ Modal Chi tiết đơn thuốc */}
            <PrescriptionDetailModal
                isOpen={isModalOpen}
                data={detailData}
                isLoading={detailLoading}
                error={detailError}
                onClose={() => {
                    detailAbortRef.current?.abort();
                    setIsModalOpen(false);
                    setDetailData(null);
                    setDetailError(null);
                }}
                onCancel={handleCancelPrescription}
                onEdit={
                    detailData?.appointment?.uuid
                        ? (detail) => {
                            setIsModalOpen(false);
                            router.push(`/noi-bo/trang-tong/ca-kham/${detail.appointment!.uuid}`);
                        }
                        : undefined
                }
                onViewAppointment={(appointmentUuid) => {
                    setIsModalOpen(false);
                    router.push(`/noi-bo/trang-tong/ca-kham/${appointmentUuid}`);
                }}
            />

            {/* Thông báo chọn ca khám khi nhấn Thêm đơn thuốc */}
            <Dialog open={isAddPromptOpen} onOpenChange={setIsAddPromptOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Thông báo</DialogTitle>
                        <DialogDescription>
                            Vui lòng chọn ca khám để tiến hành kê đơn thuốc.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setIsAddPromptOpen(false)}
                        >
                            Hủy
                        </Button>
                        <Button type="button" onClick={handleNavigateToSchedule}>
                            OK
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

function FilterSelect({
    label,
    value,
    options,
    onChange,
}: {
    label: string;
    value: string;
    options: Array<{ value: string; label: string }>;
    onChange: (value: string) => void;
}) {
    return (
        <label>
            <span className="sr-only">{label}</span>
            <select
                aria-label={label}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                className="h-10 w-full rounded-md border bg-white px-3 text-sm"
            >
                {options.map((option) => (
                    <option key={option.value} value={option.value}>
                        {option.label}
                    </option>
                ))}
            </select>
        </label>
    );
}
