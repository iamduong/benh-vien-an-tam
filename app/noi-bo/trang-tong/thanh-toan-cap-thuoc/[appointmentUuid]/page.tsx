import type { Metadata } from "next";

import { PaymentDetailScreen } from "@/components/internal/trang-tong/payment-detail-screen";

export const metadata: Metadata = { title: "Chi tiết thanh toán & cấp thuốc" };

export default async function PaymentDetailPage({
  params,
}: {
  params: Promise<{ appointmentUuid: string }>;
}) {
  const { appointmentUuid } = await params;
  return <PaymentDetailScreen appointmentUuid={appointmentUuid} />;
}
