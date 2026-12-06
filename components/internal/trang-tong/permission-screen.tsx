"use client";

import { Switch } from "@base-ui/react/switch";
import {
  Activity,
  Eye,
  KeyRound,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import {
  INTERNAL_PAGE_SIZE,
  MetricCard,
  MetricGrid,
  PortalPageHeader,
  PortalPagination,
  PortalSection,
  PortalTable,
  StatusPill,
} from "@/components/internal/portal-ui";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/toast/toast-context";
import { permissionService } from "@/lib/services/permission/PermissionService";
import {
  getRoleApiError,
  roleService,
  type RoleItem,
  type RoleRequest,
  type RoleStatusFilter,
} from "@/lib/services/permission/RoleService";
import {
  AccessScope,
  BaseStatus,
  PermissionAction,
  type Permission,
} from "@/types/models";

const actions = Object.values(PermissionAction);
const actionLabels: Record<PermissionAction, string> = {
  [PermissionAction.Read]: "Xem",
  [PermissionAction.Create]: "Thêm",
  [PermissionAction.Update]: "Sửa",
  [PermissionAction.Delete]: "Xóa",
};
const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
});
const defaultFilters = { query: "", status: "all" as RoleStatusFilter, scope: "all" as AccessScope | "all" };

type RoleDraft = {
  uuid?: string;
  name: string;
  description: string;
  isDoctor: boolean;
  scope: AccessScope;
  status: BaseStatus;
  permissionKeys: Set<string>;
};

function permissionKey(permissionUuid: string, action: PermissionAction) {
  return `${permissionUuid}:${action}`;
}

function createDraft(role?: RoleItem): RoleDraft {
  return {
    uuid: role?.uuid,
    name: role?.name ?? "",
    description: role?.description ?? "",
    isDoctor: role?.isDoctor ?? false,
    scope: role?.scope ?? AccessScope.Hospital,
    status: role?.status ?? BaseStatus.Active,
    permissionKeys: new Set(
      role?.permissions.map((item) => permissionKey(item.permissionUuid, item.action)) ?? [],
    ),
  };
}

function isDeleted(role: RoleItem) {
  return Boolean(role.deletedAt);
}

export function PermissionManagementScreen() {
  const { success, error: showError } = useToast();
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [selectedRoleUuid, setSelectedRoleUuid] = useState("");
  const [filterDraft, setFilterDraft] = useState(defaultFilters);
  const [filters, setFilters] = useState(defaultFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);
  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const { query, status, scope } = filters;
  const loadData = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    try {
      const [items, permissionItems] = await Promise.all([
        roleService.getAll(query, status, signal),
        permissionService.getPermissions(signal),
      ]);
      if (signal?.aborted) return;
      setRoles(items);
      setPermissions(permissionItems);
      setSelectedRoleUuid((current) =>
        items.some((item) => item.uuid === current) ? current : "",
      );
    } catch (error) {
      if (signal?.aborted) return;
      showError("Không thể tải dữ liệu phân quyền", getRoleApiError(error, "Vui lòng thử lại."));
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, [query, status, showError]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadData(controller.signal));

    return () => {
      controller.abort();
    };
  }, [loadData]);

  const currentRoles = roles.filter((role) => !isDeleted(role));
  const filteredRoles = currentRoles.filter((role) => scope === "all" || role.scope === scope);
  const selectedRole = currentRoles.find((role) => role.uuid === selectedRoleUuid) ?? null;
  const assignedPermissions = selectedRole
    ? permissions
        .map((permission) => ({
          permission,
          actions: selectedRole.permissions
            .filter((item) => item.permissionUuid === permission.uuid)
            .map((item) => item.action),
        }))
        .filter((item) => item.actions.length > 0)
    : [];
  const activeCount = currentRoles.filter((role) => role.status === BaseStatus.Active).length;
  const inactiveCount = currentRoles.filter((role) => role.status === BaseStatus.InActive).length;
  const totalPages = Math.max(1, Math.ceil(filteredRoles.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRoles = filteredRoles.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );
  const availablePermissions = draft?.scope === AccessScope.Hospital
    ? permissions.filter((permission) => permission.scope === AccessScope.Hospital)
    : permissions;

  function changeDraftScope(scope: AccessScope) {
    setDraft((current) => {
      if (!current) return current;
      const allowedPermissionUuids = new Set(
        permissions
          .filter((permission) => scope === AccessScope.System || permission.scope === AccessScope.Hospital)
          .map((permission) => permission.uuid),
      );
      return {
        ...current,
        scope,
        permissionKeys: new Set(
          [...current.permissionKeys].filter((key) => allowedPermissionUuids.has(key.split(":")[0])),
        ),
      };
    });
  }

  function toggleDraftPermission(permissionUuid: string, action: PermissionAction) {
    setDraft((current) => {
      if (!current) return current;
      const nextKeys = new Set(current.permissionKeys);
      const key = permissionKey(permissionUuid, action);
      if (nextKeys.has(key)) nextKeys.delete(key);
      else nextKeys.add(key);
      return { ...current, permissionKeys: nextKeys };
    });
  }

  async function saveRole() {
    if (!draft || isSubmitting) return;
    if (draft.name.trim().length < 2) {
      setFormError("Tên vai trò phải có ít nhất 2 ký tự.");
      return;
    }

    const payload: RoleRequest = {
      name: draft.name.trim(),
      description: draft.description.trim(),
      isDoctor: draft.isDoctor,
      scope: draft.scope,
      status: draft.status,
      permissions: permissions.flatMap((permission) =>
        actions
          .filter((action) => draft.permissionKeys.has(permissionKey(permission.uuid, action)))
          .map((action) => ({ permissionUuid: permission.uuid, action })),
      ),
    };

    setIsSubmitting(true);
    setFormError("");
    try {
      const saved = draft.uuid
        ? await roleService.update(draft.uuid, payload)
        : await roleService.create(payload);
      setDraft(null);
      success(draft.uuid ? "Đã cập nhật vai trò" : "Đã tạo vai trò", saved.name);
      await loadData();
    } catch (error) {
      const description = getRoleApiError(error, "Vui lòng thử lại.");
      setFormError(description);
      showError("Không thể lưu vai trò", description);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function updateRoleStatus(role: RoleItem, statusValue: BaseStatus) {
    if (isSubmitting || role.status === statusValue) return;
    setIsSubmitting(true);
    try {
      const saved = await roleService.update(role.uuid, {
        name: role.name,
        description: role.description,
        isDoctor: role.isDoctor,
        scope: role.scope,
        status: statusValue,
        permissions: role.permissions,
      });
      setRoles((current) => current.map((item) => item.uuid === saved.uuid ? saved : item));
      success("Đã cập nhật trạng thái vai trò", saved.name);
    } catch (error) {
      showError("Không thể cập nhật trạng thái vai trò", getRoleApiError(error, "Vui lòng thử lại."));
    } finally {
      setIsSubmitting(false);
    }
  }

  const rows = paginatedRoles.map((role) => [
    <div
      key={`${role.uuid}-name`}
      className="text-left"
    >
      <span className="block font-semibold text-primary">{role.name}</span>
      <span className="mt-1 block max-w-sm whitespace-normal text-xs font-normal text-muted-foreground">
        {role.description || "Chưa có mô tả"}
      </span>
    </div>,
    <StatusPill key={`${role.uuid}-type`} tone={role.scope === AccessScope.System ? "blue" : "purple"}>
      {role.scope === AccessScope.System ? "Toàn hệ thống" : "Theo cơ sở"}
    </StatusPill>,
    <span key={`${role.uuid}-accounts`} className="inline-flex items-center gap-1.5">
      <UsersRound className="size-4 text-muted-foreground" />
      {role.accountCount}
    </span>,
    <Switch.Root
      key={`${role.uuid}-status`}
      aria-label={`Trạng thái vai trò ${role.name}`}
      checked={role.status === BaseStatus.Active}
      disabled={isSubmitting}
      onCheckedChange={(checked) => void updateRoleStatus(role, checked ? BaseStatus.Active : BaseStatus.InActive)}
      className="group inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-slate-300 p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-[checked]:bg-primary data-[disabled]:cursor-wait data-[disabled]:opacity-60"
    >
      <Switch.Thumb className="size-5 rounded-full bg-white shadow-sm transition-transform group-data-[checked]:translate-x-5" />
    </Switch.Root>,
    dateFormatter.format(new Date(role.updatedAt)),
    <div key={`${role.uuid}-actions`} className="flex gap-2">
      <Button type="button" size="sm" variant="outline" onClick={() => setSelectedRoleUuid(role.uuid)}>
        <Eye /> Chi tiết
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={() => setDraft(createDraft(role))}>
        <Pencil /> Sửa
      </Button>
    </div>,
  ]);

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Kiểm soát truy cập linh động"
        title="Vai trò và quyền hạn"
        description="Quản lý vai trò và các thao tác được phép trên từng chức năng trong cổng nội bộ."
        actions={
          <Button type="button" size="sm" onClick={() => { setFormError(""); setDraft(createDraft()); }}>
            <Plus /> Tạo role
          </Button>
        }
      />

      <MetricGrid>
        <MetricCard label="Tổng vai trò" value={String(currentRoles.length)} detail="Vai trò đang quản lý" icon={<ShieldCheck className="size-5" />} />
        <MetricCard label="Đang hoạt động" value={String(activeCount)} detail="Có thể sử dụng" icon={<Activity className="size-5" />} tone="green" />
        <MetricCard label="Tài khoản được gán" value={String(currentRoles.reduce((total, role) => total + role.accountCount, 0))} detail="Tổng trên các vai trò" icon={<UsersRound className="size-5" />} tone="cyan" />
        <MetricCard label="Chức năng phân quyền" value={String(permissions.length)} detail="Danh mục quyền khả dụng" icon={<KeyRound className="size-5" />} />
      </MetricGrid>

      <PortalSection
        title="Danh sách role"
        description={`${activeCount} hoạt động, ${inactiveCount} tạm ngưng trong kết quả hiện tại`}
      >
        <form
          className="border-b bg-muted/20 p-4"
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
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(16rem,1.6fr)_minmax(10rem,1fr)_minmax(13rem,1.2fr)_auto]">
            <label className="relative min-w-0">
              <span className="sr-only">Tìm kiếm</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filterDraft.query}
                onChange={(event) => setFilterDraft({ ...filterDraft, query: event.target.value })}
                placeholder="Tìm tên hoặc mô tả vai trò"
                className="h-9 w-full pl-9"
              />
            </label>

            <select
              aria-label="Lọc theo trạng thái"
              value={filterDraft.status}
              onChange={(event) => setFilterDraft({ ...filterDraft, status: event.target.value as RoleStatusFilter })}
              className="h-9 w-full rounded-md border bg-white px-3 text-sm"
            >
              <option value="all">Tất cả trạng thái</option>
              <option value={BaseStatus.Active}>Hoạt động</option>
              <option value={BaseStatus.InActive}>Tạm ngưng</option>
            </select>

            <select
              aria-label="Lọc theo phân loại"
              value={filterDraft.scope}
              onChange={(event) => setFilterDraft({ ...filterDraft, scope: event.target.value as AccessScope | "all" })}
              className="h-9 w-full rounded-md border bg-white px-3 text-sm"
            >
              <option value="all">Tất cả phân loại</option>
              <option value={AccessScope.System}>Toàn hệ thống</option>
              <option value={AccessScope.Hospital}>Theo cơ sở</option>
            </select>

            <div className="flex gap-2 sm:col-span-2 lg:col-span-1">
              <Button type="submit" className="flex-1 lg:flex-none" disabled={isSubmitting}>Lọc</Button>
              <Button type="reset" variant="outline" className="flex-1 lg:flex-none" disabled={isSubmitting}>Đặt lại</Button>
            </div>
          </div>
        </form>
        {isLoading ? (
          <p className="p-8 text-center text-sm text-muted-foreground">Đang tải danh sách vai trò...</p>
        ) : rows.length ? (
          <>
            <PortalTable
              caption="Danh sách role hệ thống"
              columns={["Role", "Phân loại", "Tài khoản", "Trạng thái", "Cập nhật", "Thao tác"]}
              rows={rows}
            />
              <PortalPagination
                page={safePage}
                pageSize={pageSize}
                totalItems={filteredRoles.length}
                onPageChange={setPage}
                onPageSizeChange={(value) => {
                  setPageSize(value);
                  setPage(1);
                }}
                alwaysVisible
              />
          </>
        ) : (
          <p className="p-8 text-center text-sm text-muted-foreground">Không có role phù hợp với bộ lọc.</p>
        )}
      </PortalSection>

      {selectedRole ? (
        <PortalSection
          title={`Permission của ${selectedRole.name}`}
          description={`${selectedRole.permissions.length} thao tác được cấp trên ${assignedPermissions.length} chức năng`}
          action={<StatusPill tone={isDeleted(selectedRole) ? "red" : "green"}>{isDeleted(selectedRole) ? "Role đã xóa" : "Đang hoạt động"}</StatusPill>}
        >
          {assignedPermissions.length ? (
            <div className="grid gap-3 p-5 md:grid-cols-3 2xl:grid-cols-4">
              {assignedPermissions.map(({ permission, actions: assignedActions }) => (
                <article key={permission.uuid} className="border bg-white p-4">
                  <div className="flex items-center gap-2">
                    <KeyRound className="size-4 text-primary" />
                    <strong className="text-sm">{permission.name}</strong>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">/{permission.slug}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {assignedActions.map((action) => (
                      <span
                        key={action}
                        className="rounded-full border border-primary/20 bg-primary/5 px-2 py-1 text-xs font-medium text-primary"
                      >
                        {actionLabels[action]}
                      </span>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="p-8 text-center text-sm text-muted-foreground">
              Role này chưa được cấp quyền trên chức năng nào.
            </p>
          )}
        </PortalSection>
      ) : null}

      <Dialog open={draft !== null} onOpenChange={(open) => { if (!open && !isSubmitting) setDraft(null); }}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>{draft?.uuid ? "Sửa vai trò" : "Tạo vai trò"}</DialogTitle>
            <DialogDescription>Cập nhật thông tin và chọn thao tác được phép cho từng chức năng.</DialogDescription>
          </DialogHeader>
          {draft ? (
            <div className="mt-5 space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="role-name">Tên vai trò</Label>
                  <Input id="role-name" value={draft.name} maxLength={200} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
                </div>
                <label className="flex items-end gap-2 pb-2 text-sm">
                  <input type="checkbox" checked={draft.isDoctor} onChange={(event) => setDraft({ ...draft, isDoctor: event.target.checked })} />
                  Vai trò bác sĩ
                </label>
                <div className="space-y-2">
                  <Label htmlFor="role-scope">Phạm vi quản lý</Label>
                  <select
                    id="role-scope"
                    value={draft.scope}
                    onChange={(event) => changeDraftScope(event.target.value as AccessScope)}
                    className="h-10 w-full rounded-md border px-3 text-sm"
                  >
                    <option value={AccessScope.Hospital}>Theo cơ sở y tế</option>
                    <option value={AccessScope.System}>Toàn hệ thống</option>
                  </select>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="role-description">Mô tả</Label>
                <Textarea id="role-description" value={draft.description} maxLength={1000} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
              </div>
              <div>
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
                  <ShieldCheck className="size-4 text-primary" /> Phân quyền
                </div>
                <div className="grid max-h-[42vh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-4">
                  {availablePermissions.map((permission) => (
                    <fieldset key={permission.uuid} className="border p-3">
                      <legend className="px-1 text-sm font-semibold">{permission.name}</legend>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        {actions.map((action) => {
                          const key = permissionKey(permission.uuid, action);
                          return (
                            <label key={action} className="flex items-center gap-2 text-sm">
                              <input type="checkbox" checked={draft.permissionKeys.has(key)} onChange={() => toggleDraftPermission(permission.uuid, action)} />
                              {actionLabels[action]}
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  ))}
                </div>
              </div>
              {formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => setDraft(null)}>Hủy</Button>
            <Button type="button" disabled={isSubmitting} onClick={() => void saveRole()}>{isSubmitting ? "Đang lưu..." : "Lưu vai trò"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
