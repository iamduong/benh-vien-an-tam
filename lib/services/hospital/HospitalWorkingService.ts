import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";
import type { BaseStatus } from "@/types/models";

export type HospitalWorkingSlot = {
  uuid: string;
  workingUuid: string;
  createdAt: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  bookingCapacity: number;
  isActive: boolean;
  status: BaseStatus;
};

export type AvailableHospitalWorking = Omit<HospitalWorkingSlot, "workingUuid"> & {
  workingUuid?: never;
};

export type HospitalWorkingData = {
  availableWorkings: Array<Pick<HospitalWorkingSlot, "dayOfWeek" | "startTime" | "endTime" | "status"> & { uuid: string }>;
  assignedWorkings: HospitalWorkingSlot[];
};

class HospitalWorkingService {
  async getBranchWorkings(signal?: AbortSignal) {
    const response = await httpClient.get<ApiResponse<HospitalWorkingData>>(
      "/hospital-workings",
      { signal },
    );
    return response.data;
  }

  async add(workingUuid: string, bookingCapacity: number) {
    const response = await httpClient.post<ApiResponse<HospitalWorkingSlot>>(
      "/hospital-workings",
      { workingUuid, bookingCapacity },
    );
    return response.data;
  }

  async update(uuid: string, workingUuid: string, bookingCapacity: number) {
    const response = await httpClient.put<ApiResponse<HospitalWorkingSlot>>(
      `/hospital-workings/${encodeURIComponent(uuid)}`,
      { workingUuid, bookingCapacity },
    );
    return response.data;
  }

  async updateStatus(uuid: string, isActive: boolean) {
    const response = await httpClient.put<ApiResponse<{ uuid: string; isActive: boolean }>>(
      `/hospital-workings/${encodeURIComponent(uuid)}/status`,
      { isActive },
    );
    return response.data;
  }

  async delete(uuid: string) {
    await httpClient.delete(`/hospital-workings/${encodeURIComponent(uuid)}`);
  }
}

export const hospitalWorkingService = new HospitalWorkingService();
