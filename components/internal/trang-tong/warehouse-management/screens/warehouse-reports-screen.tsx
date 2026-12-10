"use client";

import { isAxiosError } from "axios";
import { Download, Printer, Search } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { PortalPageHeader, PortalPagination, PortalSection } from "@/components/internal/portal-ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { getMedicineUnitLabel } from "@/lib/medicine-units";
import {
  warehouseService,
  type WarehouseReportFilters,
  type WarehouseReportMovement,
  type WarehouseReportOptions,
  type WarehouseReportPeriod,
  type WarehouseReportTicketType,
  type WarehouseStockCard,
  type WarehouseStockReportRow,
  type WarehouseTicket,
} from "@/lib/services/warehouse/WarehouseService";
import { printTicket, TicketDetail } from "../warehouse-ticket-ui";

type View = "stock" | "movements" | "card";
type Report =
  | { view: "stock"; rows: WarehouseStockReportRow[] }
  | { view: "movements"; rows: WarehouseReportMovement[] }
  | { view: "card"; card: WarehouseStockCard };
type Request = { view: View; filters: WarehouseReportFilters };
type TicketSelection = { uuid: string; type: WarehouseReportTicketType };

const views: Array<{ key: View; label: string }> = [
  { key: "stock", label: "Nhập – xuất – tồn" },
  { key: "movements", label: "Phiếu nhập / xuất" },
  { key: "card", label: "Thẻ kho" },
];
const statusLabels: Record<WarehouseTicket["status"], string> = {
  Pending: "Chờ xác nhận",
  Confirmed: "Đã xác nhận",
  Cancelled: "Đã hủy",
  Rejected: "Từ chối",
};
const stockHeaders = ["Thuốc", "Đơn vị", "Tồn đầu kỳ", "Nhập", "Xuất", "Điều chỉnh", "Tồn cuối kỳ"];
const movementPageSize = 25;
const stockValuationNote = "Giá trị (₫) bằng số lượng nhân đơn giá danh mục hiện tại. Khi đơn giá thay đổi, báo cáo kỳ cũ có thể thay đổi. Hệ thống chưa ghi nhận lịch sử điều chỉnh tồn riêng.";
const numbers = new Intl.NumberFormat("vi-VN");
const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const timestamp = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh",
});
const vietnamDate = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Ho_Chi_Minh",
});

export function WarehouseReportsScreen() {
  const [initialPeriod] = useState(defaultPeriod);
  const [draft, setDraft] = useState<WarehouseReportFilters>(initialPeriod);
  const [request, setRequest] = useState<Request>({ view: "stock", filters: initialPeriod });
  const [movementPage, setMovementPage] = useState(1);
  const [result, setResult] = useState<{ request: Request; report?: Report; error?: string }>();
  const [options, setOptions] = useState<WarehouseReportOptions>();
  const [optionsError, setOptionsError] = useState("");
  const [filterError, setFilterError] = useState("");
  const [outputError, setOutputError] = useState("");
  const [exporting, setExporting] = useState<"xlsx" | "pdf">();
  const [selection, setSelection] = useState<TicketSelection>();
  const [ticketResult, setTicketResult] = useState<{ selection: TicketSelection; ticket?: WarehouseTicket; error?: string }>();
  const printArea = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    warehouseService.getReportOptions(controller.signal)
      .then(({ data }) => setOptions(data))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setOptionsError(reportError(error, "Không tải được danh sách bộ lọc."));
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (request.view === "card" && !request.filters.medicineUuid) return;
    const controller = new AbortController();
    loadReport(request, controller.signal)
      .then((report) => {
        if (!controller.signal.aborted) setResult({ request, report });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ request, error: reportError(error, "Không tải được báo cáo kho.") });
        }
      });
    return () => controller.abort();
  }, [request]);

  useEffect(() => {
    if (!selection) return;
    const controller = new AbortController();
    warehouseService.getReportTicket(selection.type, selection.uuid, controller.signal)
      .then(({ data }) => setTicketResult({ selection, ticket: data }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setTicketResult({ selection, error: reportError(error, "Không tải được chi tiết phiếu.") });
        }
      });
    return () => controller.abort();
  }, [selection]);

  const current = result?.request === request ? result : undefined;
  const stockRows = current?.report?.view === "stock" ? current.report.rows : undefined;
  const hasStockValues = stockRows?.every((row) =>
    [row.openingValue, row.importedValue, row.exportedValue, row.adjustmentValue, row.closingValue]
      .every(Number.isFinite),
  );
  const selectedTicket = ticketResult?.selection === selection ? ticketResult : undefined;
  const { view } = request;
  const providerDisabled = draft.type === "Export";
  const showCardPrompt = view === "card" && !request.filters.medicineUuid;
  const movementPageStart = (movementPage - 1) * movementPageSize;

  function requestReport(nextRequest: Request) {
    setFilterError("");
    setOutputError("");
    setSelection(undefined);
    setMovementPage(1);
    setRequest(nextRequest);
  }

  function switchView(nextView: View) {
    if (nextView === view) return;
    requestReport({ view: nextView, filters: request.filters });
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.from || !draft.to || draft.from > draft.to) {
      setFilterError("Chọn ngày bắt đầu trước hoặc bằng ngày kết thúc.");
      return;
    }
    if (view === "card" && !draft.medicineUuid) {
      setFilterError("Chọn thuốc để xem thẻ kho.");
      return;
    }
    requestReport({ view, filters: { ...draft } });
  }

  function resetFilters() {
    setDraft(initialPeriod);
    requestReport({ view, filters: initialPeriod });
  }

  async function download(format: "xlsx" | "pdf") {
    setOutputError("");
    setExporting(format);
    try {
      const period = stockPeriod(request.filters);
      const file = await warehouseService.exportStockReport(period, format);
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `bao-cao-ton-kho-${period.from}-${period.to}.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (error: unknown) {
      setOutputError(reportError(error, "Không tải được tệp báo cáo."));
    } finally {
      setExporting(undefined);
    }
  }

  function printStock() {
    if (!printArea.current) return;
    const printWindow = window.open("", "_blank", "width=1100,height=760");
    if (!printWindow) {
      setOutputError("Trình duyệt đã chặn cửa sổ in.");
      return;
    }

    printWindow.opener = null;
    const document = printWindow.document;
    document.title = "Báo cáo nhập – xuất – tồn kho";
    document.documentElement.lang = "vi";
    const style = document.createElement("style");
    style.textContent = `
      @page { size: A4 landscape; margin: 14mm }
      body { font: 12px Arial, sans-serif; color: #173b57 }
      h3 { font-size: 22px }
      table { border-collapse: collapse; width: 100%; text-align: left }
      th, td { border: 1px solid #bacbd8; padding: 7px }
      th:nth-child(n+3), td:nth-child(n+3) { text-align: right }
      thead { display: table-header-group }
      tr { break-inside: avoid }
    `;
    document.head.append(style);
    document.body.append(document.importNode(printArea.current, true));
    printWindow.focus();
    printWindow.print();
  }

  return (
    <div className="space-y-6">
      <PortalPageHeader eyebrow="Kho thuốc" title="Báo cáo kho"
        description="Theo dõi nhập, xuất và số dư từng thuốc trong phạm vi bệnh viện." />

      <div role="group" aria-label="Chọn báo cáo" className="flex flex-wrap gap-2">
        {views.map(({ key, label }) => (
          <Button key={key} type="button" variant={view === key ? "default" : "outline"}
            aria-pressed={view === key} onClick={() => switchView(key)}>
            {label}
          </Button>
        ))}
      </div>

      <PortalSection title="Bộ lọc">
        <form onSubmit={applyFilters} className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field label="Từ ngày">
              <Input type="date" required value={draft.from}
                onChange={(event) => setDraft({ ...draft, from: event.target.value })} />
            </Field>
            <Field label="Đến ngày">
              <Input type="date" required min={draft.from || undefined} value={draft.to}
                onChange={(event) => setDraft({ ...draft, to: event.target.value })} />
            </Field>
            <Field label="Thuốc">
              <select className={selectStyle} value={draft.medicineUuid ?? ""} required={view === "card"}
                onChange={(event) => setDraft({ ...draft, medicineUuid: event.target.value || undefined })}>
                <option value="">{view === "card" ? "Chọn thuốc" : "Tất cả thuốc"}</option>
                {options?.medicines.map((medicine) => (
                  <option key={medicine.uuid} value={medicine.uuid}>
                    {medicine.name} ({getMedicineUnitLabel(medicine.unit)})
                  </option>
                ))}
              </select>
            </Field>
            {view === "movements" && <>
              <Field label="Loại phiếu">
                <select className={selectStyle} value={draft.type ?? ""}
                  onChange={(event) => {
                    const type = (event.target.value || undefined) as WarehouseReportFilters["type"];
                    setDraft({ ...draft, type, providerUuid: type === "Export" ? undefined : draft.providerUuid });
                  }}>
                  <option value="">Tất cả</option>
                  <option value="Import">Phiếu nhập</option>
                  <option value="Export">Phiếu xuất</option>
                </select>
              </Field>
              <Field label="Trạng thái">
                <select className={selectStyle} value={draft.status ?? ""}
                  onChange={(event) => setDraft({
                    ...draft, status: (event.target.value || undefined) as WarehouseReportFilters["status"],
                  })}>
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </Field>
              <Field label="Nhà cung cấp (phiếu nhập)">
                <select className={selectStyle} value={draft.providerUuid ?? ""} disabled={providerDisabled}
                  onChange={(event) => setDraft({ ...draft, providerUuid: event.target.value || undefined })}>
                  <option value="">Tất cả nhà cung cấp</option>
                  {options?.providers.map((provider) => <option key={provider.uuid} value={provider.uuid}>{provider.name}</option>)}
                </select>
              </Field>
            </>}
          </div>
          {(filterError || optionsError) && <p role="alert" className="text-sm text-destructive">{filterError || optionsError}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit"><Search /> Xem báo cáo</Button>
            <Button type="button" variant="outline" onClick={resetFilters}>Đặt lại</Button>
          </div>
        </form>
      </PortalSection>

      {outputError && <p role="alert" className="text-sm text-destructive">{outputError}</p>}
      {showCardPrompt && <ReportMessage>Chọn thuốc và khoảng ngày để xem thẻ kho.</ReportMessage>}
      {!showCardPrompt && !current && <ReportMessage>Đang tải báo cáo…</ReportMessage>}
      {current?.error && <ReportMessage error>{current.error}</ReportMessage>}
      {hasStockValues === false && (
        <ReportMessage error>API chưa trả đủ dữ liệu giá trị tồn kho. Vui lòng tải lại báo cáo sau khi cập nhật API.</ReportMessage>
      )}

      {stockRows && hasStockValues && (
        <PortalSection title="Bảng tổng hợp" action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" type="button" onClick={printStock}><Printer /> In báo cáo</Button>
            <Button variant="outline" type="button" disabled={!!exporting} onClick={() => void download("xlsx")}>
              <Download /> {exporting === "xlsx" ? "Đang tải…" : "Excel"}
            </Button>
            <Button variant="outline" type="button" disabled={!!exporting} onClick={() => void download("pdf")}>
              <Download /> {exporting === "pdf" ? "Đang tải…" : "PDF"}
            </Button>
          </div>
        }>
          <div ref={printArea} className="space-y-3 p-5">
            <h3 className="font-semibold">Báo cáo nhập – xuất – tồn kho</h3>
            <p className="text-sm text-muted-foreground">{periodLabel(request.filters)}. {stockValuationNote}</p>
            {stockRows.length ? (
              <ReportTable headers={stockHeaders} numericFrom={2} footer={
                <tr className="border-t bg-slate-50">
                  <th scope="row" colSpan={6} className="px-4 py-3">Tổng giá trị tồn cuối kỳ</th>
                  <Cell numeric strong>{currency.format(stockRows.reduce((sum, row) => sum + row.closingValue, 0))}</Cell>
                </tr>
              }>
                {stockRows.map((row) => (
                  <tr key={row.medicineUuid}>
                    <Cell>{row.medicineName}</Cell><Cell>{getMedicineUnitLabel(row.unit)}</Cell>
                    <Cell numeric>{currency.format(row.openingValue)}</Cell>
                    <Cell numeric>{currency.format(row.importedValue)}</Cell>
                    <Cell numeric>{currency.format(row.exportedValue)}</Cell>
                    <Cell numeric>{currency.format(row.adjustmentValue)}</Cell>
                    <Cell numeric strong>{currency.format(row.closingValue)}</Cell>
                  </tr>
                ))}
              </ReportTable>
            ) : <p className="text-sm text-muted-foreground">Không có dữ liệu trong khoảng ngày đã chọn.</p>}
          </div>
        </PortalSection>
      )}

      {current?.report?.view === "movements" && (
        <PortalSection title="Chi tiết phiếu nhập, xuất" description={periodLabel(request.filters)}>
          {current.report.rows.length ? <>
            <ReportTable headers={["Thời điểm", "Phiếu", "Trạng thái", "Thuốc", "Nhà cung cấp", "Số lượng", "Đơn giá", "Thành tiền"]} numericFrom={5}>
              {current.report.rows.slice(movementPageStart, movementPageStart + movementPageSize).map((row) => (
                <tr key={row.detailUuid}>
                  <Cell>{timestamp.format(new Date(row.occurredAt))}</Cell>
                  <Cell><TicketLink row={row} onSelect={setSelection} /></Cell>
                  <Cell>{statusLabels[row.status]}</Cell>
                  <Cell>{row.medicineName}</Cell>
                  <Cell>{row.providerName ?? "—"}</Cell>
                  <Cell numeric>{numbers.format(row.quantity)} {getMedicineUnitLabel(row.unit)}</Cell>
                  <Cell numeric>{currency.format(row.price)}</Cell>
                  <Cell numeric>{currency.format(row.total)}</Cell>
                </tr>
              ))}
            </ReportTable>
            <PortalPagination page={movementPage} pageSize={movementPageSize}
              totalItems={current.report.rows.length} onPageChange={setMovementPage} />
          </> : <ReportMessage>Không có phiếu phù hợp.</ReportMessage>}
          <p className="px-5 py-3 text-xs text-muted-foreground">Phiếu đã xác nhận lọc theo ngày xác nhận. Các trạng thái khác lọc theo ngày lập.</p>
        </PortalSection>
      )}

      {current?.report?.view === "card" && (
        <StockCard card={current.report.card} period={request.filters} onSelect={setSelection} />
      )}

      <Dialog open={!!selection} onOpenChange={(open) => { if (!open) setSelection(undefined); }}>
        <DialogContent className="sm:max-w-5xl">
          <DialogTitle className="sr-only">Chi tiết phiếu kho</DialogTitle>
          {!selectedTicket && <ReportMessage>Đang tải chi tiết phiếu…</ReportMessage>}
          {selectedTicket?.error && <ReportMessage error>{selectedTicket.error}</ReportMessage>}
          {selectedTicket?.ticket && selection && <div className="pt-7">
            <ReportTicketDetail ticket={selectedTicket.ticket} selection={selection}
              onClose={() => setSelection(undefined)} />
          </div>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ReportTicketDetail({ ticket, selection, onClose }: {
  ticket: WarehouseTicket;
  selection: TicketSelection;
  onClose: () => void;
}) {
  const isImport = selection.type === "Import";
  return <TicketDetail ticket={ticket} isImport={isImport} busy={false}
    onClose={onClose} onPrint={() => printTicket(ticket, isImport)} />;
}

function StockCard({ card, period, onSelect }: {
  card: WarehouseStockCard;
  period: WarehouseReportPeriod;
  onSelect: (selection: TicketSelection) => void;
}) {
  const name = card.medicine.name;
  const unit = getMedicineUnitLabel(card.medicine.unit);
  return (
    <PortalSection title={`Thẻ kho ${name}`} description={`${periodLabel(period)} · Đơn vị ${unit}`}>
      <ReportTable headers={["Thời điểm", "Phiếu", "Nhập", "Xuất", "Điều chỉnh", "Số dư"]} numericFrom={2}>
        <tr className="bg-slate-50">
          <td colSpan={5} className="px-4 py-3 font-semibold">Tồn đầu kỳ</td>
          <Cell numeric strong>{numbers.format(card.openingQuantity)}</Cell>
        </tr>
        {card.entries.map((row) => (
          <tr key={row.detailUuid}>
            <Cell>{timestamp.format(new Date(row.occurredAt))}</Cell>
            <Cell><TicketLink row={row} onSelect={onSelect} /></Cell>
            <Cell numeric>{numbers.format(row.importedQuantity)}</Cell>
            <Cell numeric>{numbers.format(row.exportedQuantity)}</Cell>
            <Cell numeric>{numbers.format(row.adjustmentQuantity)}</Cell>
            <Cell numeric strong>{numbers.format(row.balanceQuantity)}</Cell>
          </tr>
        ))}
        <tr className="bg-slate-50">
          <td colSpan={5} className="px-4 py-3 font-semibold">Tồn cuối kỳ</td>
          <Cell numeric strong>{numbers.format(card.closingQuantity)}</Cell>
        </tr>
      </ReportTable>
      {!card.entries.length && <ReportMessage>Thuốc này không phát sinh nhập hoặc xuất trong kỳ.</ReportMessage>}
    </PortalSection>
  );
}

function TicketLink({ row, onSelect }: {
  row: Pick<WarehouseReportMovement, "ticketUuid" | "type">;
  onSelect: (selection: TicketSelection) => void;
}) {
  return <button type="button" title={row.ticketUuid} className="whitespace-nowrap font-medium text-primary underline underline-offset-2"
    onClick={() => onSelect({ uuid: row.ticketUuid, type: row.type })}>
    {row.type === "Import" ? "Nhập" : "Xuất"} {row.ticketUuid.slice(0, 8).toUpperCase()}
  </button>;
}

const selectStyle = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-2 text-sm font-medium"><span>{label}</span>{children}</label>;
}

function ReportTable({ headers, numericFrom, children, footer }: {
  headers: string[];
  numericFrom: number;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return <div className="overflow-x-auto">
    <table className="w-full min-w-max text-left text-sm">
      <thead className="bg-slate-50 text-muted-foreground">
        <tr>
          {headers.map((heading, index) => (
            <th key={heading} scope="col"
              className={`whitespace-nowrap px-4 py-3 font-semibold ${index >= numericFrom ? "text-right" : "text-left"}`}>
              {heading}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y">{children}</tbody>
      {footer && <tfoot>{footer}</tfoot>}
    </table>
  </div>;
}

function Cell({ children, numeric, strong }: { children: ReactNode; numeric?: boolean; strong?: boolean }) {
  return <td className={`px-4 py-3 ${numeric ? "whitespace-nowrap text-right tabular-nums" : ""} ${strong ? "font-semibold" : ""}`}>{children}</td>;
}

function ReportMessage({ children, error }: { children: ReactNode; error?: boolean }) {
  return <p role={error ? "alert" : "status"} className={`p-5 text-sm ${error ? "text-destructive" : "text-muted-foreground"}`}>{children}</p>;
}

function defaultPeriod(): WarehouseReportPeriod {
  const to = vietnamDate.format(new Date());
  return { from: `${to.slice(0, 7)}-01`, to };
}

function periodLabel(period: WarehouseReportPeriod) {
  const format = (date: string) => date.split("-").reverse().join("/");
  return `Từ ${format(period.from)} đến ${format(period.to)} · Giờ Việt Nam`;
}

function stockPeriod({ from, to, medicineUuid }: WarehouseReportPeriod): WarehouseReportPeriod {
  return medicineUuid ? { from, to, medicineUuid } : { from, to };
}

async function loadReport({ view, filters }: Request, signal: AbortSignal): Promise<Report> {
  const period = stockPeriod(filters);
  if (view === "stock") return { view, rows: (await warehouseService.getStockReport(period, signal)).data };
  if (view === "card") return { view, card: (await warehouseService.getStockCard(period, signal)).data };
  const { type, providerUuid, status } = filters;
  const movementFilters = {
    ...period,
    ...(type ? { type } : {}),
    ...(providerUuid ? { providerUuid } : {}),
    ...(status ? { status } : {}),
  };
  return { view, rows: (await warehouseService.getMovementReport(movementFilters, signal)).data };
}

function reportError(error: unknown, fallback: string) {
  if (!isAxiosError(error)) return fallback;
  if (error.response?.status === 401) return "Vui lòng đăng nhập để xem báo cáo kho.";
  if (error.response?.status === 403) return "Tài khoản chưa có quyền xem báo cáo kho.";
  const message = error.response?.data?.message;
  return typeof message === "string" ? message : fallback;
}
