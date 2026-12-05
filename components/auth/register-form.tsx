"use client";

import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/toast/toast-context";
import {
  normalizePhone,
  validateRegistration,
  type AuthFieldErrors,
} from "@/lib/auth/validation";
import { genderOptions } from "@/lib/auth/options";
import { getVietnamToday } from "@/lib/booking/working-hours";
import { AuthServiceError } from "@/lib/services/auth/AuthService";
import type { RegisterPatientRequest } from "@/types/auth";
import { Gender } from "@/types/models";

export function RegisterForm({ returnUrl }: { returnUrl: string }) {
  const { register } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [name, setName] = useState("");
  const [gender, setGender] = useState<Gender | "">("");
  const [birthdate, setBirthdate] = useState("");
  const [email, setEmail] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<AuthFieldErrors>({});
  const [serverError, setServerError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const request: RegisterPatientRequest = {
      name: name,
      gender: gender as Gender,
      birthdate: birthdate,
      email: email,
      phone: normalizePhone(phone),
      password: password,
      confirmPassword: confirmPassword,
    };
    const nextErrors = validateRegistration(request);

    setErrors(nextErrors);
    setServerError("");
    if (Object.keys(nextErrors).length) {
      return;
    }

    setIsSubmitting(true);
    try {
      await register(request);
      const query = new URLSearchParams({ registered: "1", returnUrl });
      router.replace(`/dang-nhap?${query.toString()}`);
    } catch (error) {
      if (error instanceof AuthServiceError) {
        setServerError(error.message);
        setErrors(error.fieldErrors);
        toast.error("Đăng ký thất bại", error.message);
      } else {
        const message = "Đã xảy ra lỗi. Vui lòng thử lại.";
        setServerError(message);
        toast.error("Đăng ký thất bại", message);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const loginHref = `/dang-nhap?returnUrl=${encodeURIComponent(returnUrl)}`;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      {serverError ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {serverError}
        </div>
      ) : null}

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="name">Họ và tên</Label>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            placeholder="Nhập họ và tên"
            value={name}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? "name-error" : undefined}
            disabled={isSubmitting}
            onChange={(event) => setName(event.target.value)}
            className="h-10"
          />
          {errors.name ? (
            <p id="name-error" className="text-sm text-destructive">{errors.name}</p>
          ) : null}
        </div>

        <div className="space-y-2">
          <Label htmlFor="gender">Giới tính</Label>
          <select
            id="gender"
            name="gender"
            value={gender}
            onChange={(event) => setGender(event.target.value as Gender | "")}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.gender)}
            aria-describedby={errors.gender ? "gender-error" : undefined}
            className="h-10 w-full rounded-md border px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="" disabled>
              Chọn giới tính
            </option>
            {genderOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {errors.gender ? (
            <p id="gender-error" className="text-sm text-destructive">{errors.gender}</p>
          ) : null}
        </div>

        <div className="space-y-2">
          <Label htmlFor="birthdate">Ngày sinh</Label>
          <Input
            id="birthdate"
            name="birthdate"
            type="date"
            autoComplete="bday"
            max={getVietnamToday()}
            placeholder="Chọn ngày sinh"
            value={birthdate}
            aria-invalid={Boolean(errors.birthdate)}
            aria-describedby={errors.birthdate ? "birthdate-error" : undefined}
            disabled={isSubmitting}
            onChange={(event) => setBirthdate(event.target.value)}
            className="h-10"
          />
          {errors.birthdate ? (
            <p id="birthdate-error" className="text-sm text-destructive">{errors.birthdate}</p>
          ) : null}
        </div>

        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="Nhập địa chỉ email"
            value={email}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "email-error" : undefined}
            disabled={isSubmitting}
            onChange={(event) => setEmail(event.target.value)}
            className="h-10"
          />
          {errors.email ? (
            <p id="email-error" className="text-sm text-destructive">{errors.email}</p>
          ) : null}
        </div>

        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="register-phone">Số điện thoại</Label>
          <Input
            id="register-phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="Nhập số điện thoại"
            value={phone}
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? "register-phone-error" : undefined}
            disabled={isSubmitting}
            onChange={(event) => setPhone(event.target.value)}
            className="h-10"
          />
          {errors.phone ? (
            <p id="register-phone-error" className="text-sm text-destructive">{errors.phone}</p>
          ) : null}
        </div>

        <div className="space-y-2">
          <Label htmlFor="register-password">Mật khẩu</Label>
          <div className="relative">
            <Input
              id="register-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Nhập mật khẩu"
              value={password}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? "register-password-error" : undefined}
              disabled={isSubmitting}
              onChange={(event) => setPassword(event.target.value)}
              className="h-10 pr-11"
            />
            <button
              type="button"
              aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              aria-pressed={showPassword}
              className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => setShowPassword((current) => !current)}
            >
              {showPassword ? (
                <EyeOff aria-hidden="true" className="size-4" />
              ) : (
                <Eye aria-hidden="true" className="size-4" />
              )}
            </button>
          </div>
          {errors.password ? (
            <p id="register-password-error" className="text-sm text-destructive">{errors.password}</p>
          ) : null}
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirm-password">Nhập lại mật khẩu</Label>
          <Input
            id="confirm-password"
            name="confirmPassword"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder="Nhập lại mật khẩu"
            value={confirmPassword}
            aria-invalid={Boolean(errors.confirmPassword)}
            aria-describedby={errors.confirmPassword ? "confirm-password-error" : undefined}
            disabled={isSubmitting}
            onChange={(event) => setConfirmPassword(event.target.value)}
            className="h-10"
          />
          {errors.confirmPassword ? (
            <p id="confirm-password-error" className="text-sm text-destructive">{errors.confirmPassword}</p>
          ) : null}
        </div>
      </div>

      <p className="text-sm leading-6 text-muted-foreground">
        Tài khoản được tạo dành riêng cho người bệnh. Hệ thống không yêu cầu bạn
        chọn vai trò.
      </p>

      <Button type="submit" size="lg" className="h-11 w-full" disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <LoaderCircle aria-hidden="true" className="animate-spin" />
            Đang tạo tài khoản...
          </>
        ) : (
          "Tạo tài khoản"
        )}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        Đã có tài khoản?{" "}
        <Link href={loginHref} className="font-semibold text-primary hover:underline">
          Đăng nhập
        </Link>
      </p>
    </form>
  );
}
