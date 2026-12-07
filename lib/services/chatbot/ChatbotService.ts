import axios from "axios";

import { httpClient } from "@/lib/http/client";
import type { ApiResponse } from "@/lib/http/response";
import type { ChatbotContext } from "@/lib/chatbot";

export type ChatbotMessage = {
  role: "user" | "assistant";
  content: string;
};

type ChatbotReply = {
  reply: string;
};

class ChatbotService {
  async chat(
    message: string,
    history: ChatbotMessage[],
    context?: ChatbotContext,
  ) {
    try {
      const response = await httpClient.post<ApiResponse<ChatbotReply>>(
        "/chatbot/chat",
        {
          message,
          history,
          appointmentUuid: context?.type === "appointment" ? context.uuid : undefined,
          prescriptionUuid: context?.type === "prescription" ? context.uuid : undefined,
        },
      );
      return response.data.data.reply;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const body = error.response?.data as { message?: string } | undefined;
        throw new Error(body?.message ?? "Không thể kết nối với chatbot.");
      }
      throw error;
    }
  }
}

export const chatbotService = new ChatbotService();
