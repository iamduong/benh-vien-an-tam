import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";

export type WarehouseProvider = { uuid: string; name: string; address: string; hotline: string; status: "Active" | "InActive"; createdAt: string; updatedAt: string; deletedAt: string | null; invoiceCount?: number };
export type WarehouseMedicine = { uuid: string; name: string; unit: string; price: number };
export type WarehouseDetail = { medicineUuid: string; medicineName: string; unit: string; quantity: number; price: number };
export type WarehouseTicket = { uuid: string; providerUuid?: string; providerName?: string; note: string; status: "Pending" | "Confirmed" | "Cancelled" | "Rejected"; createdAt: string; updatedAt: string; details: WarehouseDetail[] };
export type WarehouseInventory = { uuid: string; medicineUuid: string; medicineName: string; unit: string; price: number; quantity: number; minimumQuantity: number; updatedAt: string };
export type WarehouseOptions = { medicines: WarehouseMedicine[]; providers: Array<Pick<WarehouseProvider, "uuid" | "name" | "address" | "hotline" | "status">> };
export type WarehouseProviderDetail = {
  provider: WarehouseProvider;
  imports: WarehouseTicket[];
};

export type WarehouseReportPeriod = { from: string; to: string; medicineUuid?: string };
export type WarehouseReportTicketType = "Import" | "Export";
export type WarehouseReportFilters = WarehouseReportPeriod & {
  type?: WarehouseReportTicketType;
  status?: WarehouseTicket["status"];
  providerUuid?: string;
};
export type WarehouseStockReportRow = {
  medicineUuid: string;
  medicineName: string;
  unit: string;
  openingQuantity: number;
  importedQuantity: number;
  exportedQuantity: number;
  adjustmentQuantity: number;
  closingQuantity: number;
  catalogPrice: number;
  openingValue: number;
  importedValue: number;
  exportedValue: number;
  adjustmentValue: number;
  closingValue: number;
};
export type WarehouseReportMovement = WarehouseDetail & {
  ticketUuid: string;
  detailUuid: string;
  occurredAt: string;
  type: WarehouseReportTicketType;
  status: WarehouseTicket["status"];
  providerName: string | null;
  total: number;
};
export type WarehouseStockCard = {
  medicine: Pick<WarehouseMedicine, "uuid" | "name" | "unit">;
  openingQuantity: number;
  closingQuantity: number;
  entries: Array<Pick<WarehouseReportMovement, "ticketUuid" | "detailUuid" | "type" | "occurredAt"> & {
    importedQuantity: number;
    exportedQuantity: number;
    adjustmentQuantity: number;
    balanceQuantity: number;
  }>;
};
export type WarehouseReportOptions = {
  medicines: Array<Pick<WarehouseMedicine, "uuid" | "name" | "unit">>;
  providers: Array<Pick<WarehouseProvider, "uuid" | "name">>;
};

class WarehouseService {
  private async getData<T>(url: string, signal?: AbortSignal) { return (await httpClient.get<ApiResponse<T>>(url, { signal })).data; }
  getProviders(includeDeleted = true, signal?: AbortSignal) { return this.getData<WarehouseProvider[]>(`/warehouse/providers?includeDeleted=${includeDeleted}`, signal); }
  getProviderDetail(uuid: string, signal?: AbortSignal) { return this.getData<WarehouseProviderDetail>(`/warehouse/providers/${encodeURIComponent(uuid)}/detail`, signal); }
  createProvider(payload: Omit<WarehouseProvider, "uuid" | "createdAt" | "updatedAt" | "deletedAt">) { return httpClient.post<ApiResponse<WarehouseProvider>>("/warehouse/providers", payload).then((response) => response.data); }
  updateProvider(uuid: string, payload: Omit<WarehouseProvider, "uuid" | "createdAt" | "updatedAt" | "deletedAt">) { return httpClient.put<ApiResponse<WarehouseProvider>>(`/warehouse/providers/${uuid}`, payload).then((response) => response.data); }
  deleteProvider(uuid: string) { return httpClient.delete(`/warehouse/providers/${uuid}`); }
  restoreProvider(uuid: string) { return httpClient.post(`/warehouse/providers/${uuid}/restore`); }
  getInventory(signal?: AbortSignal) { return this.getData<WarehouseInventory[]>("/warehouse/inventory", signal); }
  getOptions(signal?: AbortSignal) { return this.getData<WarehouseOptions>("/warehouse/options", signal); }
  getReportOptions(signal?: AbortSignal) { return this.getData<WarehouseReportOptions>("/warehouse/reports/options", signal); }
  getStockReport(period: WarehouseReportPeriod, signal?: AbortSignal) {
    return this.getData<WarehouseStockReportRow[]>(`/warehouse/reports/stock?${new URLSearchParams(period)}`, signal);
  }
  getMovementReport(filters: WarehouseReportFilters, signal?: AbortSignal) {
    return this.getData<WarehouseReportMovement[]>(`/warehouse/reports/movements?${new URLSearchParams(filters)}`, signal);
  }
  getStockCard(period: WarehouseReportPeriod, signal?: AbortSignal) {
    return this.getData<WarehouseStockCard>(`/warehouse/reports/stock-card?${new URLSearchParams(period)}`, signal);
  }
  getReportTicket(type: WarehouseReportTicketType, uuid: string, signal?: AbortSignal) {
    return this.getData<WarehouseTicket>(`/warehouse/reports/tickets/${type}/${encodeURIComponent(uuid)}`, signal);
  }
  async exportStockReport(period: WarehouseReportPeriod, format: "xlsx" | "pdf") {
    const response = await httpClient.get<Blob>("/warehouse/reports/stock/export", {
      params: { ...period, format },
      responseType: "blob",
    });
    return response.data;
  }
  getImports(signal?: AbortSignal) { return this.getData<WarehouseTicket[]>("/warehouse/imports", signal); }
  getExports(signal?: AbortSignal) { return this.getData<WarehouseTicket[]>("/warehouse/exports", signal); }
  createImport(payload: { providerUuid: string; note: string; details: Array<{ medicineUuid: string; quantity: number; price: number }> }) { return httpClient.post("/warehouse/imports", payload); }
  updateImport(uuid: string, payload: { providerUuid: string; note: string; details: Array<{ medicineUuid: string; quantity: number; price: number }> }) { return httpClient.put(`/warehouse/imports/${uuid}`, payload); }
  createExport(payload: { note: string; details: Array<{ medicineUuid: string; quantity: number; price: number }> }) { return httpClient.post("/warehouse/exports", payload); }
  updateExport(uuid: string, payload: { note: string; details: Array<{ medicineUuid: string; quantity: number; price: number }> }) { return httpClient.put(`/warehouse/exports/${uuid}`, payload); }
  confirm(kind: "imports" | "exports", uuid: string) { return httpClient.post(`/warehouse/${kind}/${uuid}/confirm`); }
  cancel(kind: "imports" | "exports", uuid: string) { return httpClient.post(`/warehouse/${kind}/${uuid}/cancel`); }
  reject(kind: "imports" | "exports", uuid: string) { return httpClient.post(`/warehouse/${kind}/${uuid}/reject`); }
}

export const warehouseService = new WarehouseService();
