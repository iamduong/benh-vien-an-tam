import axios from "axios";

import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";

export type PaymentTransactionLog = {
  uuid: string;
  appointmentUuid: string | null;
  prescriptionUuid: string | null;
  patientName: string;
  hospitalName: string;
  method: "Cash" | "Transfer";
  status: "Pending" | "Paid" | "Failed";
  amount: number;
  code: string;
  referenceCode: string | null;
  createdAt: string;
  paidAt: string | null;
};

export type PaymentTransactionStats = {
  totalCount: number;
  paidCount: number;
  pendingCount: number;
  failedCount: number;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  cashAmount: number;
  transferAmount: number;
};

class PaymentAuditService {
  async getTransactions(params: {
    search?: string;
    status?: string;
    method?: string;
    from?: string;
    to?: string;
    type?: string;
  }) {
    try {
      return await httpClient.get<ApiResponse<{
        items: PaymentTransactionLog[];
        stats: PaymentTransactionStats;
      }>>(
        "/payment/transactions",
        { params },
      );
    } catch (error) {
      throw new Error(
        axios.isAxiosError<{ message?: string }>(error)
          ? error.response?.data?.message ?? "Không thể tải nhật ký thanh toán."
          : "Không thể tải nhật ký thanh toán.",
      );
    }
  }
}

export const paymentAuditService = new PaymentAuditService();
