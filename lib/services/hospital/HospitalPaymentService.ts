import axios from "axios";

import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";
import type { Guid } from "@/types/models";

export type PaymentAppointmentSummary = {
  uuid: Guid;
  patientName: string;
  medicalCode: string;
  doctorName: string | null;
  roomName: string;
  appointmentDate: string;
  status: string;
  hasInsurance: boolean;
  benefitLevel: number | null;
  benefitRate: number;
  serviceTotal: number;
  paidAmount: number;
  paymentAmount: number;
  roundedPaymentAmount: number;
  hasPrescription: boolean;
  serviceCount: number;
  prescriptionMedicineCount: number;
  servicePaymentStatus: "None" | "Unpaid" | "Deposited" | "Paid";
  prescriptionStatus: "None" | "Unpaid" | "Paid" | "Cancelled";
  isPaid: boolean;
  paymentStatus: "Unpaid" | "Deposited" | "Paid";
};

export type PaymentServiceLine = {
  uuid: Guid;
  name: string;
  description: string;
  price: number;
  isInsured: boolean;
  serviceMaxRate: number;
  appliedRate: number;
  insuranceAmount: number;
  patientAmount: number;
  status: string;
};

export type PaymentMedicineLine = {
  uuid: Guid;
  name: string;
  unit: string;
  quantity: number;
  quantityPerDose: number;
  dosesPerDay: number;
  duration: number;
  price: number;
  grossAmount: number;
  isExternal: boolean;
  isInsured: boolean;
  medicineMaxRate: number;
  note: string;
};

export type PaymentAppointmentDetail = PaymentAppointmentSummary & {
  rawMedicalCode: string;
  insurance: {
    medical: {
      insuranceCardCode: string;
      refCode: string;
      validFrom: string;
      validTo: string;
    };
    patient: {
      name: string;
      gender: string;
      birthDate: string;
      identityCardCode: string;
      address: string;
    };
  } | null;
  doctorName: string | null;
  note: string;
  doctorNote: string;
  services: PaymentServiceLine[];
  prescription: {
    uuid: Guid;
    status: string;
    note: string;
    medicines: PaymentMedicineLine[];
    grossTotal: number;
    insuranceCalculationPending: boolean;
  } | null;
  serviceInsuranceAmount: number;
  servicePatientAmount: number;
};

export class HospitalPaymentService {
  private endpoint(hospitalUuid: Guid) {
    return `/hospitals/${encodeURIComponent(hospitalUuid)}/payment`;
  }

  async getAppointments(
    hospitalUuid: Guid,
    params: { search?: string; room?: string; status?: string; isPaid?: boolean },
    signal?: AbortSignal,
  ) {
    try {
      return await httpClient.get<ApiResponse<PaymentAppointmentSummary[]>>(
        `${this.endpoint(hospitalUuid)}/appointments`,
        { params, signal },
      );
    } catch (error) {
      throw new Error(
        axios.isAxiosError<{ message?: string }>(error)
          ? error.response?.data?.message ?? "Không thể tải danh sách thanh toán."
          : "Không thể tải danh sách thanh toán.",
      );
    }
  }

  async getDetail(hospitalUuid: Guid, appointmentUuid: Guid, signal?: AbortSignal) {
    try {
      return await httpClient.get<ApiResponse<PaymentAppointmentDetail>>(
        `${this.endpoint(hospitalUuid)}/appointments/${encodeURIComponent(appointmentUuid)}`,
        { signal },
      );
    } catch (error) {
      throw new Error(
        axios.isAxiosError<{ message?: string }>(error)
          ? error.response?.data?.message ?? "Không thể tải chi tiết thanh toán."
          : "Không thể tải chi tiết thanh toán.",
      );
    }
  }

  async createCashPayment(hospitalUuid: Guid, appointmentUuid: Guid) {
    return this.createPayment(hospitalUuid, appointmentUuid, "cash");
  }

  async createTransferPayment(hospitalUuid: Guid, appointmentUuid: Guid) {
    return this.createPayment(hospitalUuid, appointmentUuid, "transfer");
  }

  async createCashPrescriptionPayment(hospitalUuid: Guid, appointmentUuid: Guid) {
    return this.createPrescriptionPayment(hospitalUuid, appointmentUuid, "cash");
  }

  async createTransferPrescriptionPayment(hospitalUuid: Guid, appointmentUuid: Guid) {
    return this.createPrescriptionPayment(hospitalUuid, appointmentUuid, "transfer");
  }

  private async createPayment(hospitalUuid: Guid, appointmentUuid: Guid, method: "cash" | "transfer") {
    try {
      return await httpClient.post<ApiResponse<{
        transactionUuid: Guid;
        code: string;
        amount: number;
        endpoint?: string;
        method: string;
      }>>(
        `${this.endpoint(hospitalUuid)}/appointments/${encodeURIComponent(appointmentUuid)}/service-payment/${method}`,
      );
    } catch (error) {
      throw new Error(
        axios.isAxiosError<{ message?: string }>(error)
          ? error.response?.data?.message ?? "Không thể ghi nhận thanh toán."
          : "Không thể ghi nhận thanh toán.",
      );
    }
  }

  private async createPrescriptionPayment(hospitalUuid: Guid, appointmentUuid: Guid, method: "cash" | "transfer") {
    try {
      return await httpClient.post<ApiResponse<{
        transactionUuid: Guid;
        code: string;
        amount: number;
        endpoint?: string;
        method: string;
      }>>(
        `${this.endpoint(hospitalUuid)}/appointments/${encodeURIComponent(appointmentUuid)}/prescription-payment/${method}`,
      );
    } catch (error) {
      throw new Error(
        axios.isAxiosError<{ message?: string }>(error)
          ? error.response?.data?.message ?? "Không thể ghi nhận thanh toán đơn thuốc."
          : "Không thể ghi nhận thanh toán đơn thuốc.",
      );
    }
  }
}

export const hospitalPaymentService = new HospitalPaymentService();
