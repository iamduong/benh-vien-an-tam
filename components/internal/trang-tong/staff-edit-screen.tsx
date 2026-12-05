"use client";

import { ArrowLeft, Eye, EyeOff, Save, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import { ErrorState, LoadingState } from "@/components/shared/data-state";
import { PortalPageHeader, PortalSection } from "@/components/internal/portal-ui";
import { SafeMarkdown } from "@/components/shared/safe-markdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hospitalService } from "@/lib/services/hospital/HospitalService";
import {
  type HospitalStaffMember,
  type HospitalStaffRole,
  staffService,
} from "@/lib/services/hospital/StaffService";
import { uploadService } from "@/lib/services/upload/UploadService";
import { Department, Gender } from "@/types/models";

const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const maxImageSize = 5 * 1024 * 1024;

function Field({
  label,
  htmlFor,
  children,
  wide = false,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={wide ? "space-y-2 sm:col-span-2" : "space-y-2"}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

export function StaffEditScreen({
  accountUuid,
}: {
  accountUuid?: string;
}) {
  const router = useRouter();
  const isCreate = !accountUuid;
  const [member, setMember] = useState<HospitalStaffMember | null>(null);
  const [roles, setRoles] = useState<HospitalStaffRole[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [hospitalUuid, setHospitalUuid] = useState("");
  const [roleUuid, setRoleUuid] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [gender, setGender] = useState<Gender>(Gender.Other);
  const [birthdate, setBirthdate] = useState("");
  const [avatar, setAvatar] = useState("");
  const [slug, setSlug] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [departmentUuid, setDepartmentUuid] = useState("");
  const [introduction, setIntroduction] = useState("");
  const [expertise, setExpertise] = useState("");
  const [workplace, setWorkplace] = useState("");
  const [isFeatured, setIsFeatured] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const [previewIntroduction, setPreviewIntroduction] = useState(false);
  const [previewExpertise, setPreviewExpertise] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void hospitalService.getBranchProfile(controller.signal)
      .then(async ({ data: hospital }) => {
        const [staffResponse, departmentResponse] = await Promise.all([
          staffService.getAll(hospital.uuid, { page: 1, pageSize: 100 }, controller.signal),
          hospitalService.getAssignedDepartments(hospital.uuid, controller.signal),
        ]);
        const found = accountUuid
          ? staffResponse.data.Items.find((item) => item.accountUuid === accountUuid)
          : null;
        if (accountUuid && !found) throw new Error("Không tìm thấy nhân sự cần chỉnh sửa.");

        setHospitalUuid(hospital.uuid);
        setRoles(staffResponse.data.roles);
        setDepartments(departmentResponse.data.Items);
        if (found) {
          setMember(found);
          setRoleUuid(found.roleUuid);
          setName(found.DisplayName === found.phone ? "" : found.DisplayName);
          setPhone(found.phone);
          setEmail(found.email ?? "");
          setGender(found.gender ?? Gender.Other);
          setBirthdate(found.birthdate ?? "");
          setAvatar(found.avatar ?? "");
          setSlug(found.slug ?? "");
          setSpecialty(found.specialty ?? "");
          setDepartmentUuid(found.departmentUuid ?? "");
          setIntroduction(found.introduction ?? "");
          setExpertise(found.expertise ?? "");
          setWorkplace(found.workplace ?? "");
          setIsFeatured(found.isFeatured);
        } else {
          const defaultRole = staffResponse.data.roles.find((role) => !role.isDoctor)
            ?? staffResponse.data.roles[0];
          setRoleUuid(defaultRole?.uuid ?? "");
          setWorkplace(hospital.name);
        }
        setState("ready");
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) {
          setError(requestError instanceof Error ? requestError.message : "Không thể tải thông tin nhân sự.");
          setState("error");
        }
      });
    return () => controller.abort();
  }, [accountUuid]);

  useEffect(() => () => {
    if (imagePreview.startsWith("blob:")) URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  const selectedRole = roles.find((role) => role.uuid === roleUuid);
  const isDoctor = selectedRole?.isDoctor === true;

  function selectImage(file?: File) {
    if (!file) return;
    if (!imageTypes.includes(file.type)) {
      setError("Ảnh chỉ hỗ trợ JPG, PNG hoặc WebP.");
      return;
    }
    if (file.size > maxImageSize) {
      setError("Dung lượng ảnh không được vượt quá 5 MB.");
      return;
    }
    if (imagePreview.startsWith("blob:")) URL.revokeObjectURL(imagePreview);
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      let savedAvatar = avatar;
      if (imageFile) {
        const uploadResponse = await uploadService.uploadImage(imageFile);
        savedAvatar = uploadResponse.data.secureUri
          ?? uploadResponse.data.secureUrl
          ?? uploadResponse.data.uri
          ?? uploadResponse.data.url
          ?? "";
        if (!savedAvatar) throw new Error("Dịch vụ upload không trả về địa chỉ ảnh.");
      }

      const request = {
        phone: phone.trim(),
        roleUuid,
        name: name.trim(),
        avatar: savedAvatar,
        ...(isDoctor
          ? {
              specialty: specialty.trim(),
              slug: slug.trim(),
              introduction: introduction.trim(),
              expertise: expertise.trim(),
              workplace: workplace.trim(),
              departmentUuid: departments.find((department) => department.uuid === departmentUuid)?.uuid,
              isFeatured,
            }
          : {
              email: email.trim(),
              gender,
              birthdate,
            }),
      };

      if (member) {
        await staffService.update(hospitalUuid, member.accountUuid, request);
      } else {
        await staffService.create(hospitalUuid, { ...request, password });
      }
      router.push("/noi-bo/trang-tong/nhan-su");
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : "Không thể lưu thông tin nhân sự.");
    } finally {
      setSaving(false);
    }
  }

  if (state === "loading") return <LoadingState label="Đang tải biểu mẫu nhân sự" />;
  if (state === "error") return <ErrorState message={error} onRetry={() => window.location.reload()} />;

  return (
    <form onSubmit={(event) => void save(event)} className="space-y-6">
      <PortalPageHeader
        eyebrow="Nhân sự chi nhánh"
        title={isCreate ? "Thêm nhân sự" : `Chỉnh sửa ${member?.DisplayName ?? "nhân sự"}`}
        description="Cập nhật đầy đủ thông tin tài khoản và hồ sơ chuyên môn."
        actions={(
          <>
            <Button type="button" variant="outline" onClick={() => router.back()} disabled={saving}>
              <ArrowLeft />Quay lại
            </Button>
            <Button type="submit" disabled={saving || !roleUuid}>
              <Save />{saving ? "Đang lưu..." : isCreate ? "Tạo nhân sự" : "Lưu thay đổi"}
            </Button>
          </>
        )}
      />

      {error ? <p role="alert" className="border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}

      <div className="grid gap-6 xl:grid-cols-[19rem_minmax(0,1fr)]">
        <PortalSection title="Ảnh đại diện" description="JPG, PNG hoặc WebP · tối đa 5 MB">
          <div className="space-y-4 p-5">
            <div className="mx-auto flex aspect-square w-full max-w-64 items-center justify-center overflow-hidden rounded-xl border bg-slate-100">
              {imagePreview || avatar ? (
                <img src={imagePreview || avatar} alt={`Ảnh đại diện ${name}`} className="size-full object-cover" />
              ) : (
                <span className="text-sm text-muted-foreground">Chưa có ảnh</span>
              )}
            </div>
            <label htmlFor="staff-avatar" className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-md border bg-white px-4 text-sm font-medium hover:bg-slate-50">
              <Upload className="size-4" />Chọn ảnh từ máy
            </label>
            <Input id="staff-avatar" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => selectImage(event.target.files?.[0])} />
            {imageFile ? <p className="truncate text-xs text-emerald-700">{imageFile.name}</p> : null}
          </div>
        </PortalSection>

        <div className="space-y-6">
          <PortalSection title="Thông tin tài khoản">
            <div className="grid gap-5 p-5 sm:grid-cols-2">
              <Field label="Họ và tên" htmlFor="staff-name">
                <Input id="staff-name" placeholder="Ví dụ: Nguyễn Văn An" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={100} required />
              </Field>
              <Field label="Số điện thoại" htmlFor="staff-phone">
                <Input id="staff-phone" type="tel" placeholder="Ví dụ: 0912345678" value={phone} onChange={(event) => setPhone(event.target.value)} required pattern="(?:\+84|0)(?:3|5|7|8|9)[0-9]{8}" />
              </Field>
              <Field label="Vai trò" htmlFor="staff-role">
                <select id="staff-role" value={roleUuid} onChange={(event) => setRoleUuid(event.target.value)} className="h-10 w-full rounded-md border px-3 text-sm" required>
                  <option value="">Chọn vai trò</option>
                  {roles.map((role) => <option key={role.uuid} value={role.uuid}>{role.name}</option>)}
                </select>
              </Field>
              {isCreate ? (
                <Field label="Mật khẩu khởi tạo" htmlFor="staff-password">
                  <div className="relative">
                    <Input id="staff-password" type={showPassword ? "text" : "password"} placeholder="Tối thiểu 8 ký tự" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={72} required className="pr-10" />
                    <button type="button" className="absolute inset-y-0 right-2 text-muted-foreground" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}>
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </Field>
              ) : null}
            </div>
          </PortalSection>

          {isDoctor ? (
            <PortalSection title="Hồ sơ bác sĩ" description="Các trường này được hiển thị trên hồ sơ bác sĩ và trang dành cho bệnh nhân.">
              <div className="grid gap-5 p-5 sm:grid-cols-2">
                <Field label="Slug hồ sơ" htmlFor="doctor-slug">
                  <Input id="doctor-slug" value={slug} onChange={(event) => setSlug(event.target.value)} maxLength={200} placeholder="vi-du-bac-si-noi-khoa (tự tạo nếu để trống)" />
                </Field>
                <Field label="Chuyên môn" htmlFor="doctor-specialty">
                  <Input id="doctor-specialty" value={specialty} onChange={(event) => setSpecialty(event.target.value)} minLength={2} maxLength={100} placeholder="Ví dụ: Nội khoa, Tim mạch" required />
                </Field>
                <Field label="Nơi công tác" htmlFor="doctor-workplace" wide>
                  <Input id="doctor-workplace" value={workplace} onChange={(event) => setWorkplace(event.target.value)} maxLength={300} placeholder="Ví dụ: Bệnh viện Bạch Mai" required />
                </Field>
                <Field label="Chuyên khoa" htmlFor="doctor-department" wide>
                  <select id="doctor-department" value={departmentUuid} onChange={(event) => setDepartmentUuid(event.target.value)} className="h-10 w-full rounded-md border px-3 text-sm" required>
                    <option value="">Chọn chuyên khoa</option>
                    {departments.map((department) => <option key={department.uuid} value={department.uuid}>{department.name}</option>)}
                  </select>
                </Field>
                <Field label="Giới thiệu (Markdown)" htmlFor="doctor-introduction" wide>
                  {previewIntroduction ? <div className="min-h-40 rounded-md border p-3"><SafeMarkdown compact content={introduction || "Chưa có nội dung"} /></div> : <Textarea id="doctor-introduction" rows={8} maxLength={4000} value={introduction} onChange={(event) => setIntroduction(event.target.value)} placeholder="Giới thiệu quá trình công tác, định hướng chăm sóc và phong cách làm việc..." required />}
                  <Button type="button" variant="outline" size="sm" className="border-primary/40 text-primary hover:bg-primary/5 hover:text-primary" onClick={() => setPreviewIntroduction((value) => !value)}>{previewIntroduction ? "Soạn thảo" : "Xem trước"}</Button>
                </Field>
                <Field label="Kinh nghiệm và thế mạnh (Markdown)" htmlFor="doctor-expertise" wide>
                  {previewExpertise ? <div className="min-h-40 rounded-md border p-3"><SafeMarkdown compact content={expertise || "Chưa có nội dung"} /></div> : <Textarea id="doctor-expertise" rows={10} maxLength={6000} value={expertise} onChange={(event) => setExpertise(event.target.value)} placeholder="Liệt kê kinh nghiệm, kỹ thuật và lĩnh vực chuyên môn nổi bật..." required />}
                  <Button type="button" variant="outline" size="sm" className="border-primary/40 text-primary hover:bg-primary/5 hover:text-primary" onClick={() => setPreviewExpertise((value) => !value)}>{previewExpertise ? "Soạn thảo" : "Xem trước"}</Button>
                </Field>
                <label className="flex items-center gap-3 text-sm sm:col-span-2">
                  <input type="checkbox" checked={isFeatured} onChange={(event) => setIsFeatured(event.target.checked)} />
                  Đánh dấu là bác sĩ nổi bật
                </label>
              </div>
            </PortalSection>
          ) : (
            <PortalSection title="Hồ sơ nhân sự" description="Toàn bộ thông tin hồ sơ bệnh nhân được dùng cho nhân sự không phải bác sĩ.">
              <div className="grid gap-5 p-5 sm:grid-cols-2">
                <Field label="Email" htmlFor="staff-email">
                  <Input id="staff-email" type="email" placeholder="Ví dụ: nhansu@benhvien.vn" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required />
                </Field>
                <Field label="Giới tính" htmlFor="staff-gender">
                  <select id="staff-gender" value={gender} onChange={(event) => setGender(event.target.value as Gender)} className="h-10 w-full rounded-md border px-3 text-sm">
                    <option value={Gender.Male}>Nam</option><option value={Gender.Female}>Nữ</option><option value={Gender.Other}>Khác</option>
                  </select>
                </Field>
                <Field label="Ngày sinh" htmlFor="staff-birthdate">
                  <Input id="staff-birthdate" type="date" value={birthdate} onChange={(event) => setBirthdate(event.target.value)} max={new Date().toISOString().slice(0, 10)} required />
                </Field>
              </div>
            </PortalSection>
          )}
        </div>
      </div>
    </form>
  );
}
