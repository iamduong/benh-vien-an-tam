import axios from "axios";

import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";
import type {
  DoctorDashboardData,
  DoctorDashboardQuery,
} from "@/types/doctor-dashboard";

export const doctorDashboardService = {
  async getDashboard(
    query: DoctorDashboardQuery = {},
    signal?: AbortSignal,
  ): Promise<DoctorDashboardData> {
    try {
      const response = await httpClient.get<ApiResponse<DoctorDashboardData>>(
        "/internal/clinical/dashboard",
        {
          params: {
            from: query.from || undefined,
            to: query.to || undefined,
            q: query.q?.trim() || undefined,
            status: query.status || undefined,
          },
          signal,
        },
      );
      return response.data.data;
    } catch (error) {
      if (axios.isAxiosError<{ message?: string }>(error)) {
        throw new Error(
          error.response?.data?.message ??
            "Không thể tải dữ liệu tổng quan bác sĩ.",
        );
      }
      throw new Error("Không thể tải dữ liệu tổng quan bác sĩ.");
    }
  },
};

