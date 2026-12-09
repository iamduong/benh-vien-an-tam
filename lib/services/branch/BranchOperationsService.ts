import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";

export type BranchWarning = { type: string; severity: string; message: string };
export type BranchServiceUsage = { name: string; usageCount: number; revenue: number };
export type BranchDoctorPerformance = {
  name: string;
  totalAppointments: number;
  completedAppointments: number;
  revenue: number;
  completionRate: number;
};
export type BranchRoomStatusSummary = { available: number; occupied: number; maintenance: number; disabled: number };
export type BranchInventorySummary = { medicineCount: number; lowStockCount: number; outOfStockCount: number; inventoryValue: number };

export type BranchOverview = {
  hospitalUuid: string;
  hospitalName: string;
  totalAppointments: number;
  patientCount: number;
  completedAppointments: number;
  cancelledAppointments: number;
  checkedInAppointments: number;
  revenue: number;
  topServices: BranchServiceUsage[];
  doctorPerformance: BranchDoctorPerformance[];
  rooms: BranchRoomStatusSummary;
  activeStaffCount: number;
  doctorCount: number;
  inventory: BranchInventorySummary;
  warnings: BranchWarning[];
};

export type BranchRevenuePoint = { period: string; appointmentRevenue: number; prescriptionRevenue: number; totalRevenue: number };
export type BranchPaymentSource = { source: string; count: number; revenue: number };
export type BranchStatusCount = { status: string; count: number };
export type BranchPatientReport = { newPatients: number; returningPatients: number; visitCount: number; uniquePatients: number };
export type BranchStaffReport = { activeStaffCount: number; doctorCount: number; workingAccountsCount: number };

export type BranchReport = {
  from: string;
  to: string;
  appointmentRevenue: number;
  prescriptionRevenue: number;
  totalRevenue: number;
  dailyRevenue: BranchRevenuePoint[];
  monthlyRevenue: BranchRevenuePoint[];
  serviceRevenue: BranchServiceUsage[];
  doctorPerformance: BranchDoctorPerformance[];
  paymentSources: BranchPaymentSource[];
  appointmentStatuses: BranchStatusCount[];
  patients: BranchPatientReport;
  staff: BranchStaffReport;
  rooms: BranchRoomStatusSummary;
  inventory: BranchInventorySummary;
};

export const branchOperationsService = {
  async getOverview(signal: AbortSignal): Promise<BranchOverview> {
    const response = await httpClient.get<ApiResponse<BranchOverview>>(
      "/admin/branch-operations/overview",
      { signal },
    );
    return response.data.data;
  },
  async getReport(from: string, to: string, signal: AbortSignal): Promise<BranchReport> {
    const response = await httpClient.get<ApiResponse<BranchReport>>(
      "/admin/branch-operations/reports",
      { params: { from, to }, signal },
    );
    return response.data.data;
  },
};
