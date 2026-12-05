"use client";

import { Switch } from "@base-ui/react/switch";
import {
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Stethoscope,
  Trash2,
  UsersRound,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import {
  MetricCard,
  MetricGrid,
  INTERNAL_PAGE_SIZE,
  PortalPageHeader,
  PortalPagination,
  PortalSection,
  PortalTable,
  StatusPill,
} from "@/components/internal/portal-ui";
import { useToast } from "@/components/toast/toast-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  adminAccountService,
  type AdminAccountItem,
  type AdminAccountOptions,
} from "@/lib/services/account/AdminAccountService";
import { AccessScope, BaseStatus, Gender } from "@/types/models";

type RecordFilter = "active" | "deleted" | "all";

type AccountView = Omit<AdminAccountItem, "createdAt" | "updatedAt" | "deletedAt"> & {
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date;
};

type AccountDraft = {
  uuid?: string;
  phone: string;
  password: string;
  roleUuid: string;
  hospitalUuid: string;
  status: BaseStatus;
  name: string;
  gender: Gender | "";
  birthdate: string;
  email: string;
  slug: string;
  avatar: string;
  medicalCode: string;
  departmentDisplay: string;
  introduction: string;
  expertise: string;
  specialty: string;
  workplace: string;
  isFeatured: boolean;
};

const emptyOptions: AdminAccountOptions = { roles: [], hospitals: [] };
const defaultFilters = {
  query: "",
  roleUuid: "all",
  status: "all",
  recordFilter: "active" as RecordFilter,
};
const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
});

function mapAccount(item: AdminAccountItem): AccountView {
  return {
    ...item,
    createdAt: new Date(item.createdAt),
    updatedAt: new Date(item.updatedAt),
    deletedAt: item.deletedAt ? new Date(item.deletedAt) : new Date(0),
  };
}

function isDeleted(account: AccountView) {
  return account.deletedAt.getTime() > 0;
}

export function AccountsManagementScreen() {
  const { success, error: showError } = useToast();
  const [accounts, setAccounts] = useState<AccountView[]>([]);
  const [options, setOptions] = useState<AdminAccountOptions>(emptyOptions);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filterDraft, setFilterDraft] = useState(defaultFilters);
  const [filters, setFilters] = useState(defaultFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [draft, setDraft] = useState<AccountDraft | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    Promise.all([
      adminAccountService.getAll(controller.signal),
      adminAccountService.getOptions(controller.signal),
    ])
      .then(([accountsResponse, optionsResponse]) => {
        if (!active) return;
        setAccounts((accountsResponse.data ?? accountsResponse.data ?? []).map(mapAccount));
        setOptions(optionsResponse.data ?? optionsResponse.data ?? emptyOptions);
      })
      .catch((error) => {
        if (!active) return;
        console.error("Lỗi khi tải tài khoản:", error);
        const message = "Không tải được danh sách tài khoản";
        setLoadError(message);
        showError(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [showError]);

  const activeAccounts = accounts.filter((account) => !isDeleted(account));
  const deletedAccounts = accounts.filter(isDeleted);
  const { query, roleUuid, status, recordFilter } = filters;
  const normalizedQuery = query.trim().toLocaleLowerCase("vi");
  const filteredAccounts = accounts.filter((account) => {
    const searchText = `${account.phone} ${account.uuid} ${account.roleName ?? ""} ${account.hospitalName ?? "Toàn hệ thống"}`.toLocaleLowerCase("vi");
    const matchesRecord = recordFilter === "all" ||
      (recordFilter === "deleted" ? isDeleted(account) : !isDeleted(account));

    return (!normalizedQuery || searchText.includes(normalizedQuery)) &&
      (roleUuid === "all" || account.roleUuid === roleUuid) &&
      (status === "all" || account.status === status) &&
      matchesRecord;
  });
  const totalPages = Math.max(1, Math.ceil(filteredAccounts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedAccounts = filteredAccounts.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );

  function openCreate() {
    setMutationError(null);
    setDraft({
      phone: "",
      password: "",
      roleUuid: options.roles[0]?.uuid ?? "",
      hospitalUuid: "",
      status: BaseStatus.Active,
      name: "",
      gender: Gender.Other,
      birthdate: "1900-01-01",
      email: "",
      slug: "",
      avatar: "",
      medicalCode: "",
      departmentDisplay: "",
      introduction: "",
      expertise: "",
      specialty: "",
      workplace: "",
      isFeatured: false,
    });
  }

  function openEdit(account: AccountView) {
    setMutationError(null);
    const patientProfile = account.patientProfile;
    const doctorProfile = account.doctorProfile;
    const currentProfile = account.roleIsDoctor ? doctorProfile : patientProfile;
    setDraft({
      uuid: account.uuid,
      phone: account.phone,
      password: "",
      roleUuid: account.roleUuid ?? "",
      hospitalUuid: account.hospitalUuid ?? "",
      status: account.status,
      name: currentProfile?.name ?? "",
      gender: patientProfile?.gender ?? "",
      birthdate: patientProfile?.birthdate.slice(0, 10) ?? "",
      email: account.email,
      slug: doctorProfile?.slug ?? "",
      avatar: currentProfile?.avatar ?? "",
      medicalCode: patientProfile?.medicalCode ?? "",
      departmentDisplay: doctorProfile?.departmentDisplay ?? "",
      introduction: doctorProfile?.introduction ?? "",
      expertise: doctorProfile?.expertise ?? "",
      specialty: doctorProfile?.specialty ?? "",
      workplace: doctorProfile?.workplace ?? "",
      isFeatured: doctorProfile?.isFeatured ?? false,
    });
  }

  async function saveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || submitting) return;

    setSubmitting(true);
    setMutationError(null);
    try {
      const payload = {
        phone: draft.phone.trim(),
        email: draft.email.trim(),
        roleUuid: draft.roleUuid,
        hospitalUuid: selectedRole?.scope === AccessScope.Hospital ? draft.hospitalUuid || null : null,
        status: draft.status,
      };
      const profilePayload = selectedRole?.isDoctor
        ? {
            name: draft.name.trim(),
            avatar: draft.avatar.trim(),
            slug: draft.slug.trim(),
            departmentDisplay: draft.departmentDisplay.trim(),
            introduction: draft.introduction.trim(),
            expertise: draft.expertise.trim(),
            specialty: draft.specialty.trim(),
            workplace: draft.workplace.trim(),
            isFeatured: draft.isFeatured,
          }
        : {
            name: draft.name.trim(),
            avatar: draft.avatar.trim(),
            gender: draft.gender || undefined,
            birthdate: draft.birthdate || undefined,
            medicalCode: draft.medicalCode.trim(),
          };
      const response = draft.uuid
        ? await adminAccountService.update(draft.uuid, {
            ...payload,
            ...profilePayload,
            ...(draft.password ? { password: draft.password } : {}),
          })
        : await adminAccountService.create({
            ...payload,
            ...profilePayload,
            password: draft.password,
          });
      const saved = response.data ?? response.data;
      if (!saved) throw new Error("API không trả về tài khoản");

      const mapped = mapAccount(saved);
      setAccounts((current) => draft.uuid
        ? current.map((item) => item.uuid === mapped.uuid ? mapped : item)
        : [mapped, ...current]);
      success(draft.uuid ? "Đã cập nhật tài khoản" : "Đã tạo tài khoản", mapped.phone);
      setDraft(null);
    } catch (error) {
      console.error("Không thể lưu tài khoản:", error);
      const title = "Không thể lưu tài khoản";
      const description = "Kiểm tra thông tin tài khoản và hồ sơ.";
      setMutationError(`${title}. ${description}`);
      showError(title, description);
    } finally {
      setSubmitting(false);
    }
  }

  async function updateStatus(account: AccountView, enabled: boolean) {
    if (submitting || isDeleted(account)) return;
    setSubmitting(true);
    try {
      const status = enabled ? BaseStatus.Active : BaseStatus.InActive;
      const response = await adminAccountService.updateStatus(account.uuid, status);
      const updated = response.data;
      if (!updated) throw new Error("API không trả về trạng thái tài khoản");

      setAccounts((current) => current.map((item) => item.uuid === account.uuid
        ? { ...item, status: updated.status, updatedAt: new Date(updated.updatedAt) }
        : item));
      success(
        updated.status === BaseStatus.Active ? "Đã kích hoạt tài khoản" : "Đã vô hiệu hóa tài khoản",
        account.phone,
      );
    } catch (error) {
      console.error("Không thể cập nhật trạng thái tài khoản:", error);
      showError("Không thể cập nhật trạng thái tài khoản", account.phone);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="p-8 text-center text-muted-foreground">Đang tải...</div>;
  if (loadError) return <div className="p-8 text-center text-destructive">{loadError}</div>;

  const selectedRole = draft
    ? options.roles.find((role) => role.uuid === draft.roleUuid)
    : undefined;

  const rows = paginatedAccounts.map((account) => {
    const deleted = isDeleted(account);
    const enabled = account.status === BaseStatus.Active;
    return [
      <div key={`${account.uuid}-identity`}>
        <p>{account.phone}</p>
        <p className="mt-1 font-mono text-xs font-normal text-muted-foreground">{account.uuid.slice(0, 8)}</p>
      </div>,
      <StatusPill key={`${account.uuid}-role`} tone={account.roleIsDoctor ? "blue" : "purple"}>{account.roleName ?? "Chưa gán role"}</StatusPill>,
      account.hospitalName ?? "Toàn hệ thống",
      account.email || <span className="text-muted-foreground">Chưa có email</span>,
      deleted ? (
        <StatusPill key={`${account.uuid}-status`} tone="red">Đã xóa</StatusPill>
      ) : (
        <div key={`${account.uuid}-status`} className="flex items-center gap-2 whitespace-nowrap">
          <Switch.Root
            aria-label={`Trạng thái hoạt động của tài khoản ${account.phone}`}
            checked={enabled}
            disabled={submitting}
            onCheckedChange={(checked) => void updateStatus(account, checked)}
            className="group inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-slate-300 p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-[checked]:bg-primary data-[disabled]:cursor-wait data-[disabled]:opacity-60"
          >
            <Switch.Thumb className="size-5 rounded-full bg-white shadow-sm transition-transform group-data-[checked]:translate-x-5" />
          </Switch.Root>
          <span aria-hidden="true" className="text-xs text-muted-foreground">
            {enabled ? "Hoạt động" : "Vô hiệu hóa"}
          </span>
        </div>
      ),
      dateTimeFormatter.format(account.updatedAt),
      <div key={`${account.uuid}-actions`} className="flex justify-center">
        {!deleted ? <Button type="button" size="icon-sm" variant="ghost" aria-label={`Sửa ${account.phone}`} disabled={submitting} onClick={() => openEdit(account)}><Pencil /></Button> : null}
      </div>,
    ];
  });

  return (
    <div className="space-y-6">
      <PortalPageHeader eyebrow="Kiểm soát truy cập" title="Tài khoản hệ thống" description="Quản lý trạng thái, role, chi nhánh và vòng đời dữ liệu của tài khoản nhân sự." actions={<Button type="button" size="sm" disabled={submitting} onClick={openCreate}><Plus />Tạo tài khoản</Button>} />
      <MetricGrid>
        <MetricCard label="Đang quản lý" value={String(activeAccounts.length)} detail={`${activeAccounts.filter((item) => item.status === BaseStatus.Active).length} tài khoản hoạt động`} icon={<UsersRound className="size-5" />} />
        <MetricCard label="Role đang dùng" value={String(new Set(activeAccounts.map((item) => item.roleUuid)).size)} detail={`${options.roles.length} role đã cấu hình`} icon={<ShieldAlert className="size-5" />} tone="cyan" />
        <MetricCard label="Bác sĩ" value={String(activeAccounts.filter((item) => item.roleIsDoctor).length)} detail="Chỉ tính bản ghi chưa xóa" icon={<Stethoscope className="size-5" />} tone="green" />
        <MetricCard label="Đã xóa" value={String(deletedAccounts.length)} detail="Có thể khôi phục bất kỳ lúc nào" icon={<Trash2 className="size-5" />} tone="red" />
      </MetricGrid>
      <PortalSection title="Danh sách tài khoản" description={`${filteredAccounts.length} kết quả theo bộ lọc hiện tại`}>
        <form
          className="border-b bg-[#fbfdfe] p-4"
          onSubmit={(event) => {
            event.preventDefault();
            setFilters(filterDraft);
            setPage(1);
          }}
          onReset={(event) => {
            event.preventDefault();
            setFilterDraft(defaultFilters);
            setFilters(defaultFilters);
            setPage(1);
          }}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <label className="relative min-w-0 flex-1 lg:max-w-sm">
              <span className="sr-only">Tìm tài khoản</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={filterDraft.query} onChange={(event) => setFilterDraft({ ...filterDraft, query: event.target.value })} placeholder="Tìm số điện thoại, mã hoặc cơ sở" className="h-9 pl-9" />
            </label>
            <select aria-label="Lọc theo role" value={filterDraft.roleUuid} onChange={(event) => setFilterDraft({ ...filterDraft, roleUuid: event.target.value })} className="h-9 rounded-md border bg-white px-3 text-sm">
              <option value="all">Tất cả role</option>
              {options.roles.map((role) => <option key={role.uuid} value={role.uuid}>{role.name}</option>)}
            </select>
            <select aria-label="Lọc theo trạng thái tài khoản" value={filterDraft.status} onChange={(event) => setFilterDraft({ ...filterDraft, status: event.target.value })} className="h-9 rounded-md border bg-white px-3 text-sm">
              <option value="all">Mọi trạng thái</option>
              <option value={BaseStatus.Active}>Hoạt động</option>
              <option value={BaseStatus.InActive}>Vô hiệu hóa</option>
            </select>
            <div className="flex gap-2">
              <Button type="submit">Lọc</Button>
              <Button type="reset" variant="outline">Đặt lại</Button>
            </div>
          </div>
        </form>
        {rows.length > 0 ? (
          <>
            <PortalTable caption="Danh sách tài khoản hệ thống" columns={["Tài khoản", "Role", "Chi nhánh", "Email", "Trạng thái", "Cập nhật", "Thao tác"]} rows={rows} />
            <PortalPagination page={safePage} pageSize={pageSize} totalItems={filteredAccounts.length} onPageChange={setPage} onPageSizeChange={(value) => { setPageSize(value); setPage(1); }} />
          </>
        ) : (
          <p className="p-8 text-center text-sm text-muted-foreground">Không có tài khoản phù hợp với bộ lọc.</p>
        )}
      </PortalSection>

      <Dialog open={Boolean(draft)} onOpenChange={(open) => { if (!open) setDraft(null); }}>
        <DialogContent className="max-w-xl">
          {draft ? (
            <form onSubmit={saveAccount}>
              <DialogHeader>
                <DialogTitle>{draft.uuid ? "Chỉnh sửa" : "Tạo"} tài khoản</DialogTitle>
              </DialogHeader>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="profile-name">Họ tên</Label>
                  <Input id="profile-name" required minLength={2} maxLength={100} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="account-email">Email</Label>
                  <Input id="account-email" type="email" required maxLength={254} value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="account-phone">Số điện thoại</Label>
                  <Input id="account-phone" type="tel" required maxLength={20} value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="account-password">{draft.uuid ? "Mật khẩu mới (tùy chọn)" : "Mật khẩu"}</Label>
                  <Input id="account-password" type="password" required={!draft.uuid} minLength={8} maxLength={100} value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} />
                </div>
                <div className={selectedRole?.scope === AccessScope.Hospital ? "space-y-2" : "space-y-2 sm:col-span-2"}>
                  <Label htmlFor="account-role">Chọn quyền</Label>
                  <select id="account-role"
                    required value={draft.roleUuid}
                    disabled={submitting}
                    onChange={(event) => {
                      const role = options.roles.find((item) => item.uuid === event.target.value);
                      setDraft({
                        ...draft,
                        roleUuid: event.target.value,
                        hospitalUuid: role?.scope === AccessScope.System ? "" : draft.hospitalUuid,
                      });
                    }}
                    className="h-10 w-full rounded-md border px-3 text-sm disabled:cursor-not-allowed disabled:opacity-70">
                    <option value="" disabled>Chọn quyền</option>
                    {options.roles.map((role) => <option key={role.uuid} value={role.uuid}>{role.name}</option>)}
                  </select>
                </div>
                {selectedRole?.scope === AccessScope.Hospital ? (
                  <div className="space-y-2">
                    <Label htmlFor="account-hospital">Mã bệnh viện</Label>
                    <select id="account-hospital" required value={draft.hospitalUuid} onChange={(event) => setDraft({ ...draft, hospitalUuid: event.target.value })} className="h-10 w-full rounded-md border px-3 text-sm">
                      <option value="" disabled>Chọn bệnh viện</option>
                      {options.hospitals.map((hospital) => <option key={hospital.uuid} value={hospital.uuid}>{hospital.name}</option>)}
                    </select>
                  </div>
                ) : null}
              </div>
              {mutationError ? <p className="mt-4 text-sm text-destructive">{mutationError}</p> : null}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={submitting} onClick={() => setDraft(null)}>Hủy</Button>
                <Button type="submit" disabled={submitting}>{submitting ? "Đang lưu..." : "Lưu tài khoản"}</Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
