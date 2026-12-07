import type { Metadata } from "next";
import { InternalForgotPasswordForm } from "@/components/internal/internal-forgot-password-form";

export const metadata: Metadata = {
  title: "Khôi phục mật khẩu nội bộ",
  description: "Hướng dẫn đặt lại mật khẩu cho tài khoản nhân sự An Tâm.",
};

export default function InternalForgotPasswordPage() {
  return (
    <section className="w-full max-w-md">
      <p className="text-sm font-semibold text-primary">Bảo mật tài khoản</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#173b57]">Quên mật khẩu?</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        Nhập số điện thoại hoặc email tài khoản quản trị. Mật khẩu mới sẽ được gửi tới email đã đăng ký.
      </p>
      <div className="mt-8">
        <InternalForgotPasswordForm />
      </div>
    </section>
  );
}
