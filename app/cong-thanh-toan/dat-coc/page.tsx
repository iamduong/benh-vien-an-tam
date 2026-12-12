import type { Metadata } from "next";

import { PaymentGateway } from "@/components/payment/payment-gateway";
import type { PaymentEndpointQuery } from "@/types/payment";

export const metadata: Metadata = {
  title: "Đặt cọc lịch khám",
  description: "Thanh toán tiền đặt cọc lịch khám bằng mã QR ngân hàng.",
};

type SearchParams = Record<string, string | string[] | undefined>;

function readParam(params: SearchParams, key: string) {
  const value = params[key];
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function DepositPaymentPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const appointmentUuid = readParam(params, "lich-hen");
  if (!appointmentUuid) return <DepositError message="Thiếu mã lịch hẹn." />;

  const backendOrigin = process.env.API_BACKEND_ORIGIN ?? "http://localhost:5212";
  const response = await fetch(
    `${backendOrigin}/api/payment/deposit/${encodeURIComponent(appointmentUuid)}`,
    { cache: "no-store" },
  );
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    return <DepositError message={payload?.message ?? "Không thể tạo liên kết đặt cọc."} />;
  }

  const payload = (await response.json()) as { data?: { endpoint?: string } };
  if (!payload.data?.endpoint) {
    return <DepositError message="Liên kết đặt cọc không hợp lệ." />;
  }

  const endpoint = new URL(payload.data.endpoint);
  const query: PaymentEndpointQuery = {
    orderId: endpoint.searchParams.get("orderId") ?? "",
    amount: endpoint.searchParams.get("amount") ?? "",
    orderInfo: endpoint.searchParams.get("orderInfo") ?? "",
    signature: endpoint.searchParams.get("signature") ?? "",
    returnUrl: `/tai-khoan/lich-hen/${appointmentUuid}`,
  };

  return <PaymentGateway query={query} mode="deposit" />;
}

function DepositError({ message }: { message: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#f6fbfe] px-6">
      <section className="w-full max-w-md rounded-2xl border bg-white p-8 text-center shadow-sm">
        <h1 className="text-2xl font-bold text-[#173b57]">Không thể thanh toán đặt cọc</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">{message}</p>
      </section>
    </main>
  );
}
