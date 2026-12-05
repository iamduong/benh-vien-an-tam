import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";
import type {
    CancelPrescriptionPayload,
    PrescriptionDetail,
    PrescriptionMetrics,
    PrescriptionPagedResult,
    PrescriptionQuery,
} from "@/types/prescription-doc";

class PrescriptionDocService {
    private async getData<T>(
        url: string,
        params?: Record<string, string | number | undefined>,
        signal?: AbortSignal,
    ): Promise<ApiResponse<T>> {
        const response = await httpClient.get<ApiResponse<T>>(url, {
            params,
            signal,
        });
        return response.data;
    }

    /**
     * Lấy số liệu thống kê đơn thuốc (Theo tháng / ngày)
     */
    getMetrics(
        date?: string,
        signal?: AbortSignal,
    ): Promise<ApiResponse<PrescriptionMetrics>> {
        return this.getData<PrescriptionMetrics>(
            "/v1/prescriptions/metrics",
            { date: date || undefined },
            signal,
        );
    }

    /**
     * Lấy danh sách đơn thuốc có phân trang, lọc theo khoảng ngày, trạng thái và từ khóa
     */
    getPrescriptions(
        query: PrescriptionQuery,
        signal?: AbortSignal,
    ): Promise<ApiResponse<PrescriptionPagedResult>> {
        return this.getData<PrescriptionPagedResult>(
            "/v1/prescriptions",
            {
                search: query.search?.trim() || undefined,
                fromDate: query.fromDate || undefined,
                toDate: query.toDate || undefined,
                status:
                    query.status &&
                    query.status !== "all" &&
                    query.status !== "Tất cả trạng thái"
                        ? query.status
                        : undefined,
                page: query.page ?? 1,
                pageSize: query.pageSize ?? 10,
            },
            signal,
        );
    }

    /**
     * Lấy chi tiết đơn thuốc theo UUID
     */
    getPrescriptionDetail(
        uuid: string,
        signal?: AbortSignal,
    ): Promise<ApiResponse<PrescriptionDetail>> {
        return this.getData<PrescriptionDetail>(
            `/v1/prescriptions/${encodeURIComponent(uuid)}`,
            undefined,
            signal,
        );
    }

    /**
     * Hủy đơn thuốc (chỉ dành cho đơn chưa thanh toán - Unpaid)
     */
    async cancelPrescription(
        uuid: string,
        payload: CancelPrescriptionPayload,
    ): Promise<ApiResponse<boolean>> {
        const response = await httpClient.post<ApiResponse<boolean>>(
            `/v1/prescriptions/${encodeURIComponent(uuid)}/cancel`,
            payload,
        );
        return response.data;
    }
}

export const prescriptionDocService = new PrescriptionDocService();