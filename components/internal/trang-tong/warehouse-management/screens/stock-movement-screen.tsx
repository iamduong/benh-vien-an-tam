"use client";

import { ArrowDownToLine, ArrowUpFromLine, Check, Eye, FileDown, Pencil, Search, ClipboardList, ClipboardCheck, CircleDollarSign, ClipboardX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { MetricCard, MetricGrid, INTERNAL_PAGE_SIZE, PortalPageHeader, PortalPagination, PortalSection, PortalTable, StatusPill } from "@/components/internal/portal-ui";
import { useToast } from "@/components/toast/toast-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { warehouseService, type WarehouseInventory, type WarehouseOptions, type WarehouseTicket } from "@/lib/services/warehouse/WarehouseService";
import { compareTickets, Empty, FilterSelect, printTicket, TicketDetail, TicketForm, ticketCode, ticketTotal, type DraftLine } from "../warehouse-ticket-ui";

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });
type MovementFilters = {
  query: string;
  status: string;
  provider: string;
  medicine: string;
  sort: string;
  fromDate: string;
  toDate: string;
};
const initialFilters: MovementFilters = {
  query: "",
  status: "all",
  provider: "all",
  medicine: "all",
  sort: "newest",
  fromDate: "",
  toDate: "",
};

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

export function StockMovementScreen({ kind, reviewOnly = false }: { kind: "imports" | "exports"; reviewOnly?: boolean }) {
  const isImport = kind === "imports";
  const { success, error: showError } = useToast();
  const [tickets, setTickets] = useState<WarehouseTicket[]>([]);
  const [options, setOptions] = useState<WarehouseOptions>({ medicines: [], providers: [] });
  const [inventory, setInventory] = useState<WarehouseInventory[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingUuid, setEditingUuid] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<WarehouseTicket | null>(null);
  const [providerUuid, setProviderUuid] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [medicineFilter, setMedicineFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [filterError, setFilterError] = useState("");
  const fromDateInputRef = useRef<HTMLInputElement>(null);
  const toDateInputRef = useRef<HTMLInputElement>(null);
  const [appliedFilters, setAppliedFilters] = useState<MovementFilters>(initialFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);

  const load = useCallback(async (signal?: AbortSignal) => { const [ticketResponse, optionResponse, inventoryResponse] = await Promise.all([isImport ? warehouseService.getImports(signal) : warehouseService.getExports(signal), warehouseService.getOptions(signal), warehouseService.getInventory(signal)]); setTickets(ticketResponse.data); setOptions(optionResponse.data); setInventory(inventoryResponse.data); }, [isImport]);
  useEffect(() => { const controller = new AbortController(); void Promise.resolve().then(() => load(controller.signal)); return () => controller.abort(); }, [load]);

  const filteredTickets = useMemo(() => {
    const normalizedQuery = appliedFilters.query.toLocaleLowerCase("vi");
    const parsedFrom = appliedFilters.fromDate ? parseFilterDate(appliedFilters.fromDate) : null;
    const parsedTo = appliedFilters.toDate ? parseFilterDate(appliedFilters.toDate) : null;
    const fromStartMs = parsedFrom ? parsedFrom.getTime() : null;
    const toEndMs = parsedTo
      ? new Date(parsedTo.getFullYear(), parsedTo.getMonth(), parsedTo.getDate(), 23, 59, 59, 999).getTime()
      : null;

    return tickets
      .filter((ticket) => {
        if (fromStartMs !== null || toEndMs !== null) {
          const createdAtMs = new Date(ticket.createdAt).getTime();
          if (Number.isNaN(createdAtMs)) return false;
          if (fromStartMs !== null && createdAtMs < fromStartMs) return false;
          if (toEndMs !== null && createdAtMs > toEndMs) return false;
        }
        const searchable = `${ticket.uuid} ${ticket.providerName ?? ""} ${ticket.note} ${ticket.details.map((item) => item.medicineName).join(" ")}`.toLocaleLowerCase("vi");
        return (!normalizedQuery || searchable.includes(normalizedQuery)) &&
          (appliedFilters.status === "all" || ticket.status === appliedFilters.status) &&
          (appliedFilters.provider === "all" || ticket.providerUuid === appliedFilters.provider) &&
          (appliedFilters.medicine === "all" || ticket.details.some((item) => item.medicineUuid === appliedFilters.medicine));
      })
      .sort((left, right) => compareTickets(left, right, appliedFilters.sort));
  }, [appliedFilters, tickets]);
  const totalPages = Math.max(1, Math.ceil(filteredTickets.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedTickets = filteredTickets.slice((safePage - 1) * pageSize, safePage * pageSize);
  const pendingCount = tickets.filter((ticket) => ticket.status === "Pending").length;
  const canceledCount = tickets.filter((ticket) => ticket.status === "Cancelled").length;

  const confirmedValue = tickets.filter((ticket) => ticket.status === "Confirmed").reduce((sum, ticket) => sum + ticketTotal(ticket), 0);

  function resetForm() {
    setShowForm(false);
    setEditingUuid(null);
    setProviderUuid("");
    setNote("");
    setLines([]);
  }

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
      query: query.trim(),
      status: statusFilter,
      provider: providerFilter,
      medicine: medicineFilter,
      sort,
      fromDate,
      toDate,
    });
  }

  function resetFilters() {
    setQuery(initialFilters.query);
    setStatusFilter(initialFilters.status);
    setProviderFilter(initialFilters.provider);
    setMedicineFilter(initialFilters.medicine);
    setSort(initialFilters.sort);
    setFromDate(initialFilters.fromDate);
    setToDate(initialFilters.toDate);
    if (fromDateInputRef.current) fromDateInputRef.current.value = "";
    if (toDateInputRef.current) toDateInputRef.current.value = "";
    setFilterError("");
    setAppliedFilters(initialFilters);
    setPage(1);
  }

  function startCreate() {
    setEditingUuid(null);
    setProviderUuid(options.providers[0]?.uuid ?? "");
    setNote("");
    setLines([]);
    setShowForm(true);
  }

  function startEdit(ticket: WarehouseTicket) {
    if (ticket.status !== "Pending") return;
    setEditingUuid(ticket.uuid);
    setProviderUuid(isImport ? ticket.providerUuid ?? "" : "");
    setNote(ticket.note);
    setLines(ticket.details.map((item) => ({ medicineUuid: item.medicineUuid, quantity: item.quantity, price: item.price })));
    setShowForm(true);
    setSelectedTicket(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lines.length) return;
    if (lines.some((line) => !Number.isInteger(line.quantity) || line.quantity < 1 || !Number.isFinite(line.price) || line.price < 0)) {
      showError("Dữ liệu phiếu chưa hợp lệ", "Vui lòng nhập số lượng (tối thiểu 1) và đơn giá hợp lệ cho tất cả thuốc.");
      return;
    }
    if (new Set(lines.map((line) => line.medicineUuid)).size !== lines.length) {
      showError("Dữ liệu phiếu chưa hợp lệ", "Không được thêm trùng thuốc trong cùng một phiếu.");
      return;
    }
    if (!isImport && lines.some((line) => line.quantity > (inventory.find((stock) => stock.medicineUuid === line.medicineUuid)?.quantity ?? 0))) {
      showError("Số lượng xuất không hợp lệ", "Số lượng xuất không được vượt quá tồn kho hiện tại.");
      return;
    }
    setBusy(true);
    try {
      if (isImport) {
        const payload = { providerUuid: providerUuid || options.providers[0]?.uuid || "", note, details: lines };
        if (editingUuid) await warehouseService.updateImport(editingUuid, payload);
        else await warehouseService.createImport(payload);
      } else {
        const payload = { note, details: lines };
        if (editingUuid) await warehouseService.updateExport(editingUuid, payload);
        else await warehouseService.createExport(payload);
      }
      await load();
      success(
        editingUuid ? "Cập nhật phiếu thành công" : "Tạo phiếu thành công",
        editingUuid ? `Đã cập nhật phiếu ${isImport ? "nhập" : "xuất"} đang chờ xác nhận.` : `Đã tạo phiếu ${isImport ? "nhập" : "xuất"} ở trạng thái chờ xác nhận.`,
      );
      resetForm();
    } catch {
      showError("Không thể lưu phiếu", "Vui lòng kiểm tra dữ liệu và thử lại.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelTicket(ticket: WarehouseTicket) {
    const action = reviewOnly ? "Từ chối" : "Hủy";
    if (!window.confirm(`${action} phiếu ${ticketCode(ticket, isImport)}?`)) return;
    setBusy(true);
    try {
      if (reviewOnly) await warehouseService.reject(kind, ticket.uuid);
      else await warehouseService.cancel(kind, ticket.uuid);
      await load();
      setSelectedTicket(null);
      success(`${action} phiếu thành công`, "Số lượng tồn kho được giữ nguyên.");
    } catch {
      showError("Không thể cập nhật phiếu", "Vui lòng tải lại danh sách và thử lại.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmTicket(ticket: WarehouseTicket) {
    const inventoryAction = isImport ? "cộng số lượng vào tồn kho" : "trừ số lượng khỏi tồn kho";
    if (!window.confirm(`Duyệt phiếu ${ticketCode(ticket, isImport)}? Thao tác này sẽ ${inventoryAction} và không thể hoàn tác.`)) return;
    setBusy(true);
    try {
      await warehouseService.confirm(kind, ticket.uuid);
      await load();
      setSelectedTicket(null);
      success("Duyệt phiếu thành công", `Đã duyệt phiếu ${isImport ? "nhập" : "xuất"} và cập nhật tồn kho.`);
    } catch {
      showError(
        `Không thể duyệt phiếu ${isImport ? "nhập" : "xuất"}`,
        isImport
          ? "Dữ liệu có thể đã được thay đổi, vui lòng tải lại."
          : "Vui lòng kiểm tra số lượng tồn kho và thử lại.",
      );
    } finally {
      setBusy(false);
    }
  }

  const rows = paginatedTickets.map((ticket) => [
    <div key={`${ticket.uuid}-code`}><p className="font-mono font-semibold text-[#173b57]">{ticketCode(ticket, isImport)}</p><p className="mt-1 text-xs text-muted-foreground">Tạo {dateTime.format(new Date(ticket.createdAt))}</p></div>,
    isImport ? ticket.providerName || "—" : "Kho thuốc bệnh viện",
    <div key={`${ticket.uuid}-details`} className="max-w-96 whitespace-normal"><p className="font-medium">{ticket.details[0]?.medicineName ?? "Chưa có mặt hàng"}{ticket.details.length > 1 ? ` và ${ticket.details.length - 1} thuốc khác` : ""}</p><p className="mt-1 text-xs text-muted-foreground">{ticket.details.reduce((sum, item) => sum + item.quantity, 0)} đơn vị · {ticket.details.length} mặt hàng</p></div>,
    <span key={`${ticket.uuid}-total`} className="font-semibold">{money.format(ticketTotal(ticket))}</span>,
    <TicketPill key={`${ticket.uuid}-status`} status={ticket.status} />,
    <div key={`${ticket.uuid}-actions`} className="flex min-w-max flex-wrap gap-1">
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Xem chi tiết" title="Xem chi tiết" onClick={() => setSelectedTicket(ticket)}><Eye /></Button>
      {ticket.status === "Pending" && !reviewOnly ? <Button type="button" size="icon-sm" variant="ghost" aria-label="Chỉnh sửa phiếu" title="Chỉnh sửa phiếu" disabled={busy} onClick={() => startEdit(ticket)}><Pencil /></Button> : null}
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Xuất file PDF" title="Xuất file PDF" onClick={() => printTicket(ticket, isImport)}><FileDown /></Button>
      {ticket.status === "Pending" ? <Button type="button" size="sm" disabled={busy} onClick={() => void confirmTicket(ticket)}><Check />Duyệt</Button> : null}
      {ticket.status === "Pending" ? <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void cancelTicket(ticket)}>{reviewOnly ? "Từ chối" : "Hủy"}</Button> : null}
    </div>,
  ]);

  return <div className="space-y-6">
    <PortalPageHeader eyebrow="Nghiệp vụ kho" title={isImport ? "Nhập hàng" : "Xuất hàng"} description={reviewOnly ? "Xem, duyệt hoặc từ chối phiếu của chi nhánh." : "Tạo và quản lý phiếu thuốc."} actions={reviewOnly ? undefined : <Button onClick={startCreate}>{isImport ? <ArrowDownToLine /> : <ArrowUpFromLine />}{isImport ? "Tạo phiếu nhập" : "Tạo phiếu xuất"}</Button>} />
    <MetricGrid >
      <MetricCard label="Tổng số phiếu" value={String(tickets.length)} detail={`${filteredTickets.length} phiếu phù hợp bộ lọc`} icon={<ClipboardList className="size-5" />} />
      <MetricCard label="Chờ xác nhận" value={String(pendingCount)} detail={reviewOnly ? "Có thể duyệt hoặc từ chối" : "Có thể chỉnh sửa, duyệt hoặc hủy"} tone={pendingCount ? "amber" : "green"} icon={<ClipboardCheck className="size-5" />} />
      <MetricCard label="Hủy" value={String(canceledCount)} detail="Phiếu đã bị hủy" tone="red" icon={<ClipboardX className="size-5" />} />
      <MetricCard label="Giá trị đã xác nhận" value={money.format(confirmedValue)} detail="Đã được ghi nhận vào tồn kho" icon={<CircleDollarSign className="size-5" />} />
    </MetricGrid>

    {showForm ? <TicketForm key={editingUuid ?? "new"} isImport={isImport} editing={Boolean(editingUuid)} busy={busy} options={options} inventory={inventory} providerUuid={providerUuid} setProviderUuid={setProviderUuid} note={note} setNote={setNote} lines={lines} setLines={setLines} onCancel={resetForm} onSubmit={saveTicket} /> : null}
    {selectedTicket ? <TicketDetail ticket={selectedTicket} isImport={isImport} busy={busy} onClose={() => setSelectedTicket(null)} onPrint={() => printTicket(selectedTicket, isImport)} onEdit={selectedTicket.status === "Pending" && !reviewOnly ? () => startEdit(selectedTicket) : undefined} onConfirm={selectedTicket.status === "Pending" ? () => void confirmTicket(selectedTicket) : undefined} onCancelTicket={selectedTicket.status === "Pending" ? () => void cancelTicket(selectedTicket) : undefined} cancelLabel={reviewOnly ? "Từ chối" : "Hủy"} /> : null}
    <PortalSection title={`Danh sách phiếu ${isImport ? "nhập" : "xuất"}`} description={`${filteredTickets.length} / ${tickets.length} phiếu`}>
      <form onSubmit={applyFilters} noValidate className="space-y-3 border-b bg-[#fbfdfe] p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4 xl:items-end">
          <label className="relative"><span className="sr-only">Tìm phiếu</span><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Mã phiếu, tên thuốc, nhà cung cấp..." className="pl-9" /></label>
          <FilterSelect label="Trạng thái" value={statusFilter} onChange={setStatusFilter} options={[{ value: "all", label: "Tất cả trạng thái" }, { value: "Pending", label: "Chờ xác nhận" }, { value: "Confirmed", label: "Đã xác nhận" }, { value: "Rejected", label: "Đã từ chối" }, { value: "Cancelled", label: "Đã hủy" }]} />
          {isImport ? <FilterSelect label="Nhà cung cấp" value={providerFilter} onChange={setProviderFilter} options={[{ value: "all", label: "Tất cả nhà cung cấp" }, ...options.providers.map((item) => ({ value: item.uuid, label: item.name }))]} /> : null}
          <FilterSelect label="Thuốc" value={medicineFilter} onChange={setMedicineFilter} options={[{ value: "all", label: "Tất cả thuốc" }, ...options.medicines.map((item) => ({ value: item.uuid, label: item.name }))]} />
          {!isImport ? <FilterSelect label="Sắp xếp" value={sort} onChange={setSort} options={[{ value: "newest", label: "Mới nhất" }, { value: "oldest", label: "Cũ nhất" }, { value: "total-desc", label: "Giá trị cao → thấp" }, { value: "total-asc", label: "Giá trị thấp → cao" }, { value: "medicine", label: "Tên thuốc A → Z" }, { value: "status", label: "Trạng thái" }]} /> : null}
          <label>
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Từ ngày</span>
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
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Đến ngày</span>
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
          <p role="alert" className="border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {filterError}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" className="h-10" onClick={resetFilters}>Đặt lại</Button>
          <Button type="submit" className="h-10">Lọc</Button>
        </div>
      </form>
      {rows.length ? <PortalTable caption="Phiếu kho" columns={["Mã phiếu", isImport ? "Nhà cung cấp" : "Xuất từ", "Mặt hàng", "Tổng giá trị", "Trạng thái", "Thao tác"]} rows={rows} /> : <Empty />}
      <PortalPagination page={safePage} pageSize={pageSize} totalItems={filteredTickets.length} onPageChange={setPage} onPageSizeChange={(value) => { setPageSize(value); setPage(1); }} alwaysVisible />
    </PortalSection>
  </div>;
}

function TicketPill({ status }: { status: WarehouseTicket["status"] }) {
  if (status === "Rejected") return <StatusPill tone="red">Đã từ chối</StatusPill>;
  return <StatusPill tone={status === "Confirmed" ? "green" : status === "Cancelled" ? "red" : "amber"}>{status === "Confirmed" ? "Đã xác nhận" : status === "Cancelled" ? "Đã hủy" : "Chờ xác nhận"}</StatusPill>;
}
