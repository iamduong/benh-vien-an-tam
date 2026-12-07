export type ChatbotContext =
  | { type: "appointment"; uuid: string }
  | { type: "prescription"; uuid: string };

export const CHATBOT_OPEN_EVENT = "antam:chatbot-open";

export function openChatbot(context?: ChatbotContext) {
  window.dispatchEvent(
    new CustomEvent<ChatbotContext | undefined>(CHATBOT_OPEN_EVENT, {
      detail: context,
    }),
  );
}
