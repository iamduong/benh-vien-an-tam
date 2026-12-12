"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorState, LoadingState } from "@/components/shared/data-state";
import { buttonVariants } from "@/components/ui/button";
import { formatPrice } from "@/lib/format";
import type { AsyncState } from "@/lib/http/response";
import { prescriptionService } from "@/lib/services/prescription/PrescriptionService";
import { cn } from "@/lib/utils";
import type { PrescriptionSummary } from "@/types/prescriptions";

export function AppointmentPrescriptionSection({
  prescriptionUuid,
}: {
  prescriptionUuid?: string | null;
}) {
  const [state, setState] = useState<AsyncState<PrescriptionSummary | null>>(
    prescriptionUuid
      ? { status: "loading" }
      : { status: "success", data: null },
  );

  useEffect(() => {
    if (!prescriptionUuid) return;
    const controller = new AbortController();
    let active = true;
    prescriptionService
      .getByUuid(prescriptionUuid, controller.signal)
      .then((response) => {
        if (!active) return;
        setState({ status: "success", data: response.data });
      })
      .catch(() => {
        if (active) {
          setState({
            status: "error",
            message: "Không thể tải thông tin đơn thuốc.",
          });
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [prescriptionUuid]);

  const displayState: AsyncState<PrescriptionSummary | null> = prescriptionUuid
    ? state
    : { status: "success", data: null };

  return (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="text-lg font-bold">Thông tin đơn thuốc</h2>
      {displayState.status === "loading" || displayState.status === "idle" ? (
        <div className="mt-4"><LoadingState label="Đang tải đơn thuốc" /></div>
      ) : null}
      {displayState.status === "error" ? (
        <div className="mt-4"><ErrorState message={displayState.message} /></div>
      ) : null}
      {displayState.status === "success" && !displayState.data ? (
        <p className="mt-4 text-sm text-muted-foreground">Chưa có đơn thuốc cho lịch hẹn này.</p>
      ) : null}
      {displayState.status === "success" && displayState.data ? (
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="grid gap-1 text-sm">
            <p><span className="text-muted-foreground">Số loại thuốc:</span> <strong>{displayState.data.numberOfItems}</strong></p>
          </div>
          <Link
            href={`/tai-khoan/don-thuoc/${displayState.data.prescription.uuid}`}
            className={cn(buttonVariants({ variant: "outline" }), "w-full sm:w-auto")}
          >
            Xem đơn thuốc
          </Link>
        </div>
      ) : null}
      {displayState.status === "success" ? (
        <div className="mt-4 flex justify-end border-t pt-4 text-sm font-semibold">
          Tổng tiền: {formatPrescriptionTotal(displayState.data?.totalAmount ?? 0)}
        </div>
      ) : null}
    </section>
  );
}

function formatPrescriptionTotal(amount: number) {
  return amount === 0 ? "0 ₫" : formatPrice(amount);
}
