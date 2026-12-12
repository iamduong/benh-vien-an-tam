"use client";

import { LoaderCircle, QrCode } from "lucide-react";
import { useState } from "react";

import { QrScannerDialog } from "@/components/shared/qr-scanner-dialog";
import { useToast } from "@/components/toast/toast-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  InsuranceServiceError,
  insuranceService,
} from "@/lib/services/insurance/InsuranceService";

export function getInsuranceCardCode(value: string) {
  const code = value.trim().split("|")[0] ?? "";
  return code === "Đặt không bảo hiểm" ? "" : code;
}

export function BookingInsuranceField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { success, error: showError } = useToast();
  const [qrOpen, setQrOpen] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [validationError, setValidationError] = useState("");

  async function handleDetected(rawValue: string) {
    const normalized = rawValue.trim();
    setQrOpen(false);

    if (!normalized || normalized.length > 4096) {
      const message = "Dữ liệu QR bảo hiểm y tế không hợp lệ.";
      setValidationError(message);
      showError("Không thể xác thực BHYT", message);
      return;
    }

    setIsValidating(true);
    setValidationError("");
    try {
      const result = await insuranceService.validate(normalized);
      onChange(normalized);
      success(
        "Xác thực BHYT thành công",
        `Đã nhận thông tin thẻ ${result.medical.insuranceCardCode}.`,
      );
    } catch (error) {
      const message =
        error instanceof InsuranceServiceError
          ? error.message
          : "Không thể kiểm tra mã bảo hiểm y tế.";
      setValidationError(message);
      showError("Mã BHYT không hợp lệ", message);
    } finally {
      setIsValidating(false);
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Mã bảo hiểm y tế (không bắt buộc)</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={getInsuranceCardCode(value)}
          readOnly
          aria-readonly="true"
          aria-invalid={Boolean(validationError)}
          aria-describedby={validationError ? `${id}-error` : undefined}
          placeholder="Quét QR để lấy mã bảo hiểm y tế"
          className="min-w-0 bg-muted/60 text-muted-foreground"
        />
        <Button
          type="button"
          variant="outline"
          disabled={isValidating}
          onClick={() => setQrOpen(true)}
        >
          {isValidating ? (
            <LoaderCircle aria-hidden="true" className="animate-spin" />
          ) : (
            <QrCode aria-hidden="true" />
          )}
          Quét QR
        </Button>
      </div>
      {validationError ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {validationError}
        </p>
      ) : null}
      <QrScannerDialog
        open={qrOpen}
        onOpenChange={setQrOpen}
        onDetected={(detectedValue) => void handleDetected(detectedValue)}
      />
    </div>
  );
}
