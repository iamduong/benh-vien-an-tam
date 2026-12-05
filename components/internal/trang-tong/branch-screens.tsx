"use client";

import { Switch } from "@base-ui/react/switch";
import {
  Activity,
  CheckCircle2,
  DoorOpen,
  Eye,
  KeyRound,
  Pencil,
  Plus,
  Stethoscope,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { isAxiosError } from "axios";
import { useRouter } from "next/navigation";

import { ErrorState, LoadingState } from "@/components/shared/data-state";
import { SafeMarkdown } from "@/components/shared/safe-markdown";
import { DetailImage } from "@/components/detail/detail-image";
import {
  ApiImplementationRequired,
  DetailGrid,
  DetailItem,
  INTERNAL_PAGE_SIZE,
  MetricCard,
  MetricGrid,
  PortalPageHeader,
  PortalPagination,
  PortalSection,
  PortalTable,
  StatusPill,
} from "@/components/internal/portal-ui";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/toast/toast-context";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { HospitalWorkingScreen } from "@/components/internal/trang-tong/working-hours-screens";
import { DoctorShiftAssignmentScreen } from "@/components/internal/trang-tong/doctor-shift-assignment-screen";
import { HospitalReviewsScreen } from "@/components/internal/trang-tong/hospital-reviews-screen";
import { BranchAppointmentsScreen } from "@/components/internal/trang-tong/branch-appointments-screen";
import { InventoryListScreen } from "@/components/internal/trang-tong/warehouse-management";
import { StockMovementScreen } from "@/components/internal/trang-tong/warehouse-management/screens/stock-movement-screen";
import { markdownToPlainText } from "@/lib/format";
import {
  hospitalService,
  type HospitalUpdateRequest,
} from "@/lib/services/hospital/HospitalService";
import { roomService } from "@/lib/services/hospital/RoomService";
import {
  staffService,
  type HospitalStaffMember,
  type HospitalStaffRole,
} from "@/lib/services/hospital/StaffService";
import { departmentService } from "@/lib/services/department/DepartmentService";
import { medicalServiceService } from "@/lib/services/medical-service/MedicalServiceService";
import { uploadService } from "@/lib/services/upload/UploadService";
import {
  BaseStatus,
  Gender,
  RoomStatus,
  type Department,
  type Hospital,
  type HospitalAssignmentSelection,
  type MedicalService,
  type Room,
} from "@/types/models";

const dateFormatter = new Intl.DateTimeFormat("vi-VN");
const moneyFormatter = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
});

function formatSafeDate(value: Date | string | null | undefined) {
  const date = value instanceof Date ? value : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? dateFormatter.format(date) : "—";
}

export function BranchScreens({ slug }: { slug: string }) {
  switch (slug) {
    case "tong-quan": return <HospitalDashboard />;
    case "thong-tin-chi-nhanh": return <HospitalProfileScreen />;
    case "chuyen-khoa-dich-vu": return <AssignmentsScreen />;
    case "phong-kham": return <BranchRoomsScreen />;
    case "nhan-su": return <StaffAccountsScreen />;
    case "lich-hen": return <HospitalAppointmentsScreen />;
    case "don-thuoc": return <HospitalPrescriptionsScreen />;
    case "kho-thuoc": return <BranchWarehouseScreen />;
    case "danh-gia": return <HospitalReviewsScreen />;
    case "bao-cao": return <HospitalReportsScreen />;
    case "nhat-ky": return <HospitalAuditScreen />;
    case "gio-lam-viec-benh-vien": return <HospitalWorkingScreen view="booking-hours" />;
    case "phan-ca-lam-viec-bac-si": return <DoctorShiftAssignmentScreen />;
    default: return null;
  }
}

function HospitalDashboard() {
  return (
    <ApiImplementationRequired
      title="Tổng quan chi nhánh"
      description="Chưa có API tổng hợp dashboard vận hành chi nhánh."
    />
  );
}

function BranchWarehouseScreen() {
  const [section, setSection] = useState<"inventory" | "imports" | "exports">("inventory");
  const sections = { inventory: "Tồn kho", imports: "Phiếu nhập", exports: "Phiếu xuất" } as const;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Kho thuốc chi nhánh">
        {(["inventory", "imports", "exports"] as const).map((item) => (
          <Button key={item} type="button" variant={item === section ? "default" : "outline"} aria-pressed={item === section} onClick={() => setSection(item)}>
            {sections[item]}
          </Button>
        ))}
      </div>
      {section === "inventory" ? <InventoryListScreen /> : <StockMovementScreen key={section} kind={section} reviewOnly />}
    </div>
  );
}

function HospitalProfileScreen() {
  const [attempt, setAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const [previewMarkdown, setPreviewMarkdown] = useState(false);
  const [state, setState] = useState<
    | { status: "loading" }
    | {
        status: "success";
        hospital: Hospital;
        draft: HospitalProfileDraft;
        savedMessage?: string;
        saveError?: string;
      }
    | { status: "error"; message: string }
  >({ status: "loading" });

  useEffect(() => () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    hospitalService
      .getBranchProfile(controller.signal)
      .then((response) => {
        if (active) {
          setState({
            status: "success",
            hospital: response.data,
            draft: toHospitalProfileDraft(response.data),
          });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setState({
            status: "error",
            message: getHospitalSaveError(
              error,
              "Không thể tải thông tin chi nhánh. Vui lòng thử lại.",
            ),
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt]);

  if (state.status === "loading") {
    return <LoadingState label="Đang tải thông tin chi nhánh" />;
  }

  if (state.status === "error") {
    return (
      <ErrorState
        message={state.message}
        onRetry={() => {
          setState({ status: "loading" });
          setAttempt((current) => current + 1);
        }}
      />
    );
  }

  const { hospital, draft } = state;
  const isActive = hospital.status === BaseStatus.Active;

  function updateDraft<K extends keyof HospitalProfileDraft>(
    key: K,
    value: HospitalProfileDraft[K],
  ) {
    setState((current) =>
      current.status === "success"
        ? {
            ...current,
            draft: { ...current.draft, [key]: value },
            savedMessage: undefined,
            saveError: undefined,
          }
        : current,
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.status !== "success" || isSaving) return;
    const markdownChanged = draft.description.trim() !== hospital.description.trim() ||
      draft.detailService.trim() !== hospital.detailService.trim();
    if (markdownChanged && !previewMarkdown) {
      setPreviewMarkdown(true);
      setState({ ...state, savedMessage: undefined, saveError: "Hãy kiểm tra bản xem trước Markdown, rồi bấm Lưu thay đổi để xác nhận." });
      return;
    }

    setIsSaving(true);
    setState((current) =>
      current.status === "success"
        ? { ...current, savedMessage: undefined, saveError: undefined }
        : current,
    );

    const request: HospitalUpdateRequest = {
      image: hospital.image,
      mapUrl: draft.mapUrl.trim(),
      slug: draft.slug.trim(),
      name: draft.name.trim(),
      address: draft.address.trim(),
      numberOfRoom: Number(draft.numberOfRoom),
      description: draft.description.trim(),
      detailService: draft.detailService.trim(),
      workingHour: draft.workingHour.trim(),
    };

    try {
      if (imageFile) {
        const { data } = await uploadService.uploadImage(imageFile);
        const url = data.secureUrl ?? data.secureUri ?? data.url ?? data.uri;
        if (!url) throw new Error("Không thể lấy đường dẫn ảnh đã tải lên.");
        request.image = url;
      }
      const response = await hospitalService.updateBranchProfile(
        hospital.uuid,
        request,
      );
      setState({
        status: "success",
        hospital: response.data,
        draft: toHospitalProfileDraft(response.data),
        savedMessage: response.message,
      });
      setImageFile(null);
      setImagePreview("");
    } catch (error) {
      setState((current) =>
        current.status === "success"
          ? { ...current, saveError: getHospitalSaveError(error) }
          : current,
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form
      id="hospital-profile-form"
      onSubmit={handleSubmit}
      className="space-y-6"
    >
      <PortalPageHeader
        eyebrow="Thiết lập chi nhánh"
        title="Thông tin chi nhánh"
        description="Cập nhật thông tin công khai của chi nhánh."
        actions={
          <Button type="submit" disabled={isSaving}>
            {isSaving ? "Đang lưu..." : "Lưu thay đổi"}
          </Button>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <PortalSection title="Thông tin hiển thị">
          <div className="grid gap-5 p-5 sm:grid-cols-2">
            <Field
              label="Tên cơ sở"
              value={draft.name}
              onChange={(value) => updateDraft("name", value)}
              required
              disabled={isSaving}
            />
            <Field
              label="slug"
              value={draft.slug}
              onChange={(value) => updateDraft("slug", value)}
              required
              disabled={isSaving}
            />
            <div className="sm:col-span-2">
              <Field
                label="Địa chỉ"
                value={draft.address}
                onChange={(value) => updateDraft("address", value)}
                required
                disabled={isSaving}
              />
            </div>
            <Field
              label="Giờ làm việc"
              value={draft.workingHour}
              onChange={(value) => updateDraft("workingHour", value)}
              required
              disabled={isSaving}
            />
            <Field
              label="Số phòng"
              value={draft.numberOfRoom}
              onChange={(value) => updateDraft("numberOfRoom", value)}
              type="number"
              min="1"
              step="1"
              required
              disabled={isSaving}
            />
            <div className="space-y-2 sm:col-span-2">
              <Field label="Đường dẫn bản đồ" value={draft.mapUrl} onChange={(value) => updateDraft("mapUrl", value)} type="url" disabled={isSaving} />
            </div>
            <div className="space-y-3 sm:col-span-2">
              <Button type="button" variant="outline" size="sm" aria-pressed={previewMarkdown} onClick={() => setPreviewMarkdown((value) => !value)}>
                {previewMarkdown ? "Quay lại soạn thảo" : "Xem trước Markdown"}
              </Button>
              {([ ["description", "Mô tả"], ["detailService", "Chi tiết dịch vụ"] ] as const).map(([key, label]) => (
                <div key={key} className="space-y-2">
                  <Label htmlFor={`branch-${key}`}>{label}</Label>
                  {previewMarkdown ? (
                    <div id={`branch-${key}`} className="min-h-20 rounded-md border p-3 text-sm">
                      {draft[key].trim() ? <SafeMarkdown content={draft[key]} /> : <p>Chưa có nội dung.</p>}
                    </div>
                  ) : (
                    <Textarea id={`branch-${key}`} rows={6} value={draft[key]} onChange={(event) => updateDraft(key, event.currentTarget.value)} disabled={isSaving} />
                  )}
                </div>
              ))}
            </div>
            {state.savedMessage ? (
              <p
                role="status"
                className="text-sm font-medium text-emerald-700 sm:col-span-2"
              >
                {state.savedMessage}
              </p>
            ) : null}
            {state.saveError ? (
              <p
                role="alert"
                className="text-sm font-medium text-destructive sm:col-span-2"
              >
                {state.saveError}
              </p>
            ) : null}
          </div>
        </PortalSection>
        <PortalSection title="Trạng thái xuất bản">
          <div className="space-y-4 p-5">
            <div className="relative mx-auto flex aspect-square w-full max-w-64 items-center justify-center overflow-hidden rounded-xl border bg-slate-100">
              <DetailImage
                key={imagePreview || hospital.image}
                src={imagePreview || hospital.image}
                alt={`Ảnh ${hospital.name}`}
                fallbackSrc="/images/hospital-campus-placeholder.svg"
                unoptimized={Boolean(imagePreview)}
              />
            </div>
            <label htmlFor="branch-image" className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-md border bg-white px-4 text-sm font-medium transition-colors hover:bg-slate-50">
              <Upload className="size-4" />Chọn ảnh chi nhánh
            </label>
            <Input key={hospital.updatedAt.toISOString()} id="branch-image" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={isSaving} onChange={(event) => {
              const file = event.currentTarget.files?.[0] ?? null;
              setImageFile(file);
              setImagePreview(file ? URL.createObjectURL(file) : "");
            }} />
            {imageFile ? <p className="truncate text-center text-xs text-emerald-700">{imageFile.name}</p> : <p className="text-center text-xs text-muted-foreground">JPG, PNG hoặc WebP</p>}
          </div>
          <DetailGrid>
            <DetailItem label="Trạng thái" value={<StatusPill tone={isActive ? "green" : "amber"}>{isActive ? "Hoạt động" : "Tạm ngưng"}</StatusPill>} />
            <DetailItem label="UUID cơ sở" value={<span className="break-all font-mono text-xs">{hospital.uuid}</span>} />
            <DetailItem label="Cập nhật cuối" value={formatHospitalDate(hospital.updatedAt)} />
          </DetailGrid>
        </PortalSection>
      </div>
    </form>
  );
}

function AssignmentsScreen() {
  const { success, error: showError } = useToast();
  const [attempt, setAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [detailItem, setDetailItem] = useState<{
    kind: "department" | "service";
    item: AssignmentItem;
  } | null>(null);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | {
        status: "success";
        hospital: Hospital;
        departments: Department[];
        services: MedicalService[];
        assigned: HospitalAssignmentSelection;
        selected: HospitalAssignmentSelection;
      }
  >({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    queueMicrotask(() => {
      if (active) setState({ status: "loading" });
    });
    hospitalService
      .getBranchProfile(controller.signal)
      .then(async (hospitalResponse) => {
        const hospital = hospitalResponse.data;
        const [
          departmentResponse,
          serviceResponse,
          assignedDepartmentResponse,
          assignedServiceResponse,
        ] = await Promise.all([
          departmentService.getAll(
            { page: 1, pageSize: 10, status: BaseStatus.Active },
            controller.signal,
          ),
          medicalServiceService.getAll(
            { page: 1, pageSize: 10 },
            controller.signal,
          ),
          hospitalService.getAssignedDepartments(
            hospital.uuid,
            controller.signal,
          ),
          hospitalService.getAssignedMedicalServices(
            hospital.uuid,
            controller.signal,
          ),
        ]);
        const [departmentPages, servicePages, assignedDepartmentPages, assignedServicePages] = await Promise.all([
          fetchRemainingPages(departmentResponse.data.TotalPages, (page) => departmentService.getAll({ page, pageSize: 10, status: BaseStatus.Active }, controller.signal)),
          fetchRemainingPages(serviceResponse.data.TotalPages, (page) => medicalServiceService.getAll({ page, pageSize: 10 }, controller.signal)),
          fetchRemainingPages(assignedDepartmentResponse.data.TotalPages, (page) => hospitalService.getAssignedDepartments(hospital.uuid, controller.signal, page)),
          fetchRemainingPages(assignedServiceResponse.data.TotalPages, (page) => hospitalService.getAssignedMedicalServices(hospital.uuid, controller.signal, page)),
        ]);

        if (!active) return;

        const assigned = {
          departmentUuids: [...assignedDepartmentResponse.data.Items, ...assignedDepartmentPages].map(
            (department) => department.uuid,
          ),
          medicalServiceUuids: [...assignedServiceResponse.data.Items, ...assignedServicePages].map(
            (service) => service.uuid,
          ),
        };
        setState({
          status: "success",
          hospital,
          departments: [...departmentResponse.data.Items, ...departmentPages],
          services: [...serviceResponse.data.Items, ...servicePages],
          assigned,
          selected: {
            departmentUuids: [...assigned.departmentUuids],
            medicalServiceUuids: [...assigned.medicalServiceUuids],
          },
        });
      })
      .catch((error: unknown) => {
        if (active) {
          setState({
            status: "error",
            message: getHospitalSaveError(
              error,
              "Không thể tải chuyên khoa và dịch vụ. Vui lòng thử lại.",
            ),
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt]);

  if (state.status === "loading") {
    return <LoadingState label="Đang tải chuyên khoa và dịch vụ chi nhánh" />;
  }

  if (state.status === "error") {
    return (
      <ErrorState
        message={state.message}
        onRetry={() => setAttempt((current) => current + 1)}
      />
    );
  }

  async function toggleAssignment(
    key: keyof HospitalAssignmentSelection,
    uuid: string,
  ) {
    if (isSaving || state.status !== "success") return;

    const selected = new Set(state.selected[key]);
    if (selected.has(uuid)) selected.delete(uuid);
    else selected.add(uuid);
    const nextSelection: HospitalAssignmentSelection = {
      ...state.selected,
      [key]: [...selected],
    };

    setIsSaving(true);
    try {
      const response = await hospitalService.updateAssignments(
        state.hospital.uuid,
        nextSelection,
      );
      setState((current) =>
        current.status === "success"
          ? {
              ...current,
              assigned: response.data,
              selected: {
                departmentUuids: [...response.data.departmentUuids],
                medicalServiceUuids: [...response.data.medicalServiceUuids],
              },
            }
          : current,
      );
      success(
        "Đã cập nhật danh mục chi nhánh",
        response.message || "Trạng thái sử dụng đã được cập nhật.",
      );
    } catch (error) {
      showError(
        "Không thể cập nhật danh mục",
        getHospitalSaveError(error, "Vui lòng thử lại."),
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow={`Phân bổ danh mục · ${state.hospital.name}`}
        title="Chuyên khoa và dịch vụ"
        description="Bật hoặc tắt trực tiếp danh mục được cung cấp tại chi nhánh."
      />
      <MetricGrid>
        <MetricCard
          label="Tổng số dịch vụ"
          value={String(state.services.length)}
          detail={`${state.selected.medicalServiceUuids.length} dịch vụ đang sử dụng`}
          icon={<Activity className="size-5" />}
        />
        <MetricCard
          label="Tổng số khoa"
          value={String(state.departments.length)}
          detail={`${state.selected.departmentUuids.length} khoa đang sử dụng`}
          icon={<Stethoscope className="size-5" />}
        />
        <MetricCard
          label="Đang sử dụng khoa"
          value={String(state.selected.departmentUuids.length)}
          detail="Được phân bổ cho chi nhánh"
          icon={<CheckCircle2 className="size-5" />}
          tone="green"
        />
        <MetricCard
          label="Đang sử dụng dịch vụ"
          value={String(state.selected.medicalServiceUuids.length)}
          detail="Được phân bổ cho chi nhánh"
          icon={<CheckCircle2 className="size-5" />}
          tone="cyan"
        />
      </MetricGrid>
      <div className="grid grid-cols-1 items-start gap-6">
        <div className="min-w-0">
          <AssignmentList
            title="Chuyên khoa"
            kind="department"
            items={state.departments}
            selectedUuids={state.selected.departmentUuids}
            disabled={isSaving}
            onToggle={(uuid) => void toggleAssignment("departmentUuids", uuid)}
            onViewDetail={(item) => setDetailItem({ kind: "department", item })}
          />
        </div>
        <div className="min-w-0">
          <AssignmentList
            title="Dịch vụ"
            kind="service"
            items={state.services}
            selectedUuids={state.selected.medicalServiceUuids}
            disabled={isSaving}
            onToggle={(uuid) => void toggleAssignment("medicalServiceUuids", uuid)}
            onViewDetail={(item) => setDetailItem({ kind: "service", item })}
          />
        </div>
      </div>
      <Dialog open={Boolean(detailItem)} onOpenChange={(open) => { if (!open) setDetailItem(null); }}>
        <DialogContent className="max-w-4xl">
          {detailItem ? (
            <>
              <DialogHeader>
                <DialogTitle>{detailItem.item.name}</DialogTitle>
                <DialogDescription>
                  Thông tin chi tiết {detailItem.kind === "department" ? "khoa khám" : "dịch vụ khám"}.
                </DialogDescription>
              </DialogHeader>
              {detailItem.kind === "service" ? (
                <MedicalServiceAssignmentDetail
                  item={detailItem.item}
                  active={selectedStatus(detailItem.item.uuid, state.selected)}
                />
              ) : (
                <>
                  <DetailGrid>
                    <DetailItem label="Slug" value={detailItem.item.slug} />
                    <DetailItem label="Trạng thái" value={selectedStatus(detailItem.item.uuid, state.selected) ? "Đang sử dụng" : "Chưa sử dụng"} />
                  </DetailGrid>
                  <section className="rounded-lg border p-4">
                    <h3 className="mb-2 font-semibold text-[#173b57]">Mô tả chuyên khoa</h3>
                    <SafeMarkdown content={detailItem.item.description} />
                  </section>
                </>
              )}
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

type AssignmentItem = {
  uuid: string;
  name: string;
  slug: string;
  description: string;
  detailService?: string;
  image?: string;
  icon?: string;
  price?: number;
  isInsured?: boolean;
  insuranceCap?: number;
  updatedAt: Date;
};

function MedicalServiceAssignmentDetail({
  item,
  active,
}: {
  item: AssignmentItem;
  active: boolean;
}) {
  return (
    <div className="space-y-5">
      <section className="grid gap-4 rounded-xl border bg-slate-50 p-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
        <div className="flex min-h-28 items-center justify-center overflow-hidden rounded-lg border bg-white">
          {item.image ? (
            <img
              src={item.image}
              alt={`Hình ảnh ${item.name}`}
              className="h-full min-h-28 w-full object-cover"
            />
          ) : (
            <Activity className="size-9 text-muted-foreground" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-col justify-center">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">Dịch vụ y tế</p>
          <h3 className="mt-1 text-xl font-bold text-[#173b57]">{item.name}</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Thông tin dịch vụ được cung cấp tại chi nhánh hiện tại.
          </p>
        </div>
      </section>
      <section className="rounded-xl border p-4">
        <h3 className="mb-4 font-semibold text-[#173b57]">Thông tin dịch vụ</h3>
        <DetailGrid>
          <DetailItem label="Slug" value={<span className="break-all font-mono text-xs">{item.slug}</span>} />
          <DetailItem label="Trạng thái" value={active ? "Đang sử dụng" : "Chưa sử dụng"} />
          <DetailItem label="Giá tiền" value={moneyFormatter.format(item.price ?? 0)} />
          <DetailItem label="Bảo hiểm" value={item.isInsured ? `Có · ${Math.round((item.insuranceCap ?? 0) * 100)}%` : "Không áp dụng"} />
        </DetailGrid>
      </section>
      <section className="rounded-xl border p-4">
        <h3 className="mb-2 font-semibold text-[#173b57]">Mô tả dịch vụ</h3>
        <SafeMarkdown content={item.description} />
      </section>
      {item.detailService ? (
        <section className="rounded-xl border p-4">
          <h3 className="mb-2 font-semibold text-[#173b57]">Chi tiết thực hiện</h3>
          <SafeMarkdown content={item.detailService} />
        </section>
      ) : null}
    </div>
  );
}

function AssignmentList({
  title,
  kind,
  items,
  selectedUuids,
  disabled,
  onToggle,
  onViewDetail,
}: {
  title: string;
  kind: "department" | "service";
  items: AssignmentItem[];
  selectedUuids: string[];
  disabled: boolean;
  onToggle: (uuid: string) => void | Promise<void>;
  onViewDetail?: (item: AssignmentItem) => void;
}) {
  const [draftQuery, setDraftQuery] = useState("");
  const [draftStatus, setDraftStatus] = useState<"all" | "active" | "inactive">("all");
  const [draftInsurance, setDraftInsurance] = useState<"all" | "insured" | "uninsured">("all");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("all");
  const [insurance, setInsurance] = useState<"all" | "insured" | "uninsured">("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);
  const filteredItems = items.filter((item) =>
    `${item.name} ${item.description}`
      .toLocaleLowerCase("vi")
      .includes(query.trim().toLocaleLowerCase("vi")) &&
      (status === "all" ||
      (status === "active" && selectedUuids.includes(item.uuid)) ||
      (status === "inactive" && !selectedUuids.includes(item.uuid))) &&
    (kind !== "service" ||
      insurance === "all" ||
      (insurance === "insured" && item.isInsured) ||
      (insurance === "uninsured" && !item.isInsured)),
  );
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedItems = filteredItems.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );
  const rows = paginatedItems.map((item) => {
    const isSelected = selectedUuids.includes(item.uuid);
    const statusSwitch = (
      <div key={`${item.uuid}-status`} className="flex items-center whitespace-nowrap">
        <Switch.Root
          aria-label={`${isSelected ? "Tắt" : "Kích hoạt"} ${item.name}`}
          checked={isSelected}
          disabled={disabled}
          onCheckedChange={() => void onToggle(item.uuid)}
          className="group inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-slate-300 p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-[checked]:bg-primary data-[disabled]:cursor-wait data-[disabled]:opacity-60"
        >
          <Switch.Thumb className="size-5 rounded-full bg-white shadow-sm transition-transform group-data-[checked]:translate-x-5" />
        </Switch.Root>
      </div>
    );

    if (kind === "department") {
      return [
        <div key={`${item.uuid}-name`} className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            {item.icon ? (
              <img
                src={item.icon}
                alt=""
                className="size-7 rounded-md object-contain"
                onError={(event) => {
                  event.currentTarget.classList.add("hidden");
                  event.currentTarget.nextElementSibling?.classList.remove("hidden");
                }}
              />
            ) : null}
            <Stethoscope
              className={item.icon ? "hidden size-5" : "size-5"}
              aria-hidden="true"
            />
          </span>
          <div>
            <p className="font-semibold">{item.name}</p>
          </div>
        </div>,
        item.slug,
        <span key={`${item.uuid}-description`} className="block max-w-96 whitespace-normal text-muted-foreground">
          {markdownToPlainText(item.description) || "Chưa có mô tả"}
        </span>,
        statusSwitch,
        isSelected ? formatSafeDate(item.updatedAt) : "—",
      ];
    }

    return [
      <div key={`${item.uuid}-name`}>
        <p className="font-semibold">{item.name}</p>
        <p className="mt-1 font-mono text-xs font-normal text-muted-foreground">{item.slug}</p>
      </div>,
      <span key={`${item.uuid}-description`} className="block max-w-96 whitespace-normal text-muted-foreground">
        {markdownToPlainText(item.description) || "Chưa có mô tả"}
      </span>,
      typeof item.price === "number" ? moneyFormatter.format(item.price) : "—",
      item.isInsured ? `Có · ${Math.round((item.insuranceCap ?? 0) * 100)}%` : "Không",
      statusSwitch,
      isSelected ? formatSafeDate(item.updatedAt) : "—",
      <Button key={`${item.uuid}-detail`} type="button" size="sm" variant="outline" onClick={() => onViewDetail?.(item)}>
        Xem chi tiết
      </Button>,
    ];
  });

  return (
    <PortalSection
      title={title}
      description={`${selectedUuids.length}/${items.length} đang áp dụng`}
    >
      <form className="flex flex-wrap items-center gap-3 border-b bg-[#fbfdfe] p-4" onSubmit={(event) => {
        event.preventDefault();
        setQuery(draftQuery);
        setStatus(draftStatus);
        setInsurance(draftInsurance);
        setPage(1);
      }}>
        <label className="relative min-w-56 flex-1">
            <span className="sr-only">Tìm {title.toLocaleLowerCase("vi")}</span>
            <Input
              value={draftQuery}
              onChange={(event) => setDraftQuery(event.currentTarget.value)}
              placeholder={`Tìm ${title.toLocaleLowerCase("vi")}...`}
              className="h-10"
            />
        </label>
        <select
            value={draftStatus}
            onChange={(event) =>
              setDraftStatus(event.currentTarget.value as typeof draftStatus)
            }
            aria-label={`Lọc trạng thái ${title.toLocaleLowerCase("vi")}`}
            className="h-10 rounded-md border bg-white px-3 text-sm"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="active">Đang sử dụng</option>
          <option value="inactive">Chưa sử dụng</option>
        </select>
        {kind === "service" ? (
          <select
            value={draftInsurance}
            onChange={(event) => setDraftInsurance(event.currentTarget.value as typeof draftInsurance)}
            aria-label="Lọc bảo hiểm"
            className="h-10 rounded-md border bg-white px-3 text-sm"
          >
            <option value="all">Tất cả bảo hiểm</option>
            <option value="insured">Có bảo hiểm</option>
            <option value="uninsured">Không có bảo hiểm</option>
          </select>
        ) : null}
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="outline" className="h-10" onClick={() => {
            setDraftQuery("");
            setDraftStatus("all");
            setDraftInsurance("all");
            setQuery("");
            setStatus("all");
            setInsurance("all");
            setPage(1);
          }}>Đặt lại</Button>
          <Button type="submit" className="h-10">Lọc</Button>
        </div>
      </form>
      {filteredItems.length > 0 ? (
        <PortalTable
          caption={`Danh sách ${title.toLocaleLowerCase("vi")}`}
          columns={kind === "department"
            ? [title, "Slug", "Mô tả", "Trạng thái", "Ngày kích hoạt"]
            : [title, "Mô tả", "Giá tiền", "Bảo hiểm", "Trạng thái", "Ngày kích hoạt", "Thao tác"]}
          rows={rows}
        />
      ) : (
        <p className="p-8 text-center text-sm text-muted-foreground">
          Không tìm thấy {title.toLocaleLowerCase("vi")} phù hợp.
        </p>
      )}
      <PortalPagination
        page={safePage}
        pageSize={pageSize}
        totalItems={filteredItems.length}
        onPageChange={setPage}
        onPageSizeChange={(value) => {
          setPageSize(value);
          setPage(1);
        }}
        alwaysVisible
      />
    </PortalSection>
  );
}

function selectedStatus(uuid: string, selection: HospitalAssignmentSelection) {
  return selection.departmentUuids.includes(uuid) ||
    selection.medicalServiceUuids.includes(uuid);
}

async function fetchRemainingPages<T>(totalPages: number, loadPage: (page: number) => Promise<{ data: { Items: T[] } }>) {
  const responses = await Promise.all(Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) => loadPage(index + 2)));
  return responses.flatMap((response) => response.data.Items);
}

const roomStatuses = {
  [RoomStatus.Available]: { label: "Khả dụng", tone: "green" },
  [RoomStatus.Occupied]: { label: "Đang sử dụng", tone: "blue" },
  [RoomStatus.Maintenance]: { label: "Bảo trì", tone: "amber" },
  [RoomStatus.Disabled]: { label: "Vô hiệu hóa", tone: "red" },
} as const;

const emptyRoomFilters = { search: "", status: "all" as RoomStatus | "all" };

export function BranchRoomsScreen() {
  const [attempt, setAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState("");
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [roomName, setRoomName] = useState("");
  const [roomStatus, setRoomStatus] = useState<RoomStatus>(
    RoomStatus.Available,
  );
  const [draftFilters, setDraftFilters] = useState(emptyRoomFilters);
  const [filters, setFilters] = useState(emptyRoomFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "success"; hospital: Hospital; rooms: Room[] }
  >({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    hospitalService
      .getBranchProfile(controller.signal)
      .then(async (response) => {
        const hospital = response.data;
        const roomsResponse = await roomService.getAll(
          hospital.uuid,
          { page: 1, pageSize: 100 },
          controller.signal,
        );
        const remainingPages = await Promise.all(
          Array.from(
            { length: Math.max(roomsResponse.data.TotalPages - 1, 0) },
            (_, index) =>
              roomService.getAll(
                hospital.uuid,
                {
                  page: index + 2,
                  pageSize: 100,
                },
                controller.signal,
              ),
          ),
        );

        if (active) {
          setState({
            status: "success",
            hospital,
            rooms: [
              ...roomsResponse.data.Items,
              ...remainingPages.flatMap((page) => page.data.Items),
            ],
          });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setState({
            status: "error",
            message: getRoomError(
              error,
              "Không thể tải danh sách phòng khám. Vui lòng thử lại.",
            ),
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt]);

  if (state.status === "loading") {
    return <LoadingState label="Đang tải danh sách phòng khám" />;
  }

  if (state.status === "error") {
    return (
      <ErrorState
        message={state.message}
        onRetry={() => {
          setState({ status: "loading" });
          setAttempt((current) => current + 1);
        }}
      />
    );
  }

  const { hospital, rooms } = state;
  const atCapacity = rooms.length >= hospital.numberOfRoom;
  const capacityPercent =
    hospital.numberOfRoom > 0
      ? Math.min((rooms.length / hospital.numberOfRoom) * 100, 100)
      : 0;
  const normalizedSearch = filters.search.trim().toLocaleLowerCase("vi");
  const visibleRooms = rooms.filter((room) =>
    (filters.status === "all" || room.status === filters.status) &&
    room.name.toLocaleLowerCase("vi").includes(normalizedSearch),
  );
  const totalPages = Math.max(1, Math.ceil(visibleRooms.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRooms = visibleRooms.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );

  function openCreateForm() {
    setEditingRoom(null);
    setRoomName("");
    setRoomStatus(RoomStatus.Available);
    setShowForm(true);
    setMessage("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.status !== "success" || isSaving) return;

    const name = roomName.trim();
    const status = roomStatus;
    if (!name) {
      setMessage("Vui lòng nhập tên phòng.");
      return;
    }
    setIsSaving(true);
    setMessage("");

    try {
      if (editingRoom) {
        const response = await roomService.update(hospital.uuid, editingRoom.uuid, {
          name,
          status: status !== editingRoom.status ? status : undefined,
        });
        setState((current) =>
          current.status === "success"
            ? {
                ...current,
                rooms: current.rooms.map((room) =>
                  room.uuid === response.data.uuid ? response.data : room,
                ),
              }
            : current,
        );
        setMessage(`Đã cập nhật ${name}.`);
      } else {
        const response = await roomService.create(hospital.uuid, {
          name: name,
          status: status,
        });
        setState((current) =>
          current.status === "success"
            ? { ...current, rooms: [...current.rooms, response.data] }
            : current,
        );
        setMessage(`Đã thêm ${name}.`);
      }

      setEditingRoom(null);
      setShowForm(false);
    } catch (error) {
      setMessage(getRoomError(error, "Không thể lưu phòng. Vui lòng thử lại."));
    } finally {
      setIsSaving(false);
    }
  }

  async function toggleRoom(room: Room) {
    if (state.status !== "success" || isSaving) return;
    setIsSaving(true);
    setMessage("");

    try {
      const enabled = room.status === RoomStatus.Disabled;
      const { data } = await roomService.update(hospital.uuid, room.uuid, {
        status: enabled ? RoomStatus.Available : RoomStatus.Disabled,
      });
      setState((current) =>
        current.status === "success"
          ? {
              ...current,
              rooms: current.rooms.map((item) => item.uuid === data.uuid ? data : item),
            }
          : current,
      );
      setMessage(enabled ? `Đã kích hoạt ${data.name}.` : `Đã vô hiệu hóa ${data.name}.`);
      if (editingRoom?.uuid === room.uuid) {
        setEditingRoom(null);
        setShowForm(false);
      }
    } catch (error) {
      setMessage(getRoomError(error, "Không thể đổi trạng thái phòng. Vui lòng thử lại."));
    } finally {
      setIsSaving(false);
    }
  }

  const roomRows = paginatedRooms.map((room) => {
    const disabled = room.status === RoomStatus.Disabled;
    return [
      <div key={`${room.uuid}-name`} className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <DoorOpen className="size-5" aria-hidden="true" />
        </span>
        <span className="font-semibold">{room.name}</span>
      </div>,
      <div key={`${room.uuid}-status`} className="flex items-center whitespace-nowrap">
        <Switch.Root
          aria-label={`${disabled ? "Kích hoạt" : "Vô hiệu hóa"} ${room.name}`}
          checked={!disabled}
          disabled={isSaving}
          onCheckedChange={() => void toggleRoom(room)}
          className="group inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-slate-300 p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-[checked]:bg-primary data-[disabled]:cursor-wait data-[disabled]:opacity-60"
        >
          <Switch.Thumb className="size-5 rounded-full bg-white shadow-sm transition-transform group-data-[checked]:translate-x-5" />
        </Switch.Root>
      </div>,
      formatHospitalDate(room.updatedAt),
      <div key={`${room.uuid}-actions`} className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={isSaving} onClick={() => { setEditingRoom(room); setRoomName(room.name); setRoomStatus(room.status); setShowForm(true); setMessage(""); }}><Pencil />Sửa</Button>
      </div>,
    ];
  });

  return (
    <div className="space-y-6">
      <PortalPageHeader eyebrow="Vận hành cơ sở" title="Phòng khám" description={hospital.name} actions={<Button type="button" size="sm" onClick={openCreateForm} disabled={atCapacity || isSaving}><Plus />Thêm phòng</Button>} />
      <PortalSection title="Sức chứa phòng" description={`${rooms.length} trên tối đa ${hospital.numberOfRoom} phòng`}>
        <div className="p-5">
          <div className="mb-2 flex items-center justify-between gap-4 text-sm"><span className="font-medium">Mức sử dụng cấu hình</span><span className={atCapacity ? "font-semibold text-red-600" : "text-muted-foreground"}>{Math.round(capacityPercent)}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${atCapacity ? "bg-red-500" : "bg-primary"}`} style={{ width: `${capacityPercent}%` }} /></div>
        </div>
      </PortalSection>
      {showForm ? (
        <PortalSection title={editingRoom ? `Chỉnh sửa ${editingRoom.name}` : "Thêm phòng mới"} description={editingRoom ? undefined : `Còn ${Math.max(hospital.numberOfRoom - rooms.length, 0)} vị trí có thể tạo.`}>
          <form onSubmit={handleSubmit} className="grid gap-5 p-5 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="room-name">Tên phòng</Label><Input id="room-name" name="name" maxLength={100} value={roomName} onChange={(event) => setRoomName(event.currentTarget.value)} placeholder="Ví dụ: Phòng khám A2" required disabled={isSaving} /></div>
            <div className="space-y-2">
              <Label htmlFor="room-status">Trạng thái</Label>
              <select id="room-status" name="status" value={roomStatus} onChange={(event) => setRoomStatus(event.currentTarget.value as RoomStatus)} disabled={isSaving || editingRoom?.status === RoomStatus.Disabled} className="h-10 w-full rounded-md border px-3 text-sm">
                {Object.entries(roomStatuses).filter(([value]) => value !== RoomStatus.Disabled || editingRoom?.status === RoomStatus.Disabled)
                  .map(([value, status]) => <option key={value} value={value}>{status.label}</option>)}
              </select>
            </div>
            <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={isSaving || (!editingRoom && atCapacity)}>{isSaving ? "Đang lưu..." : editingRoom ? "Lưu thay đổi" : "Thêm phòng"}</Button><Button type="button" variant="outline" disabled={isSaving} onClick={() => { setShowForm(false); setEditingRoom(null); setRoomName(""); setRoomStatus(RoomStatus.Available); }}>Hủy</Button></div>
          </form>
        </PortalSection>
      ) : null}
      {message ? <p role={message.startsWith("Không thể") ? "alert" : "status"} className={`border px-4 py-3 text-sm ${message.startsWith("Không thể") ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>{message}</p> : null}
      <PortalSection title="Danh sách phòng">
        <form className="flex flex-wrap items-center gap-3 border-b bg-[#fbfdfe] p-4" onSubmit={(event) => {
          event.preventDefault();
          setFilters(draftFilters);
          setPage(1);
        }}>
          <label className="min-w-56 flex-1">
            <span className="sr-only">Tìm theo tên phòng</span>
            <Input
              value={draftFilters.search}
              onChange={(event) => setDraftFilters({ ...draftFilters, search: event.currentTarget.value })}
              placeholder="Tìm theo tên phòng"
              className="h-10"
            />
          </label>
          <label className="w-full sm:w-52">
            <span className="sr-only">Lọc theo trạng thái phòng</span>
            <select
              value={draftFilters.status}
              onChange={(event) => setDraftFilters({ ...draftFilters, status: event.currentTarget.value as RoomStatus | "all" })}
              className="h-10 w-full rounded-md border bg-white px-3 text-sm"
            >
              <option value="all">Tất cả trạng thái</option>
              {Object.entries(roomStatuses).map(([value, status]) => <option key={value} value={value}>{status.label}</option>)}
            </select>
          </label>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="outline" className="h-10 px-4" onClick={() => {
              setDraftFilters(emptyRoomFilters);
              setFilters(emptyRoomFilters);
              setPage(1);
            }}>Đặt lại</Button>
            <Button type="submit" className="h-10 px-4">Lọc</Button>
          </div>
        </form>
        {roomRows.length > 0 ? (
          <PortalTable caption="Danh sách phòng khám" columns={["Phòng", "Trạng thái", "Cập nhật", "Thao tác"]} rows={roomRows} />
        ) : (
          <p className="p-8 text-center text-sm text-muted-foreground">{rooms.length ? "Không có phòng phù hợp với bộ lọc." : "Chi nhánh chưa có phòng khám nào."}</p>
        )}
        <PortalPagination
          page={safePage}
          pageSize={pageSize}
          totalItems={visibleRooms.length}
          onPageChange={setPage}
          onPageSizeChange={(value) => {
            setPageSize(value);
            setPage(1);
          }}
          alwaysVisible
        />
      </PortalSection>
    </div>
  );
}

type StaffFilters = {
  search: string;
  role: string;
  status: BaseStatus | "all";
};

const emptyStaffFilters: StaffFilters = { search: "", role: "all", status: "all" };

function StaffAccountsScreen() {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState("");
  const [draftFilters, setDraftFilters] = useState(emptyStaffFilters);
  const [filters, setFilters] = useState(emptyStaffFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [roleUuid, setRoleUuid] = useState("");
  const [staffName, setStaffName] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffGender, setStaffGender] = useState<Gender>(Gender.Other);
  const [staffBirthdate, setStaffBirthdate] = useState("");
  const [editingStaff, setEditingStaff] = useState<HospitalStaffMember | null>(null);
  const [viewingAccountUuid, setViewingAccountUuid] = useState<string | null>(null);
  const staffNameInput = useRef<HTMLInputElement>(null);
  const [passwordReset, setPasswordReset] = useState<{ member: HospitalStaffMember; password: string; confirmation: string; error: string } | null>(null);
  const [specialty, setSpecialty] = useState("");
  const [departmentUuid, setDepartmentUuid] = useState("");
  const [departmentEdit, setDepartmentEdit] = useState<{
    member: HospitalStaffMember;
    departmentUuid: string;
    error: string;
  } | null>(null);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | {
        status: "success";
        hospital: Hospital;
        staff: HospitalStaffMember[];
        departments: Department[];
        roles: HospitalStaffRole[];
        canUpdate: boolean;
        canCreate: boolean;
      }
  >({ status: "loading" });

  useEffect(() => {
    if (showForm) staffNameInput.current?.focus();
  }, [showForm, editingStaff]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    hospitalService
      .getBranchProfile(controller.signal)
      .then(async ({ data: hospital }) => {
        const [staffResponse, departmentsResponse] = await Promise.all([
          staffService.getAll(
            hospital.uuid,
            { page: 1, pageSize: 100 },
            controller.signal,
          ),
          hospitalService.getAssignedDepartments(hospital.uuid, controller.signal),
        ]);
        const { roles, canCreate, canUpdate } = staffResponse.data;
        const [remainingPages, remainingDepartmentPages] = await Promise.all([
          Promise.all(Array.from(
            { length: Math.max(staffResponse.data.TotalPages - 1, 0) },
            (_, index) =>
              staffService.getAll(
                hospital.uuid,
                { page: index + 2, pageSize: 100 },
                controller.signal,
              ),
          )),
          Promise.all(Array.from(
            { length: Math.max(departmentsResponse.data.TotalPages - 1, 0) },
            (_, index) => hospitalService.getAssignedDepartments(hospital.uuid, controller.signal, index + 2),
          )),
        ]);

        if (active) {
          setState({
            status: "success",
            hospital,
            staff: [
              ...staffResponse.data.Items,
              ...remainingPages.flatMap((page) => page.data.Items),
            ],
            departments: [
              ...departmentsResponse.data.Items,
              ...remainingDepartmentPages.flatMap((page) => page.data.Items),
            ],
            roles,
            canUpdate,
            canCreate,
          });
          setRoleUuid((current) =>
            current || roles.find((role) => !role.isDoctor)?.uuid || roles[0]?.uuid || "",
          );
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setState({
            status: "error",
            message: getStaffError(
              error,
              "Không thể tải nhân sự chi nhánh. Vui lòng thử lại.",
            ),
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt]);

  if (state.status === "loading") {
    return <LoadingState label="Đang tải danh sách nhân sự" />;
  }
  if (state.status === "error") {
    return (
      <ErrorState
        message={state.message}
        onRetry={() => {
          setState({ status: "loading" });
          setAttempt((current) => current + 1);
        }}
      />
    );
  }

  const { hospital, staff, departments, roles, canUpdate, canCreate } = state;
  const viewedStaff = staff.find((member) => member.accountUuid === viewingAccountUuid);
  const viewedRole = roles.find((role) => role.uuid === viewedStaff?.roleUuid);
  const isDoctorRole = roles.find((role) => role.uuid === roleUuid)?.isDoctor === true;
  const needsDoctorProfile = isDoctorRole && !editingStaff?.doctorUuid;
  const normalizedSearch = filters.search.trim().toLocaleLowerCase("vi");
  const filteredStaff = staff.filter((member) => {
    const matchesRole = filters.role === "all" || member.roleUuid === filters.role;
    const matchesStatus =
      filters.status === "all" || member.status === filters.status;
    const searchText =
      `${member.DisplayName} ${member.phone} ${member.RoleName} ${member.DepartmentName ?? ""}`.toLocaleLowerCase("vi");
    return (
      matchesRole &&
      matchesStatus &&
      (!normalizedSearch || searchText.includes(normalizedSearch))
    );
  });
  const totalPages = Math.max(1, Math.ceil(filteredStaff.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedStaff = filteredStaff.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );
  function resetForm() {
    setPhone("");
    setPassword("");
    setRoleUuid(roles.find((role) => !role.isDoctor)?.uuid ?? roles[0]?.uuid ?? "");
    setStaffName("");
    setStaffEmail("");
    setStaffGender(Gender.Other);
    setStaffBirthdate("");
    setEditingStaff(null);
    setSpecialty("");
    setDepartmentUuid("");
  }

  function editStaff(member: HospitalStaffMember) {
    router.push(`/noi-bo/trang-tong/nhan-su/${encodeURIComponent(member.accountUuid)}/chinh-sua`);
  }

  async function saveStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving || (editingStaff ? !canUpdate : !canCreate)) return;

    setIsSaving(true);
    setMessage("");
    try {
      const request = {
        phone: phone.trim(),
        name: staffName.trim(),
        ...(!isDoctorRole ? { email: staffEmail.trim(), gender: staffGender, birthdate: staffBirthdate } : {}),
        roleUuid,
        ...(needsDoctorProfile
          ? {
              specialty: specialty.trim(),
              departmentUuid,
            }
          : {}),
      };
      const member = editingStaff
        ? await staffService.update(hospital.uuid, editingStaff.accountUuid, request)
        : (await staffService.create(hospital.uuid, { ...request, password })).data;
      setState((current) =>
        current.status === "success"
          ? { ...current, staff: editingStaff
            ? current.staff.map((item) => item.accountUuid === member.accountUuid ? member : item)
            : [member, ...current.staff] }
          : current,
      );
      setMessage(editingStaff ? `Đã cập nhật ${member.DisplayName}.` : `Đã tạo tài khoản ${member.DisplayName}.`);
      setShowForm(false);
      resetForm();
    } catch (error) {
      setMessage(
        getStaffError(error, "Không thể lưu tài khoản. Vui lòng thử lại."),
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function savePasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passwordReset || !canUpdate || isSaving) return;
    const { member, password, confirmation } = passwordReset;
    if (password !== confirmation) {
      setPasswordReset({ ...passwordReset, error: "Hai mật khẩu không khớp." });
      return;
    }

    setIsSaving(true);
    setPasswordReset({ ...passwordReset, error: "" });
    setMessage("");
    try {
      const updatedAt = await staffService.resetPassword(hospital.uuid, member.accountUuid, password);
      setState((current) => current.status === "success" ? {
        ...current,
        staff: current.staff.map((item) => item.accountUuid === member.accountUuid ? { ...item, updatedAt } : item),
      } : current);
      setPasswordReset(null);
      setMessage(`Đã đặt lại mật khẩu của ${member.DisplayName}.`);
    } catch (error) {
      setPasswordReset({ ...passwordReset, error: getStaffError(error, "Không thể đặt lại mật khẩu. Vui lòng thử lại.") });
    } finally {
      setIsSaving(false);
    }
  }

  async function toggleStatus(member: HospitalStaffMember) {
    if (state.status !== "success" || isSaving) return;
    const nextStatus =
      member.status === BaseStatus.Active
        ? BaseStatus.InActive
        : BaseStatus.Active;
    setIsSaving(true);
    setMessage("");
    try {
      const response = await staffService.updateStatus(
        hospital.uuid,
        member.accountUuid,
        nextStatus,
      );
      setState((current) =>
        current.status === "success"
          ? {
              ...current,
              staff: current.staff.map((item) =>
                item.accountUuid === response.data.accountUuid
                  ? {
                      ...item,
                      status: response.data.status,
                      updatedAt: response.data.updatedAt,
                    }
                  : item,
              ),
            }
          : current,
      );
      setMessage(
        nextStatus === BaseStatus.Active
          ? `Đã kích hoạt ${member.DisplayName}.`
          : `Đã vô hiệu hóa ${member.DisplayName}.`,
      );
    } catch (error) {
      setMessage(
        getStaffError(error, "Không thể cập nhật tài khoản. Vui lòng thử lại."),
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function saveDoctorDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canUpdate || isSaving || !departmentEdit?.departmentUuid ||
        departmentEdit.departmentUuid === departmentEdit.member.departmentUuid) return;

    setIsSaving(true);
    setDepartmentEdit({ ...departmentEdit, error: "" });
    setMessage("");
    try {
      const { data } = await staffService.updateDoctorDepartment(
        hospital.uuid,
        departmentEdit.member.accountUuid,
        departmentEdit.departmentUuid,
      );
      setState((current) => current.status === "success"
        ? { ...current, staff: current.staff.map((item) => item.accountUuid === data.accountUuid ? data : item) }
        : current);
      setDepartmentEdit(null);
      setMessage(`Đã đổi chuyên khoa của ${data.DisplayName} sang ${data.DepartmentName}.`);
    } catch (error) {
      setDepartmentEdit({
        ...departmentEdit,
        error: getStaffError(error, "Không thể đổi chuyên khoa. Vui lòng thử lại."),
      });
    } finally {
      setIsSaving(false);
    }
  }

  const rows = paginatedStaff.map((member) => [
    <div key={`${member.accountUuid}-avatar`} className="flex size-10 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-sm font-bold text-primary">
      {member.avatar ? <img src={member.avatar} alt="" className="size-full object-cover" /> : member.DisplayName.slice(0, 1).toUpperCase()}
    </div>,
    <div key={`${member.accountUuid}-name`} className="flex items-center gap-2">
      <span className="font-medium">{member.DisplayName}</span>
      {canUpdate ? (
        <Button type="button" size="icon-sm" variant="ghost" title="Đặt lại mật khẩu" aria-label={`Đặt lại mật khẩu cho ${member.DisplayName}`} disabled={isSaving} onClick={() => setPasswordReset({ member, password: "", confirmation: "", error: "" })}>
          <KeyRound />
        </Button>
      ) : null}
    </div>,
    member.phone,
    member.email || "—",
    <StatusPill
      key={`${member.accountUuid}-role`}
      tone={getStaffRoleTone(roles.find((role) => role.uuid === member.roleUuid))}
    >
      {member.RoleName}
    </StatusPill>,
    <Switch.Root
      key={`${member.accountUuid}-status`}
      aria-label={`${member.status === BaseStatus.Active ? "Vô hiệu hóa" : "Kích hoạt"} ${member.DisplayName}`}
      checked={member.status === BaseStatus.Active}
      disabled={!canUpdate || isSaving}
      onCheckedChange={() => void toggleStatus(member)}
      className="group inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-slate-300 p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-[checked]:bg-primary data-[disabled]:cursor-wait data-[disabled]:opacity-60"
    >
      <Switch.Thumb className="size-5 rounded-full bg-white shadow-sm transition-transform group-data-[checked]:translate-x-5" />
    </Switch.Root>,
    formatHospitalDate(member.updatedAt),
    <div key={`${member.accountUuid}-actions`} className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" onClick={() => setViewingAccountUuid(member.accountUuid)}>
        <Eye />Xem chi tiết
      </Button>
      {canUpdate ? (
        <Button type="button" size="sm" variant="outline" disabled={isSaving} onClick={() => editStaff(member)}>Chỉnh sửa</Button>
      ) : null}
    </div>,
  ]);

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Nhân sự chi nhánh"
        title="Tài khoản nhân sự"
        description={`Quản lý bác sĩ, lễ tân và quản lý kho thuộc ${hospital.name}.`}
        actions={canCreate ? (
          <Button
            type="button"
            size="sm"
            disabled={isSaving}
            onClick={() => {
              router.push("/noi-bo/trang-tong/nhan-su/tao-moi");
            }}
          >
            <Plus />
            Thêm nhân sự
          </Button>
        ) : undefined}
      />
      {message ? (
        <p
          role={message.startsWith("Không thể") ? "alert" : "status"}
          className={`border px-4 py-3 text-sm ${message.startsWith("Không thể") ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}
        >
          {message}
        </p>
      ) : null}
      <MetricGrid>
        <MetricCard label="Tổng nhân sự" value={String(staff.length)} detail="Tài khoản thuộc chi nhánh" icon={<Activity className="size-5" />} />
        <MetricCard label="Đang hoạt động" value={String(staff.filter((item) => item.status === BaseStatus.Active).length)} detail="Có thể đăng nhập và làm việc" icon={<CheckCircle2 className="size-5" />} tone="green" />
        <MetricCard label="Bác sĩ" value={String(staff.filter((item) => item.doctorUuid).length)} detail="Nhân sự có hồ sơ bác sĩ" icon={<Stethoscope className="size-5" />} tone="blue" />
        <MetricCard label="Chưa cập nhật email" value={String(staff.filter((item) => !item.email).length)} detail="Cần bổ sung thông tin liên hệ" icon={<KeyRound className="size-5" />} tone="amber" />
      </MetricGrid>
      <Dialog open={Boolean(viewedStaff)} onOpenChange={(open) => {
        if (!open) setViewingAccountUuid(null);
      }}>
        {viewedStaff ? (
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>Thông tin nhân sự</DialogTitle>
              <DialogDescription>{hospital.name}</DialogDescription>
            </DialogHeader>
            <div className="flex items-center gap-4 rounded-xl border bg-slate-50 p-4">
              <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xl font-bold text-primary">
                {viewedStaff.avatar ? <img src={viewedStaff.avatar} alt="" className="size-full object-cover" /> : viewedStaff.DisplayName.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <p className="text-lg font-bold text-[#173b57]">{viewedStaff.DisplayName}</p>
                <p className="text-sm text-muted-foreground">{viewedStaff.RoleName}</p>
              </div>
            </div>
            <DetailGrid>
              <DetailItem label="Họ và tên" value={viewedStaff.DisplayName === viewedStaff.phone ? "Chưa có thông tin" : viewedStaff.DisplayName} />
              <DetailItem label="Số điện thoại" value={viewedStaff.phone} />
              <DetailItem label="Email" value={viewedStaff.email || "Chưa có thông tin"} />
              <DetailItem label="Vai trò" value={viewedStaff.RoleName} />
              <DetailItem label="Giới tính" value={viewedStaff.gender === Gender.Male ? "Nam" : viewedStaff.gender === Gender.Female ? "Nữ" : viewedStaff.gender === Gender.Other ? "Khác" : "Chưa có thông tin"} />
              <DetailItem label="Ngày sinh" value={viewedStaff.birthdate ? viewedStaff.birthdate.split("-").reverse().join("/") : "Chưa có thông tin"} />
              <DetailItem label="Trạng thái" value={<StaffAccountStatus status={viewedStaff.status} />} />
              {viewedStaff.doctorUuid || viewedRole?.isDoctor ? (
                <>
                  <DetailItem label="Chuyên khoa" value={viewedStaff.DepartmentName ?? "Chưa gán chuyên khoa"} />
                  <DetailItem label="Chuyên môn" value={viewedStaff.specialty || "Chưa cập nhật"} />
                </>
              ) : null}
              <DetailItem label="Ngày tạo tài khoản" value={formatHospitalDate(viewedStaff.createdAt)} />
              <DetailItem label="Cập nhật lần cuối" value={formatHospitalDate(viewedStaff.updatedAt)} />
            </DetailGrid>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setViewingAccountUuid(null)}>Đóng</Button>
              {canUpdate ? (
                <Button type="button" disabled={isSaving} onClick={() => {
                  setViewingAccountUuid(null);
                  editStaff(viewedStaff);
                }}><Pencil />Chỉnh sửa</Button>
              ) : null}
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
      <Dialog open={Boolean(passwordReset)} onOpenChange={(open) => {
        if (!open && !isSaving) setPasswordReset(null);
      }}>
        {passwordReset ? (
          <DialogContent>
            <form className="space-y-4" onSubmit={savePasswordReset}>
              <DialogHeader>
                <DialogTitle>Đặt lại mật khẩu</DialogTitle>
                <DialogDescription>Mật khẩu mới sẽ được dùng ở lần đăng nhập tiếp theo của {passwordReset.member.DisplayName}.</DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="staff-new-password">Mật khẩu mới</Label>
                <Input id="staff-new-password" type="password" autoComplete="new-password" required minLength={8} maxLength={72}
                  value={passwordReset.password} disabled={isSaving}
                  onChange={(event) => setPasswordReset({ ...passwordReset, password: event.currentTarget.value, error: "" })} />
                <Label htmlFor="staff-confirm-password">Nhập lại mật khẩu mới</Label>
                <Input id="staff-confirm-password" type="password" autoComplete="new-password" required minLength={8} maxLength={72}
                  value={passwordReset.confirmation} disabled={isSaving}
                  onChange={(event) => setPasswordReset({ ...passwordReset, confirmation: event.currentTarget.value, error: "" })} />
                {passwordReset.error ? <p role="alert" className="text-sm text-destructive">{passwordReset.error}</p> : null}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={isSaving} onClick={() => setPasswordReset(null)}>Hủy</Button>
                <Button type="submit" disabled={isSaving}>{isSaving ? "Đang lưu..." : "Đặt lại mật khẩu"}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
      <Dialog open={Boolean(departmentEdit)} onOpenChange={(open) => {
        if (!open && !isSaving) setDepartmentEdit(null);
      }}>
        {departmentEdit ? (
          <DialogContent>
            <form className="space-y-4" onSubmit={saveDoctorDepartment}>
              <DialogHeader>
                <DialogTitle>Đổi chuyên khoa</DialogTitle>
                <DialogDescription>{departmentEdit.member.DisplayName} · {departmentEdit.member.DepartmentName ?? "Chưa gán chuyên khoa"}</DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="staff-new-department">Chuyên khoa mới</Label>
                <select id="staff-new-department" value={departmentEdit.departmentUuid} required
                  disabled={isSaving || departments.length === 0}
                  onChange={(event) => setDepartmentEdit({ ...departmentEdit, departmentUuid: event.currentTarget.value, error: "" })}
                  className="h-10 w-full rounded-md border px-3 text-sm">
                  <option value="">Chọn chuyên khoa</option>
                  {departments.map((department) => <option key={department.uuid} value={department.uuid}>{department.name}</option>)}
                </select>
                {departments.length === 0 ? <p className="text-sm text-muted-foreground">Chi nhánh chưa có chuyên khoa đang hoạt động.</p> : null}
                {departmentEdit.error ? <p role="alert" className="text-sm text-destructive">{departmentEdit.error}</p> : null}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={isSaving} onClick={() => setDepartmentEdit(null)}>Hủy</Button>
                <Button type="submit" disabled={isSaving || !departmentEdit.departmentUuid || departmentEdit.departmentUuid === departmentEdit.member.departmentUuid}>
                  {isSaving ? "Đang lưu..." : "Lưu chuyên khoa"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
      {showForm ? (
        <PortalSection
          title={editingStaff ? `Chỉnh sửa ${editingStaff.DisplayName}` : "Tạo tài khoản nhân sự"}
        >
          {roles.length === 0 ? (
            <p role="alert" className="px-5 pt-4 text-sm text-destructive">
              Chưa cấu hình vai trò nhân sự thuộc phạm vi chi nhánh.
            </p>
          ) : null}
          <form onSubmit={saveStaff} className="grid gap-4 p-5 sm:grid-cols-2">
            <div className="space-y-2">
                <Label htmlFor="staff-name">Họ và tên</Label>
                <Input ref={staffNameInput} id="staff-name" value={staffName} onChange={(event) => setStaffName(event.currentTarget.value)}
                  minLength={2} maxLength={100} required disabled={isSaving} />
            </div>
            {!isDoctorRole ? <>
              <div className="space-y-2"><Label htmlFor="staff-email">Email</Label><Input id="staff-email" type="email" value={staffEmail} onChange={(event) => setStaffEmail(event.currentTarget.value)} required maxLength={254} disabled={isSaving} /></div>
              <div className="space-y-2"><Label htmlFor="staff-birthdate">Ngày sinh</Label><Input id="staff-birthdate" type="date" value={staffBirthdate} onChange={(event) => setStaffBirthdate(event.currentTarget.value)} required max={new Date().toISOString().slice(0, 10)} disabled={isSaving} /></div>
              <div className="space-y-2"><Label htmlFor="staff-gender">Giới tính</Label><select id="staff-gender" value={staffGender} onChange={(event) => setStaffGender(event.currentTarget.value as Gender)} disabled={isSaving} className="h-10 w-full rounded-md border px-3 text-sm"><option value={Gender.Male}>Nam</option><option value={Gender.Female}>Nữ</option><option value={Gender.Other}>Khác</option></select></div>
            </> : null}
            <div className="space-y-2">
              <Label htmlFor="staff-phone">Số điện thoại</Label>
              <Input
                id="staff-phone"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(event) => setPhone(event.currentTarget.value)}
                pattern="(?:\+84|0)(?:3|5|7|8|9)[0-9]{8}"
                maxLength={20}
                required
                disabled={isSaving}
              />
            </div>
            {!editingStaff ? <div className="space-y-2">
              <Label htmlFor="staff-password">Mật khẩu khởi tạo</Label>
              <Input
                id="staff-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.currentTarget.value)}
                minLength={8}
                maxLength={72}
                required
                disabled={isSaving}
              />
            </div> : null}
            <div className="space-y-2">
              <Label htmlFor="staff-role">Vai trò</Label>
              <select
                id="staff-role"
                value={roleUuid}
                required
                onChange={(event) =>
                  setRoleUuid(event.currentTarget.value)
                }
                disabled={isSaving}
                className="h-10 w-full rounded-md border px-3 text-sm"
              >
                <option value="">Chọn vai trò</option>
                {roles.map((role) => (
                  <option key={role.uuid} value={role.uuid}>{role.name}</option>
                ))}
              </select>
            </div>
            {needsDoctorProfile ? (
              <>
                <div className="space-y-2">
                  <Label htmlFor="staff-specialty">Chuyên môn</Label>
                  <Input
                    id="staff-specialty"
                    value={specialty}
                    onChange={(event) =>
                      setSpecialty(event.currentTarget.value)
                    }
                    minLength={2}
                    maxLength={100}
                    required
                    disabled={isSaving}
                    placeholder="Ví dụ: Nội khoa"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="staff-department">Chuyên khoa</Label>
                  <select
                    id="staff-department"
                    value={departmentUuid}
                    onChange={(event) =>
                      setDepartmentUuid(event.currentTarget.value)
                    }
                    required
                    disabled={isSaving || departments.length === 0}
                    className="h-10 w-full rounded-md border px-3 text-sm"
                  >
                    <option value="">Chọn chuyên khoa</option>
                    {departments.map((department) => (
                      <option key={department.uuid} value={department.uuid}>
                        {department.name}
                      </option>
                    ))}
                  </select>
                  {departments.length === 0 ? (
                    <p className="text-xs text-red-600">
                      Chi nhánh chưa được gán chuyên khoa nào.
                    </p>
                  ) : null}
                </div>
              </>
            ) : null}
            <div className="flex gap-2 sm:col-span-2">
              <Button
                type="submit"
                disabled={
                  isSaving ||
                  !roleUuid ||
                  (needsDoctorProfile && departments.length === 0)
                }
              >
                {isSaving ? "Đang lưu..." : editingStaff ? "Lưu thay đổi" : "Tạo tài khoản"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
              >
                Hủy
              </Button>
            </div>
          </form>
        </PortalSection>
      ) : null}
      <PortalSection
        title="Danh sách nhân sự"
      >
        <form className="flex flex-wrap items-center gap-3 border-b bg-[#fbfdfe] p-4" onSubmit={(event) => {
          event.preventDefault();
          setFilters(draftFilters);
          setPage(1);
        }}>
          <Input
            aria-label="Tìm nhân sự"
            value={draftFilters.search}
            onChange={(event) => setDraftFilters({ ...draftFilters, search: event.currentTarget.value })}
            placeholder="Tìm tên, số điện thoại, chuyên khoa"
             className="h-10 min-w-56 flex-1"
          />
          <select
            aria-label="Lọc theo vai trò"
            value={draftFilters.role}
            onChange={(event) => setDraftFilters({ ...draftFilters, role: event.currentTarget.value })}
             className="h-10 w-full rounded-md border bg-white px-3 text-sm sm:w-52"
          >
            <option value="all">Tất cả vai trò</option>
            {roles.map((role) => (
              <option key={role.uuid} value={role.uuid}>{role.name}</option>
            ))}
          </select>
          <select
            aria-label="Lọc theo trạng thái"
            value={draftFilters.status}
            onChange={(event) => setDraftFilters({ ...draftFilters, status: event.currentTarget.value as StaffFilters["status"] })}
             className="h-10 w-full rounded-md border bg-white px-3 text-sm sm:w-44"
          >
            <option value="all">Mọi trạng thái</option>
            <option value={BaseStatus.Active}>Hoạt động</option>
            <option value={BaseStatus.InActive}>Vô hiệu hóa</option>
          </select>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="outline" className="h-10 px-4" onClick={() => {
              setDraftFilters(emptyStaffFilters);
              setFilters(emptyStaffFilters);
              setPage(1);
            }}>Đặt lại</Button>
            <Button type="submit" className="h-10 px-4">Lọc</Button>
          </div>
        </form>
        {rows.length > 0 ? (
          <PortalTable
            caption="Danh sách tài khoản nhân sự chi nhánh"
            columns={["Avatar", "Tên", "Số điện thoại", "Email", "Vai trò", "Trạng thái", "Cập nhật", "Thao tác"]}
            rows={rows}
          />
        ) : (
          <p className="p-8 text-center text-sm text-muted-foreground">
            {staff.length
              ? "Không có nhân sự phù hợp với bộ lọc."
              : "Chi nhánh chưa có tài khoản nhân sự."}
          </p>
        )}
        <PortalPagination
          page={safePage}
          pageSize={pageSize}
          totalItems={filteredStaff.length}
          onPageChange={setPage}
          onPageSizeChange={(value) => {
            setPageSize(value);
            setPage(1);
          }}
          alwaysVisible
        />
      </PortalSection>
    </div>
  );
}

function HospitalAppointmentsScreen() {
  return <BranchAppointmentsScreen />;
}

function HospitalPrescriptionsScreen() {
  return (
    <ApiImplementationRequired
      title="Đơn thuốc chi nhánh"
      description="Chưa có API danh sách đơn thuốc theo phạm vi chi nhánh."
    />
  );
}

function HospitalReportsScreen() {
  return (
    <ApiImplementationRequired
      title="Báo cáo vận hành chi nhánh"
      description="Chưa có API báo cáo và thống kê theo kỳ của chi nhánh."
    />
  );
}

function HospitalAuditScreen() {
  return (
    <ApiImplementationRequired
      title="Nhật ký hoạt động chi nhánh"
      description="Chưa có API audit log theo phạm vi chi nhánh."
    />
  );
}

type HospitalProfileDraft = {
  mapUrl: string;
  detailService: string;
  name: string;
  slug: string;
  address: string;
  workingHour: string;
  numberOfRoom: string;
  description: string;
};

function toHospitalProfileDraft(hospital: Hospital): HospitalProfileDraft {
  return {
    mapUrl: hospital.mapUrl,
    detailService: hospital.detailService,
    name: hospital.name,
    slug: hospital.slug,
    address: hospital.address,
    workingHour: hospital.workingHour,
    numberOfRoom: String(hospital.numberOfRoom),
    description: hospital.description,
  };
}

function getHospitalSaveError(
  error: unknown,
  fallback = "Không thể lưu thông tin chi nhánh. Vui lòng thử lại.",
) {
  if (isAxiosError<{ error?: string; message?: string }>(error)) {
    if (error.response?.data?.error === "HOSPITAL_SLUG_ALREADY_EXISTS") {
      return "Slug này đã được sử dụng cho một chi nhánh khác.";
    }
    if (error.response?.data?.error === "ROOM_CAPACITY_BELOW_CURRENT_USAGE") {
      return "Số phòng không thể thấp hơn số phòng đang được quản lý.";
    }
    return error.response?.data?.message ?? fallback;
  }

  return error instanceof Error && error.message
    ? error.message
    : fallback;
}

function getRoomError(error: unknown, fallback: string) {
  if (
    isAxiosError<{
      error?: string;
      message?: string;
    }>(error)
  ) {
    const code = error.response?.data?.error;
    if (code === "ROOM_CAPACITY_REACHED") {
      return "Không thể thêm phòng vì chi nhánh đã đạt số phòng tối đa.";
    }
    if (code === "ROOM_HAS_ACTIVE_APPOINTMENTS") {
      return "Không thể vô hiệu hóa hoặc đưa phòng vào bảo trì khi phòng còn lịch hẹn chưa hoàn tất.";
    }
    return error.response?.data?.message ?? fallback;
  }

  return error instanceof Error && error.message ? error.message : fallback;
}

function getStaffError(error: unknown, fallback: string) {
  if (isAxiosError<{ error?: string; message?: string }>(error)) {
    if (error.response?.status === 403) return "Không thể thực hiện vì bạn thiếu quyền nhân sự cho chi nhánh này.";
    switch (error.response?.data?.error) {
      case "PHONE_ALREADY_EXISTS":
        return "Số điện thoại này đã được sử dụng cho một tài khoản khác.";
      case "DEPARTMENT_NOT_ASSIGNED":
        return "Chuyên khoa đã chọn chưa được gán cho chi nhánh.";
      case "DOCTOR_PROFILE_REQUIRED":
        return "Vui lòng nhập họ tên, chuyên môn và chuyên khoa cho bác sĩ.";
      case "DOCTOR_NOT_FOUND":
        return "Không tìm thấy hồ sơ bác sĩ tại chi nhánh này.";
      case "DOCTOR_PROFILE_CHANGED":
        return "Hồ sơ bác sĩ vừa thay đổi. Vui lòng tải lại trang và thử lại.";
      case "STAFF_ROLES_NOT_CONFIGURED":
        return "Backend chưa cấu hình đầy đủ các vai trò nhân sự.";
      case "INVALID_STAFF_ROLE":
        return "Vai trò nhân sự không hợp lệ.";
      case "STAFF_NAME_REQUIRED":
        return "Vui lòng nhập họ tên nhân sự từ 2 ký tự trở lên.";
      case "STAFF_PROFILE_REQUIRED":
        return "Vui lòng nhập họ tên, email, ngày sinh và giới tính hợp lệ.";
      case "STAFF_EMAIL_EXISTS":
        return "Email này đã được sử dụng.";
      case "STAFF_NOT_FOUND":
        return "Không tìm thấy tài khoản nhân sự thuộc chi nhánh này.";
      case "INVALID_STAFF_PASSWORD":
        return "Mật khẩu vượt quá độ dài cho phép. Vui lòng dùng mật khẩu ngắn hơn.";
      case "DOCTOR_HAS_OPEN_APPOINTMENTS":
        return "Bác sĩ còn lịch khám chưa hoàn thành. Hãy xử lý các lịch này trước khi đổi vai trò.";
      default:
        return error.response?.data?.message
          ? `Không thể thực hiện: ${error.response.data.message}`
          : fallback;
    }
  }
  return error instanceof Error && error.message
    ? `Không thể thực hiện: ${error.message}`
    : fallback;
}

function getStaffRoleTone(role: HospitalStaffRole | undefined): "blue" | "green" | "amber" {
  if (role?.isDoctor) return "blue";
  const name = role?.name.toLocaleLowerCase("vi") ?? "";
  return name.includes("kho") || name.includes("warehouse") ? "amber" : "green";
}

function StaffAccountStatus({ status }: { status: BaseStatus }) {
  const active = status === BaseStatus.Active;
  return <StatusPill tone={active ? "green" : "red"}>{active ? "Hoạt động" : "Vô hiệu hóa"}</StatusPill>;
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  min,
  step,
  required = false,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  min?: string;
  step?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const id = `hospital-${label.toLowerCase().replaceAll(" ", "-")}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        min={min}
        step={step}
        value={value}
        required={required}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </div>
  );
}

function formatHospitalDate(value: Date) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Chưa có dữ liệu";

  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}
