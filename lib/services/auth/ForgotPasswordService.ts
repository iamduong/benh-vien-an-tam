import axios from "axios";

import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";

class ForgotPasswordService {
  async request(identifier: string) {
    return this.send("/auth/forgot-password", identifier);
  }

  async requestPatient(identifier: string) {
    return this.send("/auth/patient/forgot-password", identifier);
  }

  private async send(endpoint: string, identifier: string) {
    try {
      await httpClient.post<ApiResponse<null>>(endpoint, {
        identifier,
      });
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const body = error.response?.data as { message?: string } | undefined;
        throw new Error(body?.message ?? "Không thể khôi phục mật khẩu.");
      }
      throw error;
    }
  }
}

export const forgotPasswordService = new ForgotPasswordService();
