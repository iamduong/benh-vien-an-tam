"use client";

import { CheckCircle2, Eye, PauseCircle, Pencil, Plus, Search, Trash2, Truck } from "lucide-react";
import { Switch } from "@base-ui/react/switch";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { INTERNAL_PAGE_SIZE, MetricCard, MetricGrid, PortalPageHeader, PortalPagination, PortalSection, PortalTable, StatusPill } from "@/components/internal/portal-ui";
import { useToast } from "@/components/toast/toast-context";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { warehouseService, type WarehouseProvider } from "@/lib/services/warehouse/WarehouseService";
import { Empty, Field } from "../warehouse-ticket-ui";

const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });
type ProviderDraft = { uuid?: string; name: string; address: string; hotline: string; status: "Active" | "InActive" };
type ProviderFilters = { query: string; status: string; visibility: string };
const emptyProvider: ProviderDraft = { name: "", address: "", hotline: "", status: "Active" };
const initialFilters: ProviderFilters = { query: "", status: "all", visibility: "current" };

export function ProviderManagementScreen() {
  const [items, setItems] = useState<WarehouseProvider[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [visibility, setVisibility] = useState("current");
  const [appliedFilters, setAppliedFilters] = useState<ProviderFilters>(initialFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);
  const [draft, setDraft] = useState<ProviderDraft | null>(null);
  const [busyUuid, setBusyUuid] = useState("");
  const { success, error: showError } = useToast();

  const load = useCallback(async (signal?: AbortSignal) => setItems((await warehouseService.getProviders(true, signal)).data), []);
  useEffect(() => { const controller = new AbortController(); void Promise.resolve().then(() => load(controller.signal)); return () => controller.abort(); }, [load]);

  const filtered = items.filter((item) => {
    const deleted = Boolean(item.deletedAt);
    return (!appliedFilters.query || `${item.name} ${item.address} ${item.hotline}`.toLocaleLowerCase("vi").includes(appliedFilters.query.toLocaleLowerCase("vi"))) &&
      (appliedFilters.status === "all" || item.status === appliedFilters.status) &&
      (appliedFilters.visibility === "all" || (appliedFilters.visibility === "deleted" ? deleted : !deleted));
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!draft) return;
    const name = draft.name.trim();
    const address = draft.address.trim();
    const hotline = draft.hotline.trim();
    if (!name || !address || !hotline || !draft.status) {
      showError("Thông tin chưa đầy đủ", "Vui lòng nhập đầy đủ tên, số điện thoại, địa chỉ và trạng thái.");
      return;
    }
    if (!/^\d{10,16}$/.test(hotline)) {
      showError("Số điện thoại không hợp lệ", "Số điện thoại phải gồm từ 10 đến 16 chữ số.");
      return;
    }
    setBusyUuid(draft.uuid ?? "new");
    try {
      const payload = { name, address, hotline, status: draft.status };
      if (draft.uuid) await warehouseService.updateProvider(draft.uuid, payload);
      else await warehouseService.createProvider(payload);
      await load(); setDraft(null);
      success("Đã lưu nhà cung cấp", "Thông tin nhà cung cấp đã được cập nhật.");
    } catch {
      showError("Không thể lưu nhà cung cấp", "Vui lòng thử lại.");
    } finally {
      setBusyUuid("");
    }
  }
  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setAppliedFilters({ query: query.trim(), status, visibility });
  }
  function resetFilters() {
    setQuery(initialFilters.query);
    setStatus(initialFilters.status);
    setVisibility(initialFilters.visibility);
    setAppliedFilters(initialFilters);
    setPage(1);
  }
  async function updateStatus(item: WarehouseProvider, checked: boolean) {
    setBusyUuid(item.uuid);
    try {
      await warehouseService.updateProvider(item.uuid, {
        name: item.name,
        address: item.address,
        hotline: item.hotline,
        status: checked ? "Active" : "InActive",
      });
      await load();
      success(checked ? "Đã bật nhà cung cấp" : "Đã tạm ngưng nhà cung cấp", "Trạng thái đã được cập nhật.");
    } catch {
      showError("Không thể cập nhật trạng thái", "Vui lòng thử lại.");
    } finally {
      setBusyUuid("");
    }
  }

  const rows = paginated.map((item) => [
    <span key={`${item.uuid}-name`} className="font-semibold">{item.name}</span>,
    <span key={`${item.uuid}-hotline`}>{item.hotline}</span>,
    <span key={`${item.uuid}-invoice`} className="font-medium">{item.invoiceCount ?? 0}</span>,
    item.deletedAt ? <StatusPill key={`${item.uuid}-status`} tone="red">Đã xóa</StatusPill> : (
      <div key={`${item.uuid}-status`} className="flex items-center gap-2 whitespace-nowrap">
        <Switch.Root aria-label={`Trạng thái nhà cung cấp ${item.name}`} checked={item.status === "Active"} disabled={busyUuid === item.uuid} onCheckedChange={(checked) => void updateStatus(item, checked)} className="group inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-slate-300 p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-[checked]:bg-primary data-[disabled]:cursor-wait data-[disabled]:opacity-60">
          <Switch.Thumb className="size-5 rounded-full bg-white shadow-sm transition-transform group-data-[checked]:translate-x-5" />
        </Switch.Root>
      </div>
    ),
    dateTime.format(new Date(item.updatedAt)),
    <div key={`${item.uuid}-actions`} className="flex gap-1">
       {!item.deletedAt ? <Button type="button" size="sm" variant="outline" aria-label={`Sửa ${item.name}`} disabled={busyUuid === item.uuid} onClick={() => setDraft({ uuid: item.uuid, name: item.name, address: item.address, hotline: item.hotline, status: item.status })}><Pencil />Sửa</Button> : null}
       <Link href={`/noi-bo/trang-tong/nha-cung-cap/${item.uuid}`} aria-label={`Xem chi tiết ${item.name}`} className={buttonVariants({ variant: "outline", size: "sm" })}><Eye />Chi tiết</Link>
    </div>,
  ]);

  const currentItems = items.filter((item) => !item.deletedAt);
  const activeItems = currentItems.filter((item) => item.status === "Active");
  const inactiveItems = currentItems.filter((item) => item.status === "InActive");
  const deletedItems = items.filter((item) => item.deletedAt);

  return <div className="space-y-6">
    <PortalPageHeader eyebrow="Đối tác cung ứng" title="Quản lý nhà cung cấp" description="Thêm, sửa, xóa, khôi phục và thay đổi trạng thái nhà cung cấp." actions={<Button onClick={() => setDraft({ ...emptyProvider })}><Plus />Thêm nhà cung cấp</Button>} />
    <MetricGrid>
      <MetricCard label="Tổng nhà cung cấp" value={String(currentItems.length)} detail="Nhà cung cấp hiện hành" icon={<Truck className="size-5" />} />
      <MetricCard label="Đang hoạt động" value={String(activeItems.length)} detail="Có thể nhập hàng" icon={<CheckCircle2 className="size-5" />} tone="green" />
      <MetricCard label="Tạm ngưng" value={String(inactiveItems.length)} detail="Không sử dụng hiện tại" icon={<PauseCircle className="size-5" />} tone="amber" />
      <MetricCard label="Đã xóa" value={String(deletedItems.length)} detail="Có thể khôi phục" icon={<Trash2 className="size-5" />} tone="red" />
    </MetricGrid>
     {draft ? <PortalSection title={draft.uuid ? "Chỉnh sửa nhà cung cấp" : "Thêm nhà cung cấp"}><form onSubmit={(event) => void save(event)} className="grid gap-4 p-5 sm:grid-cols-2"><Field label="Tên nhà cung cấp"><Input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required minLength={2} /></Field><Field label="Số điện thoại"><Input value={draft.hotline} onChange={(event) => setDraft({ ...draft, hotline: event.target.value.replace(/\D/g, "").slice(0, 16) })} required type="tel" inputMode="numeric" minLength={10} maxLength={16} pattern="[0-9]{10,16}" /></Field><Field label="Địa chỉ" wide><Input value={draft.address} onChange={(event) => setDraft({ ...draft, address: event.target.value })} required minLength={5} /></Field><Field label="Trạng thái" wide><select required value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as "Active" | "InActive" })} className="h-10 w-full rounded-md border px-3"><option value="Active">Hoạt động</option><option value="InActive">Tạm ngưng</option></select></Field><div className="flex gap-2 sm:col-span-2"><Button type="button" variant="outline" onClick={() => setDraft(null)}>Hủy</Button><Button type="submit">Lưu nhà cung cấp</Button></div></form></PortalSection> : null}
    <PortalSection title="Danh sách nhà cung cấp" description={`${filtered.length} kết quả`}>
      <form onSubmit={applyFilters} className="space-y-3 border-b bg-[#fbfdfe] p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(16rem,1fr)_12rem_12rem_auto]">
          <label className="relative"><span className="sr-only">Tìm nhà cung cấp</span><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm tên, địa chỉ, hotline" className="pl-9" /></label>
          <label><span className="sr-only">Trạng thái nhà cung cấp</span><select value={status} onChange={(event) => setStatus(event.target.value)} className="h-10 w-full rounded-md border bg-white px-3"><option value="all">Tất cả trạng thái</option><option value="Active">Hoạt động</option><option value="InActive">Tạm ngưng</option></select></label>
          <label><span className="sr-only">Trạng thái bản ghi</span><select value={visibility} onChange={(event) => setVisibility(event.target.value)} className="h-10 w-full rounded-md border bg-white px-3"><option value="current">Hiện hành</option><option value="deleted">Đã xóa</option><option value="all">Tất cả</option></select></label>
          <div className="flex flex-wrap items-center justify-end gap-2 md:col-span-2 xl:col-span-1">
            <Button type="button" variant="outline" className="h-10" onClick={resetFilters}>Đặt lại</Button>
            <Button type="submit" className="h-10">Lọc</Button>
          </div>
        </div>
      </form>
      {rows.length ? <><PortalTable caption="Nhà cung cấp" columns={["Tên", "Số điện thoại", "Số hóa đơn", "Trạng thái", "Cập nhật", "Thao tác"]} rows={rows} /><PortalPagination page={safePage} pageSize={pageSize} totalItems={filtered.length} onPageChange={setPage} onPageSizeChange={(value) => { setPageSize(value); setPage(1); }} alwaysVisible /></> : <Empty />}
    </PortalSection>
  </div>;
}
