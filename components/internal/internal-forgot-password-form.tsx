"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { forgotPasswordService } from "@/lib/services/auth/ForgotPasswordService";

export function InternalForgotPasswordForm() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setError("");
    setSuccess("");

    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      await forgotPasswordService.request(String(formData.get("identifier") ?? ""));
      setSuccess("Mật khẩu mới đã được gửi tới email của tài khoản.");
      form.reset();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Không thể khôi phục mật khẩu.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : null}
      {success ? <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{success}</p> : null}
      <div className="space-y-2">
        <Label htmlFor="internal-identifier">Số điện thoại hoặc email</Label>
        <Input id="internal-identifier" name="identifier" type="text" autoComplete="username" required placeholder="Nhập số điện thoại hoặc email" className="h-11" />
      </div>
      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
        Gửi mật khẩu mới
      </Button>
      <Link href="/noi-bo/dang-nhap" className="block text-center text-sm font-semibold text-primary hover:underline">
        Quay lại đăng nhập
      </Link>
    </form>
  );
}
