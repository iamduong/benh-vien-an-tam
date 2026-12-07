"use client";

import { Bot, LoaderCircle, MessageCircle, Send, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";

import {
  CHATBOT_OPEN_EVENT,
  type ChatbotContext,
} from "@/lib/chatbot";
import {
  chatbotService,
  type ChatbotMessage,
} from "@/lib/services/chatbot/ChatbotService";
import { SafeMarkdown } from "@/components/shared/safe-markdown";
import { cn } from "@/lib/utils";

const SESSION_KEY = "ANTAM_CHATBOT_MESSAGES";
const welcomeMessage: ChatbotMessage = {
  role: "assistant",
  content:
    "Xin chào! Tôi có thể hỗ trợ về lịch khám, đơn thuốc, chuyên khoa, bệnh viện, bác sĩ và dịch vụ của Bệnh viện An Tâm.",
};

export function ChatbotWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [context, setContext] = useState<ChatbotContext>();
  const [messages, setMessages] = useState<ChatbotMessage[]>(() => {
    if (typeof window === "undefined") return [welcomeMessage];
    try {
      const stored = sessionStorage.getItem(SESSION_KEY);
      const parsed = stored ? (JSON.parse(stored) as ChatbotMessage[]) : null;
      return Array.isArray(parsed) && parsed.length ? parsed : [welcomeMessage];
    } catch {
      return [welcomeMessage];
    }
  });
  const [draft, setDraft] = useState("");
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    function handleOpen(event: Event) {
      const customEvent = event as CustomEvent<ChatbotContext | undefined>;
      setContext(customEvent.detail);
      setOpen(true);
    }

    window.addEventListener(CHATBOT_OPEN_EVENT, handleOpen);
    return () => window.removeEventListener(CHATBOT_OPEN_EVENT, handleOpen);
  }, []);

  if (pathname.startsWith("/noi-bo")) return null;

  function persist(nextMessages: ChatbotMessage[]) {
    setMessages(nextMessages);
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(nextMessages.slice(-30)));
    } catch {
      // Ignore unavailable session storage.
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || isSending) return;

    const userMessage: ChatbotMessage = { role: "user", content: message };
    const nextMessages = [...messages, userMessage];
    persist(nextMessages);
    setDraft("");
    setIsSending(true);

    try {
      const reply = await chatbotService.chat(message, messages.slice(-20), context);
      persist([...nextMessages, { role: "assistant", content: reply }]);
    } catch (error) {
      persist([
        ...nextMessages,
        {
          role: "assistant",
          content: error instanceof Error ? error.message : "Chatbot không thể trả lời lúc này.",
        },
      ]);
    } finally {
      setIsSending(false);
    }
  }

  return (
    <>
      {open ? (
        <section
          aria-label="Chatbot Bệnh viện An Tâm"
          className="fixed right-4 bottom-20 z-50 flex h-[min(38rem,calc(100vh-7rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl"
        >
          <header className="flex items-center justify-between bg-primary px-4 py-3 text-primary-foreground">
            <div className="flex items-center gap-2">
              <Bot aria-hidden="true" className="size-5" />
              <div>
                <p className="font-semibold">Trợ lý An Tâm</p>
                <p className="text-xs text-primary-foreground/75">Hỏi về khám bệnh và dịch vụ</p>
              </div>
            </div>
            <button type="button" aria-label="Đóng chatbot" onClick={() => setOpen(false)} className="rounded-md p-1 hover:bg-white/15">
              <X aria-hidden="true" className="size-5" />
            </button>
          </header>
          {context ? (
            <div className="border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
              Đang hỗ trợ theo {context.type === "appointment" ? "lịch khám" : "đơn thuốc"} đã chọn.
            </div>
          ) : null}
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((message, index) => (
              <div key={`${message.role}-${index}`} className={cn("flex", message.role === "user" ? "justify-end" : "justify-start")}>
                <div className={cn(
                  "max-w-[88%] rounded-2xl px-3 py-2 text-sm leading-6",
                  message.role === "user" ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted text-foreground",
                )}>
                  {message.role === "assistant" ? (
                    <SafeMarkdown
                      content={message.content}
                      showImages={false}
                      compact
                      className="space-y-2 text-inherit [&_ol]:space-y-1 [&_ul]:space-y-1 [&_strong]:text-inherit"
                    />
                  ) : (
                    <p className="whitespace-pre-wrap">{message.content}</p>
                  )}
                </div>
              </div>
            ))}
            {isSending ? (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-sm bg-muted px-3 py-2">
                  <LoaderCircle aria-label="Đang trả lời" className="size-4 animate-spin" />
                </div>
              </div>
            ) : null}
          </div>
          <form onSubmit={handleSubmit} className="flex gap-2 border-t p-3">
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Nhập câu hỏi..."
              aria-label="Câu hỏi cho chatbot"
              disabled={isSending}
              className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            <button type="submit" aria-label="Gửi câu hỏi" disabled={isSending || !draft.trim()} className="rounded-lg bg-primary px-3 text-primary-foreground disabled:opacity-50">
              <Send aria-hidden="true" className="size-4" />
            </button>
          </form>
        </section>
      ) : null}
      <button
        type="button"
        aria-label={open ? "Đóng chatbot" : "Mở chatbot"}
        onClick={() => setOpen((value) => !value)}
        className="fixed right-4 bottom-4 z-50 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105"
      >
        {open ? <X aria-hidden="true" /> : <MessageCircle aria-hidden="true" />}
      </button>
    </>
  );
}
