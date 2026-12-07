import axios from "axios";

import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";
import type { SystemReportData, SystemReportQuery } from "@/types/system-report";

export const systemReportService = {
  async getReport(
    query: SystemReportQuery = {},
    signal?: AbortSignal,
  ): Promise<SystemReportData> {
    try {
      const response = await httpClient.get<ApiResponse<SystemReportData>>(
        "/admin/system-reports",
        {
          params: {
            from: query.from || undefined,
            to: query.to || undefined,
            hospitalUuid: query.hospitalUuid || undefined,
            medicalServiceUuid: query.medicalServiceUuid || undefined,
            appointmentStatus: query.appointmentStatus || undefined,
            prescriptionStatus: query.prescriptionStatus || undefined,
            groupBy: query.groupBy || "day",
            q: query.q?.trim() || undefined,
          },
          signal,
        },
      );
      return response.data.data;
    } catch (error) {
      if (axios.isAxiosError<{ message?: string }>(error)) {
        throw new Error(
          error.response?.data?.message ??
            "Không thể tải báo cáo tổng hợp hệ thống.",
        );
      }
      throw new Error("Không thể tải báo cáo tổng hợp hệ thống.");
    }
  },
};

