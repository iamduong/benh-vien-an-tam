"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorState, LoadingState } from "@/components/shared/data-state";
import { INTERNAL_PAGE_SIZE, PortalPageHeader, PortalPagination, PortalSection, StatusPill } from "@/components/internal/portal-ui";
import { buttonVariants } from "@/components/ui/button";
import { printTicket, TicketDetail } from "../warehouse-ticket-ui";
import { warehouseService, type WarehouseProviderDetail, type WarehouseTicket } from "@/lib/services/warehouse/WarehouseService";
import { cn } from "@/lib/utils";

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });

export function ProviderDetailScreen({ uuid }: { uuid: string }) {
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "success"; data: WarehouseProviderDetail }
  >({ status: "loading" });
  const [page, setPage] = useState(1);
  const [selectedTicket, setSelectedTicket] = useState<WarehouseTicket | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    warehouseService.getProviderDetail(uuid, controller.signal)
      .then((response) => setState({ status: "success", data: response.data }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error", message: "Không thể tải chi tiết nhà cung cấp." });
      });
    return () => controller.abort();
  }, [uuid]);

  if (state.status === "loading") return <LoadingState label="Đang tải nhà cung cấp" />;
  if (state.status === "error") return <ErrorState message={state.message} />;

  const { provider, imports } = state.data;
  const totalPages = Math.max(1, Math.ceil(imports.length / INTERNAL_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleImports = imports.slice((safePage - 1) * INTERNAL_PAGE_SIZE, safePage * INTERNAL_PAGE_SIZE);
  return (
    <div className="space-y-6">
      <Link href="/noi-bo/trang-tong/nha-cung-cap" className={cn(buttonVariants({ variant: "ghost" }), "-ml-2")}>
        <ArrowLeft aria-hidden="true" /> Quay lại nhà cung cấp
      </Link>
      <PortalPageHeader
        eyebrow="Đối tác cung ứng"
        title={provider.name}
        description="Thông tin nhà cung cấp và lịch sử các phiếu nhập tại bệnh viện hiện tại."
      />
      <PortalSection title="Thông tin nhà cung cấp">
        <dl className="grid gap-5 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Tên nhà cung cấp" value={provider.name} />
          <Detail label="Số điện thoại" value={provider.hotline} />
          <Detail label="Địa chỉ" value={provider.address} />
          <Detail label="Trạng thái" value={<StatusPill tone={provider.status === "Active" ? "green" : "amber"}>{provider.status === "Active" ? "Hoạt động" : "Tạm ngưng"}</StatusPill>} />
          <Detail label="Số phiếu nhập" value={String(provider.invoiceCount ?? imports.length)} />
          <Detail label="Cập nhật" value={dateTime.format(new Date(provider.updatedAt))} />
        </dl>
      </PortalSection>
      <PortalSection title="Lịch sử phiếu nhập" description={`${imports.length} phiếu nhập tại bệnh viện này`}>
        {imports.length ? (
          <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead className="border-b text-xs text-muted-foreground">
                <tr>
                  <th className="px-5 py-3 font-medium">Mã phiếu</th>
                  <th className="px-5 py-3 font-medium">Ngày nhập</th>
                  <th className="px-5 py-3 font-medium">Số mặt hàng</th>
                  <th className="px-5 py-3 font-medium">Tổng tiền</th>
                  <th className="px-5 py-3 font-medium">Trạng thái</th>
                  <th className="px-5 py-3 font-medium">Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {visibleImports.map((ticket) => (
                  <tr key={ticket.uuid} tabIndex={0} role="button" onClick={() => setSelectedTicket(ticket)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedTicket(ticket); } }} className={`cursor-pointer border-b last:border-b-0 hover:bg-muted/40 focus-visible:bg-muted/40 ${selectedTicket?.uuid === ticket.uuid ? "bg-primary/5" : ""}`}>
                    <td className="px-5 py-4 font-mono text-sm">{ticket.uuid}</td>
                    <td className="whitespace-nowrap px-5 py-4">{dateTime.format(new Date(ticket.createdAt))}</td>
                    <td className="px-5 py-4">{ticket.details.length}</td>
                    <td className="whitespace-nowrap px-5 py-4 font-medium">{money.format(ticket.details.reduce((sum, item) => sum + item.quantity * item.price, 0))}</td>
                    <td className="px-5 py-4"><StatusPill tone={ticket.status === "Confirmed" ? "green" : ticket.status === "Cancelled" || ticket.status === "Rejected" ? "red" : "amber"}>{ticketStatusLabel(ticket.status)}</StatusPill></td>
                    <td className="max-w-xs px-5 py-4 text-muted-foreground">{ticket.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PortalPagination page={safePage} pageSize={INTERNAL_PAGE_SIZE} totalItems={imports.length} onPageChange={(nextPage) => { setPage(nextPage); setSelectedTicket(null); }} onPageSizeChange={() => undefined} alwaysVisible />
          </>
        ) : <p className="p-5 text-sm text-muted-foreground">Nhà cung cấp chưa có phiếu nhập tại bệnh viện này.</p>}
      </PortalSection>
      {selectedTicket ? <TicketDetail ticket={selectedTicket} isImport busy={false} onClose={() => setSelectedTicket(null)} onPrint={() => printTicket(selectedTicket, true)} /> : null}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><dt className="text-xs font-medium text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold text-[#173b57]">{value}</dd></div>;
}

function ticketStatusLabel(status: string) {
  if (status === "Confirmed") return "Đã xác nhận";
  if (status === "Cancelled") return "Đã hủy";
  if (status === "Rejected") return "Đã từ chối";
  return "Chờ xác nhận";
}
