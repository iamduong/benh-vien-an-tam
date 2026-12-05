import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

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
        Liên hệ quản lý chi nhánh hoặc quản trị viên hệ thống để được đặt lại mật khẩu.
      </p>
      <div className="mt-8">
        <Link href="/noi-bo/dang-nhap" className={buttonVariants({ variant: "outline" })}>Quay lại đăng nhập</Link>
      </div>
    </section>
  );
}
