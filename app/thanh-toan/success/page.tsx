"use client";

import { CheckCircle2, LoaderCircle } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

export default function PaymentSuccessPage() {
  const searchParams = useSearchParams();
  const [seconds, setSeconds] = useState(5);
  const returnUrl = useMemo(
    () => getSafeReturnUrl(searchParams.get("returnUrl")),
    [searchParams],
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSeconds((current) => {
        if (current <= 1) {
          window.clearInterval(timer);
          window.location.assign(returnUrl);
          return 0;
        }
        return current - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [returnUrl]);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#f6fbfe] px-6">
      <section className="w-full max-w-md rounded-2xl border bg-white p-8 text-center shadow-sm">
        <CheckCircle2 className="mx-auto size-16 text-emerald-600" />
        <h1 className="mt-5 text-2xl font-bold text-[#173b57]">
          Thanh toán thành công
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Giao dịch đã được ghi nhận. Bạn sẽ được chuyển về trang thanh toán
          sau {seconds} giây.
        </p>
        <LoaderCircle className="mx-auto mt-6 size-5 animate-spin text-primary" />
      </section>
    </main>
  );
}

function getSafeReturnUrl(value: string | null) {
  if (!value) return "/";

  try {
    const destination = new URL(value, window.location.origin);
    return destination.origin === window.location.origin
      ? `${destination.pathname}${destination.search}${destination.hash}`
      : "/";
  } catch {
    return "/";
  }
}
