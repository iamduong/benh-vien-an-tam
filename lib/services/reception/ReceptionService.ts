import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";

export type ReceptionAppointment = {
  uuid: string;
  code: string;
  patientName: string;
  medicalCode: string;
  phone: string;
  gender: string;
  appointmentDate: Date;
  type: "Doctor" | "Hospital" | "Service";
  status: "Pending" | "Approved" | "Unconfirmed" | "CheckedIn" | "InProgress" | "Done" | "Cancelled";
  doctorUuid: string | null;
  doctorName: string | null;
  roomUuid: string | null;
  roomName: string | null;
  note: string;
};

export type ReceptionRoomOption = {
  uuid: string;
  name: string;
  status: "Available" | "Occupied" | "Maintenance" | "Disabled";
  waitingCount: number;
  slotLoadCount: number;
  isDoctorScheduled: boolean;
  scheduledDoctorNames: string[];
  scheduledDoctors: { uuid: string; name: string }[];
  isRecommended: boolean;
  canSelect: boolean;
  unavailableReason: string | null;
};

export type ReceptionRouting = {
  appointment: ReceptionAppointment;
  rooms: ReceptionRoomOption[];
  recommendedRoomUuid: string | null;
  recommendation: string;
};

export type ReceptionAppointmentStatus = ReceptionAppointment["status"];

export type ReceptionOverviewSummary = {
  totalAppointments: number;
  pendingCount: number;
  unconfirmedCount: number;
  approvedCount: number;
  checkedInCount: number;
  inProgressCount: number;
  doneCount: number;
  cancelledCount: number;
  walkInCount: number;
  longWaitCount: number;
};

export type ReceptionOverviewAppointment = {
  uuid: string;
  code: string;
  patientName: string;
  medicalCode: string;
  phone: string;
  gender: string;
  appointmentDate: Date;
  timeSlotLabel: string;
  type: "Doctor" | "Hospital" | "Service";
  targetName: string;
  status: ReceptionAppointmentStatus;
  doctorUuid: string | null;
  doctorName: string | null;
  roomUuid: string | null;
  roomName: string | null;
  note: string;
  isWalkIn: boolean;
  waitMinutes: number;
  isLongWait: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type ReceptionRoomDoctor = {
  doctorUuid: string;
  doctorName: string;
  specialty: string;
  shiftLabel: string;
  isOnDutyNow: boolean;
};

export type ReceptionRoomStatusItem = {
  uuid: string;
  name: string;
  status: "Available" | "Occupied" | "Maintenance" | "Disabled";
  waitingCount: number;
  inProgressCount: number;
  doneCount: number;
  isOverloaded: boolean;
  loadStatus: "Normal" | "Busy" | "Overloaded" | "Inactive";
  scheduledDoctors: ReceptionRoomDoctor[];
};

export type ReceptionWorkingDoctor = {
  doctorUuid: string;
  doctorName: string;
  specialty: string;
  departmentDisplay: string;
  shiftLabels: string[];
  currentRoomUuid: string | null;
  currentRoomName: string | null;
  isOnDutyNow: boolean;
  waitingCount: number;
  inProgressCount: number;
  doneCount: number;
  totalTodayCount: number;
  workState: "Examining" | "Ready" | "Scheduled";
};

export type ReceptionWarning = {
  type: "long_wait" | "unconfirmed" | "room_overload" | "room_issue";
  severity: "high" | "medium" | "low";
  title: string;
  message: string;
  count: number;
  targetTab: string | null;
};

export type ReceptionOverview = {
  hospitalUuid: string;
  hospitalName: string;
  date: string;
  isToday: boolean;
  currentShiftLabel: string;
  longWaitThresholdMinutes: number;
  roomOverloadWaitingThreshold: number;
  generatedAt: Date;
  summary: ReceptionOverviewSummary;
  appointments: ReceptionOverviewAppointment[];
  rooms: ReceptionRoomStatusItem[];
  workingDoctors: ReceptionWorkingDoctor[];
  warnings: ReceptionWarning[];
};

type ApiAppointment = Omit<ReceptionAppointment, "appointmentDate"> & { appointmentDate: string };
type ApiRouting = Omit<ReceptionRouting, "appointment"> & { appointment: ApiAppointment };
type ApiOverviewAppointment = Omit<ReceptionOverviewAppointment, "appointmentDate" | "createdAt" | "updatedAt"> & {
  appointmentDate: string;
  createdAt: string;
  updatedAt: string;
};
type ApiReceptionOverview = Omit<ReceptionOverview, "generatedAt" | "appointments"> & {
  generatedAt: string;
  appointments: ApiOverviewAppointment[];
};

class ReceptionService {
  async getOverview(date?: string, signal?: AbortSignal): Promise<ReceptionOverview> {
    const response = await httpClient.get<ApiResponse<ApiReceptionOverview>>("/internal/reception/overview", {
      params: { date: date || undefined },
      signal,
    });
    const raw = response.data.data;
    return {
      ...raw,
      generatedAt: new Date(raw.generatedAt),
      appointments: raw.appointments.map(toOverviewAppointment),
    };
  }

  async getQueue(signal?: AbortSignal): Promise<ReceptionAppointment[]> {
    const response = await httpClient.get<ApiResponse<ApiAppointment[]>>("/internal/reception/queue", { signal });
    return response.data.data.map(toAppointment);
  }

  async search(query: string, date: string, status = "", signal?: AbortSignal): Promise<ReceptionAppointment[]> {
    const response = await httpClient.get<ApiResponse<ApiAppointment[]>>("/internal/reception/appointments", {
      params: { query: query.trim() || undefined, date, status: status || undefined },
      signal,
    });
    return response.data.data.map(toAppointment);
  }

  async getRouting(uuid: string, signal?: AbortSignal, appointmentAt?: string): Promise<ReceptionRouting> {
    const response = await httpClient.get<ApiResponse<ApiRouting>>(
      `/internal/reception/appointments/${encodeURIComponent(uuid)}/routing`,
      { signal, params: { appointmentAt } },
    );
    return { ...response.data.data, appointment: toAppointment(response.data.data.appointment) };
  }

  async checkIn(uuid: string, roomUuid: string): Promise<ReceptionAppointment> {
    const response = await httpClient.post<ApiResponse<ApiAppointment>>(
      `/internal/reception/appointments/${encodeURIComponent(uuid)}/check-in`,
      { roomUuid },
    );
    return toAppointment(response.data.data);
  }
}

function toAppointment(item: ApiAppointment): ReceptionAppointment {
  return { ...item, appointmentDate: new Date(item.appointmentDate) };
}

function toOverviewAppointment(item: ApiOverviewAppointment): ReceptionOverviewAppointment {
  return {
    ...item,
    appointmentDate: new Date(item.appointmentDate),
    createdAt: new Date(item.createdAt),
    updatedAt: new Date(item.updatedAt),
  };
}

export const receptionService = new ReceptionService();
