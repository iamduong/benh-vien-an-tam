import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";

type OverviewMetrics = {
  accountCount: number;
  doctorCount: number;
  patientCount: number;
  appointmentCount: number;
  medicineCount: number;
  departmentCount: number;
  roomCount: number;
  medicalServiceCount: number;
  inventoryQuantity: number;
  inventoryValue: number;
  revenue: number;
  transactionCount: number;
};

export type SystemOverviewBranch = OverviewMetrics & {
  uuid: string;
  name: string;
};

export type SystemOverview = OverviewMetrics & {
  branchCount: number;
  appointmentRevenue: number;
  prescriptionRevenue: number;
  paymentCount: number;
  importCount: number;
  exportCount: number;
  branches: SystemOverviewBranch[];
};

export const systemOverviewService = {
  async get(signal: AbortSignal): Promise<SystemOverview> {
    const response = await httpClient.get<ApiResponse<SystemOverview>>(
      "/admin/system-overview",
      { signal },
    );
    return response.data.data;
  },
};
