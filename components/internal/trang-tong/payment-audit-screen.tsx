"use client";

import { Search, WalletCards, Banknote, Clock3, ReceiptText } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import {
  MetricCard,
  MetricGrid,
  INTERNAL_PAGE_SIZE,
  PortalPageHeader,
  PortalPagination,
  PortalSection,
  PortalTable,
  StatusPill,
} from "@/components/internal/portal-ui";
import { ErrorState, LoadingState } from "@/components/shared/data-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  paymentAuditService,
  type PaymentTransactionLog,
  type PaymentTransactionStats,
} from "@/lib/services/payment/PaymentAuditService";

type Filters = {
  search: string;
  method: string;
  from: string;
  to: string;
  type: string;
  status: string;
};

const defaultFilters: Filters = {
  search: "",
  method: "",
  from: "",
  to: "",
  type: "",
  status: "",
};

const statusLabels: Record<string, string> = {
  Pending: "Đang chờ",
  Paid: "Đã thanh toán",
  Failed: "Thất bại",
};

const methodLabels: Record<string, string> = {
  Cash: "Tiền mặt",
  Transfer: "Chuyển khoản",
};

const typeLabels: Record<string, string> = {
  Appointment: "Lịch khám",
  Prescription: "Đơn thuốc",
};

const emptyStats: PaymentTransactionStats = {
  totalCount: 0,
  paidCount: 0,
  pendingCount: 0,
  failedCount: 0,
  totalAmount: 0,
  paidAmount: 0,
  pendingAmount: 0,
  cashAmount: 0,
  transferAmount: 0,
};

export function PaymentAuditScreen() {
  const [items, setItems] = useState<PaymentTransactionLog[]>([]);
  const [stats, setStats] = useState(emptyStats);
  const [filterDraft, setFilterDraft] = useState(defaultFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load(nextFilters: Filters) {
    setLoading(true);
    setError("");
    try {
      const response = await paymentAuditService.getTransactions({
        search: nextFilters.search.trim() || undefined,
        method: nextFilters.method || undefined,
        from: nextFilters.from || undefined,
        to: nextFilters.to || undefined,
        type: nextFilters.type || undefined,
        status: nextFilters.status || undefined,
      });
      setItems(response.data.data.items);
      setStats(response.data.data.stats);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Không thể tải nhật ký thanh toán.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(defaultFilters);
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    void load(filterDraft);
  }

  function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilterDraft(defaultFilters);
    setPage(1);
    void load(defaultFilters);
  }

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedItems = items.slice((safePage - 1) * pageSize, safePage * pageSize);

  const rows = paginatedItems.map((item) => [
    <span key={`${item.uuid}-date`} className="whitespace-nowrap">{formatDate(item.createdAt)}</span>,
    <div key={`${item.uuid}-patient`}>
      <p className="font-medium">{item.patientName || "-"}</p>
      <p className="text-xs text-muted-foreground">{typeLabels[item.appointmentUuid ? "Appointment" : "Prescription"] ?? "-"}</p>
    </div>,
    methodLabels[item.method] ?? item.method,
    <span key={`${item.uuid}-amount`} className="font-semibold">{formatMoney(item.amount)}</span>,
    <span key={`${item.uuid}-code`} className="font-mono text-xs">{item.code}</span>,
    <span key={`${item.uuid}-ref`} className="font-mono text-xs">{item.referenceCode || "-"}</span>,
    <StatusPill key={`${item.uuid}-status`} tone={item.status === "Paid" ? "green" : item.status === "Failed" ? "red" : "amber"}>
      {statusLabels[item.status] ?? item.status}
    </StatusPill>,
  ]);

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Quản trị hệ thống"
        title="Nhật ký thanh toán"
        description="Theo dõi, tra cứu và đối soát các giao dịch thanh toán trong hệ thống."
      />

      <MetricGrid>
        <MetricCard
          label="Tổng giao dịch"
          value={String(stats.totalCount)}
          detail={`${stats.paidCount} giao dịch đã thanh toán`}
          icon={<ReceiptText className="size-5" />}
        />
        <MetricCard
          label="Tổng giá trị"
          value={formatMoney(stats.totalAmount)}
          detail={`${formatMoney(stats.paidAmount)} đã thanh toán`}
          icon={<WalletCards className="size-5" />}
          tone="cyan"
        />
        <MetricCard
          label="Tiền mặt"
          value={formatMoney(stats.cashAmount)}
          detail="Theo bộ lọc hiện tại"
          icon={<Banknote className="size-5" />}
          tone="green"
        />
        <MetricCard
          label="Đang chờ"
          value={String(stats.pendingCount)}
          detail={formatMoney(stats.pendingAmount)}
          icon={<Clock3 className="size-5" />}
          tone="amber"
        />
      </MetricGrid>

      <PortalSection title="Danh sách giao dịch" description={`${stats.totalCount} kết quả theo bộ lọc hiện tại`}>
        <form
          className="border-b bg-[#fbfdfe] p-4"
          onSubmit={submit}
          onReset={reset}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="relative min-w-0 lg:col-span-2">
              <span className="sr-only">Tìm giao dịch</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filterDraft.search}
                onChange={(event) => setFilterDraft({ ...filterDraft, search: event.target.value })}
                placeholder="Mã giao dịch, mã tham chiếu hoặc bệnh nhân"
                className="h-9 w-full pl-9"
              />
            </label>
            <select aria-label="Lọc loại tiền" value={filterDraft.method} onChange={(event) => setFilterDraft({ ...filterDraft, method: event.target.value })} className="h-9 rounded-md border bg-white px-3 text-sm">
              <option value="">Tất cả loại tiền</option>
              <option value="Cash">Tiền mặt</option>
              <option value="Transfer">Chuyển khoản</option>
            </select>
            <select aria-label="Lọc loại thanh toán" value={filterDraft.type} onChange={(event) => setFilterDraft({ ...filterDraft, type: event.target.value })} className="h-9 rounded-md border bg-white px-3 text-sm">
              <option value="">Tất cả loại thanh toán</option>
              <option value="Appointment">Lịch khám</option>
              <option value="Prescription">Đơn thuốc</option>
            </select>
            <div className="grid grid-cols-2 gap-3 lg:col-span-2">
              <input aria-label="Từ ngày" type="date" value={filterDraft.from} onChange={(event) => setFilterDraft({ ...filterDraft, from: event.target.value })} className="h-9 min-w-0 rounded-md border bg-white px-3 text-sm" />
              <input aria-label="Tới ngày" type="date" value={filterDraft.to} onChange={(event) => setFilterDraft({ ...filterDraft, to: event.target.value })} className="h-9 min-w-0 rounded-md border bg-white px-3 text-sm" />
            </div>
            <select aria-label="Lọc trạng thái" value={filterDraft.status} onChange={(event) => setFilterDraft({ ...filterDraft, status: event.target.value })} className="h-9 rounded-md border bg-white px-3 text-sm">
              <option value="">Tất cả trạng thái</option>
              <option value="Pending">Đang chờ</option>
              <option value="Paid">Đã thanh toán</option>
              <option value="Failed">Thất bại</option>
            </select>
            <div className="flex gap-3">
              <Button type="submit" className="h-9 flex-1">Lọc</Button>
              <Button type="reset" variant="outline" className="h-9 flex-1">Đặt lại</Button>
            </div>
          </div>
        </form>

        {loading ? <LoadingState label="Đang tải nhật ký thanh toán" /> : error ? <ErrorState message={error} /> : items.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">Chưa có giao dịch phù hợp.</p>
        ) : (
          <>
            <PortalTable
              caption="Nhật ký giao dịch thanh toán"
              columns={["Thời gian", "Đối tượng", "Loại tiền", "Số tiền", "Mã nội dung", "Mã tham chiếu", "Trạng thái"]}
              rows={rows}
            />
            <PortalPagination
              page={safePage}
              pageSize={pageSize}
              totalItems={items.length}
              onPageChange={setPage}
              onPageSizeChange={(value) => { setPageSize(value); setPage(1); }}
              alwaysVisible
            />
          </>
        )}
      </PortalSection>
    </div>
  );
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(value);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}
