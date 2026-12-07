import type { Metadata } from "next";

import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export const metadata: Metadata = {
  title: "Quên mật khẩu",
  description: "Khôi phục mật khẩu tài khoản người bệnh An Tâm.",
};

export default function ForgotPasswordPage() {
  return (
    <section className="w-full rounded-2xl border bg-card p-5 sm:p-8">
      <div className="mb-7">
        <p className="text-sm font-semibold text-primary">Bảo mật tài khoản</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Quên mật khẩu?</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Nhập số điện thoại hoặc email tài khoản người bệnh. Mật khẩu mới sẽ được gửi tới email đã đăng ký.
        </p>
      </div>
      <ForgotPasswordForm />
    </section>
  );
}
