"use client";

import { isAxiosError } from "axios";
import { CalendarClock, Pencil, Plus } from "lucide-react";
import { Switch } from "@base-ui/react/switch";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { INTERNAL_PAGE_SIZE, PortalPageHeader, PortalSection, PortalTable, StatusPill, PortalPagination } from "@/components/internal/portal-ui";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/data-state";
import { useToast } from "@/components/toast/toast-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { doctorScheduleService, type DoctorScheduleEntry } from "@/lib/services/doctor/DoctorScheduleService";
import { hospitalWorkingService, type HospitalWorkingData } from "@/lib/services/hospital/HospitalWorkingService";
import { adminTimeWorkingService, type AdminTimeWorkingItem } from "@/lib/services/time-working/AdminTimeWorkingService";
import { BaseStatus, type TimeWorking } from "@/types/models";

const dayNames = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
];
const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
});
const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
});

type TimeWorkingFilters = {
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  updatedAt: string;
};

const defaultFilters: TimeWorkingFilters = {
  dayOfWeek: "all",
  startTime: "",
  endTime: "",
  updatedAt: "",
};

export function TimeWorkingCatalogScreen() {
  const { success, error: showError } = useToast();
  const [workings, setWorkings] = useState<TimeWorking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [editing, setEditing] = useState<TimeWorking | null>(null);
  const [filterDraft, setFilterDraft] = useState(defaultFilters);
  const [filters, setFilters] = useState(defaultFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(INTERNAL_PAGE_SIZE);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    adminTimeWorkingService
      .getAll(controller.signal)
      .then((response) => {
        if (!active) return;
        setWorkings((response.data ?? response.data ?? []).map(mapTimeWorking));
      })
      .catch((requestError) => {
        if (!active) return;
        console.error("Lỗi khi tải khung giờ làm việc:", requestError);
        const message = "Không tải được danh sách khung giờ làm việc";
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

  const filteredWorkings = workings.filter((working) =>
    working.deletedAt.getTime() === 0 &&
    (filters.dayOfWeek === "all" || String(working.dayOfWeek) === filters.dayOfWeek) &&
    (!filters.startTime || working.startTime === filters.startTime) &&
    (!filters.endTime || working.endTime === filters.endTime) &&
    (!filters.updatedAt || working.updatedAt.toISOString().slice(0, 10) === filters.updatedAt),
  );

  const totalPages = Math.max(1, Math.ceil(filteredWorkings.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedAccounts = filteredWorkings.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );

  async function saveWorking(value: ScheduleFormValue) {
    setSubmitting(true);
    try {
      const payload = {
        dayOfWeek: value.dayOfWeek,
        startTime: value.startTime,
        endTime: value.endTime,
        status: editing?.status ?? BaseStatus.Active,
      };
      const response = editing
        ? await adminTimeWorkingService.update(editing.uuid, payload)
        : await adminTimeWorkingService.create(payload);
      const saved = response.data ?? response.data;
      if (!saved) throw new Error("API không trả về khung giờ đã lưu");
      const mapped = mapTimeWorking(saved);
      setWorkings((current) =>
        (editing
          ? current.map((item) => (item.uuid === mapped.uuid ? mapped : item))
          : [...current, mapped]
        ).sort(compareTimeWorking),
      );
      setEditing(null);
      success(editing ? "Đã cập nhật khung giờ" : "Đã tạo khung giờ");
    } catch (requestError) {
      console.error("Không thể lưu khung giờ:", requestError);
      showError(
        "Không thể lưu khung giờ",
        "Khung giờ có thể đã tồn tại hoặc giờ kết thúc không hợp lệ.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function updateStatus(working: TimeWorking, enabled: boolean) {
    if (submitting || working.deletedAt.getTime() > 0) return;
    setSubmitting(true);
    try {
      const response = await adminTimeWorkingService.update(working.uuid, {
        dayOfWeek: working.dayOfWeek,
        startTime: working.startTime,
        endTime: working.endTime,
        status: enabled ? BaseStatus.Active : BaseStatus.InActive,
      });
      const saved = response.data ?? response.data;
      if (!saved) throw new Error("API không trả về trạng thái khung giờ");
      const mapped = mapTimeWorking(saved);
      setWorkings((current) => current.map((item) => item.uuid === mapped.uuid ? mapped : item));
      success(enabled ? "Đã bật khung giờ" : "Đã tạm ngưng khung giờ");
    } catch (requestError) {
      console.error("Không thể cập nhật trạng thái khung giờ:", requestError);
      showError("Không thể cập nhật trạng thái khung giờ");
    } finally {
      setSubmitting(false);
    }
  }

  const rows = paginatedAccounts.map((working) => [
    dayNames[working.dayOfWeek],
    working.startTime,
    working.endTime,
    <Switch.Root
      key={`${working.uuid}-status`}
      aria-label={`Trạng thái ${dayNames[working.dayOfWeek]} ${working.startTime} - ${working.endTime}`}
      checked={working.status === BaseStatus.Active}
      disabled={submitting}
      onCheckedChange={(checked) => void updateStatus(working, checked)}
      className="group inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-slate-300 p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-[checked]:bg-primary data-[disabled]:cursor-wait data-[disabled]:opacity-60"
    >
      <Switch.Thumb className="size-5 rounded-full bg-white shadow-sm transition-transform group-data-[checked]:translate-x-5" />
    </Switch.Root>,
    dateTimeFormatter.format(working.updatedAt),
    <div key={`${working.uuid}-actions`} className="flex justify-center gap-1">
      <Button type="button" size="sm" variant="outline" disabled={submitting} aria-label="Sửa khung giờ" onClick={() => setEditing(working)}>
        <Pencil />Sửa
      </Button>
    </div>,
  ]);

  if (loading)
    return (
      <div className="p-8 text-center text-muted-foreground">Đang tải...</div>
    );

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Danh mục lịch dùng chung"
        title="Khung giờ làm việc"
        description="Tạo các khung giờ chuẩn để gán cho bệnh viện và lịch làm việc bác sĩ."
      />
      {loadError ? (
        <p
          className="border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {loadError}
        </p>
      ) : null}
      <PortalSection
        title="Danh sách khung giờ"
        description={`${workings.length} khung giờ đang hoạt động`}
      >
        <form
          className="grid gap-3 border-b p-4 sm:grid-cols-2 lg:grid-cols-[minmax(10rem,1fr)_minmax(9rem,1fr)_minmax(9rem,1fr)_minmax(11rem,1fr)_auto]"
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
          <select
            aria-label="Lọc theo ngày"
            value={filterDraft.dayOfWeek}
            onChange={(event) => setFilterDraft({ ...filterDraft, dayOfWeek: event.target.value })}
            className="h-9 w-full rounded-md border bg-white px-3 text-sm"
          >
            <option value="all">Tất cả ngày</option>
            {dayNames.map((day, index) => <option key={day} value={String(index)}>{day}</option>)}
          </select>
          <Input type="time" aria-label="Lọc theo giờ bắt đầu" value={filterDraft.startTime} onChange={(event) => setFilterDraft({ ...filterDraft, startTime: event.target.value })} className="h-9 w-full" />
          <Input type="time" aria-label="Lọc theo giờ kết thúc" value={filterDraft.endTime} onChange={(event) => setFilterDraft({ ...filterDraft, endTime: event.target.value })} className="h-9 w-full" />
          <Input type="date" aria-label="Lọc theo ngày cập nhật" value={filterDraft.updatedAt} onChange={(event) => setFilterDraft({ ...filterDraft, updatedAt: event.target.value })} className="h-9 w-full" />
          <div className="flex gap-2 sm:col-span-2 lg:col-span-1">
            <Button type="submit">Lọc</Button>
            <Button type="reset" variant="outline">Đặt lại</Button>
          </div>
        </form>
        <PortalTable
          caption="Danh sách khung giờ làm việc"
          columns={["Ngày", "Bắt đầu", "Kết thúc", "Trạng thái", "Cập nhật", "Thao tác"]}
          rows={rows}
        />
        <PortalPagination page={safePage} pageSize={pageSize} totalItems={filteredWorkings.length} onPageChange={setPage} onPageSizeChange={(value) => { setPageSize(value); setPage(1); }} />
      </PortalSection>
      <ScheduleForm
        key={editing?.uuid ?? "create-time-working"}
        title={editing ? "Chỉnh sửa khung giờ" : "Tạo khung giờ mới"}
        submitLabel={editing ? "Lưu thay đổi" : "Lưu khung giờ"}
        initialValue={
          editing
            ? {
                dayOfWeek: editing.dayOfWeek,
                startTime: editing.startTime,
                endTime: editing.endTime,
              }
            : undefined
        }
        submitting={submitting}
        onCancel={editing ? () => setEditing(null) : undefined}
        onSubmit={(value) => void saveWorking(value)}
      />
    </div>
  );
}

function mapTimeWorking(item: AdminTimeWorkingItem): TimeWorking {
  return {
    uuid: item.uuid,
    dayOfWeek: item.dayOfWeek,
    startTime: item.startTime.slice(0, 5),
    endTime: item.endTime.slice(0, 5),
    status: item.status,
    createdAt: new Date(item.createdAt),
    updatedAt: new Date(item.updatedAt),
    deletedAt: item.deletedAt ? new Date(item.deletedAt) : new Date(0),
  };
}

function compareTimeWorking(left: TimeWorking, right: TimeWorking) {
  return (
    left.dayOfWeek - right.dayOfWeek ||
    left.startTime.localeCompare(right.startTime)
  );
}


export function DoctorWorkingScreen({ view = "schedule" }: { view?: "schedule" }) {
  const [schedule, setSchedule] = useState<DoctorScheduleEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    doctorScheduleService.getMine(controller.signal)
      .then((response) => setSchedule(response.data))
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(getWorkingError(requestError, "Không thể tải lịch làm việc."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  if (loading) return <LoadingState label="Đang tải lịch làm việc bác sĩ" />;
  if (error) return <ErrorState message={error} />;

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Lịch cá nhân"
        title="Giờ làm việc bác sĩ"
        description="Thời khóa biểu và phòng làm việc do bệnh viện phân công."
        actions={<StatusPill tone="blue">{schedule.length} ca làm việc</StatusPill>}
      />
      <PortalSection title="Thời khóa biểu" description="Lịch làm việc hiện hành theo tuần.">
        {schedule.length ? <WeeklySchedule schedule={schedule} /> : <EmptyState message="Bạn chưa được phân ca làm việc." />}
      </PortalSection>
    </div>
  );
}

export function WeeklySchedule({
  schedule,
}: {
  schedule: Array<Pick<DoctorScheduleEntry, "uuid" | "dayOfWeek" | "startTime" | "endTime" | "roomName">>;
}) {
  const rows = [...schedule]
    .sort((left, right) => left.dayOfWeek - right.dayOfWeek || left.startTime.localeCompare(right.startTime))
    .map((item) => [
      dayNames[item.dayOfWeek],
      `${item.startTime.slice(0, 5)} - ${item.endTime.slice(0, 5)}`,
      item.roomName || "Chưa phân phòng",
      <StatusPill key={`${item.uuid}-status`} tone="green">Đang áp dụng</StatusPill>,
    ]);
  return <PortalTable caption="Thời khóa biểu bác sĩ" columns={["Ngày", "Khung giờ", "Phòng", "Trạng thái"]} rows={rows} />;
}

export function HospitalWorkingScreen({ view = "booking-hours" }: { view?: "booking-hours" }) {
  const [draftDay, setDraftDay] = useState("all");
  const [filterDay, setFilterDay] = useState("all");
  const [workingPage, setWorkingPage] = useState(1);
  const [workingPageSize, setWorkingPageSize] = useState(INTERNAL_PAGE_SIZE);
  const [data, setData] = useState<HospitalWorkingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [selectedWorkingUuid, setSelectedWorkingUuid] = useState("");
  const [bookingCapacity, setBookingCapacity] = useState("10");
  const [editingWorkingUuid, setEditingWorkingUuid] = useState("");
  const [editingCapacity, setEditingCapacity] = useState("10");

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const response = await hospitalWorkingService.getBranchWorkings(signal);
      setData(response.data);
      setSelectedWorkingUuid(response.data.availableWorkings[0]?.uuid ?? "");
      setError("");
    } catch (requestError) {
      if (!signal?.aborted) setError(getWorkingError(requestError, "Không thể tải giờ làm việc bệnh viện."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => load(controller.signal));
    return () => controller.abort();
  }, [load]);

  async function addWorking() {
    if (!selectedWorkingUuid || saving) return;
    const capacity = Number(bookingCapacity);
    if (!Number.isInteger(capacity) || capacity < 1) {
      setError("Số lượng lịch tối đa phải là số nguyên lớn hơn 0.");
      return;
    }
    setSaving(true);
    try {
      await hospitalWorkingService.add(selectedWorkingUuid, capacity);
      await load();
    } catch (requestError) {
      setError(getWorkingError(requestError, "Không thể thêm giờ làm việc."));
    } finally {
      setSaving(false);
    }
  }

  async function updateWorking(uuid: string) {
    const item = data?.assignedWorkings.find((working) => working.uuid === uuid);
    const capacity = Number(editingCapacity);
    if (!item || !Number.isInteger(capacity) || capacity < 1) {
      setError("Số lượng lịch tối đa phải là số nguyên lớn hơn 0.");
      return;
    }
    setSaving(true);
    try {
      await hospitalWorkingService.update(uuid, item.workingUuid, capacity);
      setEditingWorkingUuid("");
      await load();
    } catch (requestError) {
      setError(getWorkingError(requestError, "Không thể cập nhật số lượng lịch tối đa."));
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(uuid: string, isActive: boolean) {
    if (saving) return;
    setSaving(true);
    try {
      await hospitalWorkingService.updateStatus(uuid, isActive);
      await load();
    } catch (requestError) {
      setError(getWorkingError(requestError, "Không thể cập nhật trạng thái."));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState label="Đang tải giờ làm việc bệnh viện" />;
  if (error && !data) return <ErrorState message={error} onRetry={() => void load()} />;

  const filteredWorkings = (data?.assignedWorkings ?? []).filter((item) =>
    filterDay === "all" || String(item.dayOfWeek) === filterDay,
  );
  const safeWorkingPage = Math.min(workingPage, Math.max(1, Math.ceil(filteredWorkings.length / workingPageSize)));
  const rows = filteredWorkings.slice((safeWorkingPage - 1) * workingPageSize, safeWorkingPage * workingPageSize).map((item) => [
    dayNames[item.dayOfWeek],
    `${item.startTime.slice(0, 5)} - ${item.endTime.slice(0, 5)}`,
    `${item.bookingCapacity} lượt`,
    dateFormatter.format(new Date(item.createdAt)),
    <Switch.Root
      key={`${item.uuid}-status`}
      aria-label={`Trạng thái ${dayNames[item.dayOfWeek]} ${item.startTime.slice(0, 5)}`}
      checked={item.isActive}
      disabled={saving}
      onCheckedChange={(checked) => void updateStatus(item.uuid, checked)}
      className="group inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-slate-300 p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-[checked]:bg-primary data-[disabled]:cursor-wait data-[disabled]:opacity-60"
    >
      <Switch.Thumb className="size-5 rounded-full bg-white shadow-sm transition-transform group-data-[checked]:translate-x-5" />
    </Switch.Root>,
    <div key={`${item.uuid}-actions`} className="flex justify-center gap-2">
      <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => {
        setEditingWorkingUuid(item.uuid);
        setEditingCapacity(String(item.bookingCapacity));
      }}>
        <Pencil />Sửa
      </Button>
    </div>,
  ]);

  return (
    <div className="space-y-6">
      <PortalPageHeader eyebrow="Vận hành chi nhánh" title="Giờ làm việc bệnh viện" description="Các khung giờ bệnh nhân có thể đăng ký đến khám." />
      {error ? <p role="alert" className="border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      <PortalSection title="Thêm khung giờ" description="Chọn từ danh mục khung giờ đang hoạt động.">
        <div className="flex flex-col gap-3 p-5 sm:flex-row">
          <select value={selectedWorkingUuid} onChange={(event) => setSelectedWorkingUuid(event.target.value)} disabled={!data?.availableWorkings.length || saving} className="h-10 flex-1 rounded-md border bg-white px-3 text-sm disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-muted-foreground">
            <option value="">{data?.availableWorkings.length ? "Chọn khung giờ" : "Không còn khung giờ để thêm"}</option>
            {(data?.availableWorkings ?? []).map((item) => (
              <option key={item.uuid} value={item.uuid}>{dayNames[item.dayOfWeek]} · {item.startTime.slice(0, 5)} - {item.endTime.slice(0, 5)}</option>
            ))}
          </select>
           <Input type="number" min={1} step={1} value={bookingCapacity} onChange={(event) => setBookingCapacity(event.target.value)} disabled={!data?.availableWorkings.length || saving} className="sm:w-40" placeholder="Số lượng lịch tối đa" aria-label="Số lượng lịch tối đa" />
          <Button type="button" disabled={!selectedWorkingUuid || !data?.availableWorkings.length || saving} onClick={() => void addWorking()}><Plus />Thêm khung giờ</Button>
        </div>
      </PortalSection>
      <PortalSection title="Lịch đang áp dụng">
        <form className="flex flex-wrap gap-2 border-b bg-[#fbfdfe] p-4" onSubmit={(event) => {
          event.preventDefault();
          setFilterDay(draftDay);
          setWorkingPage(1);
        }}>
           <select aria-label="Lọc theo ngày trong tuần" value={draftDay} onChange={(event) => setDraftDay(event.currentTarget.value)} className="h-10 min-w-40 rounded-md border bg-white px-3 text-sm">
            <option value="all">Tất cả ngày</option>
            {dayNames.map((name, index) => <option key={name} value={index}>{name}</option>)}
          </select>
           <Button type="submit" className="h-10 px-5">Lọc</Button>
           <Button type="button" variant="outline" className="h-10 px-5" onClick={() => {
            setDraftDay("all");
            setFilterDay("all");
            setWorkingPage(1);
          }}>Đặt lại</Button>
        </form>
         {rows.length ? <PortalTable caption="Giờ làm việc bệnh viện" columns={["Ngày", "Khung giờ", "Số lượng lịch tối đa", "Ngày áp dụng", "Trạng thái", "Hành động"]} rows={rows} /> : <EmptyState message="Không có khung giờ phù hợp." />}
        <PortalPagination page={safeWorkingPage} pageSize={workingPageSize} totalItems={filteredWorkings.length} onPageChange={setWorkingPage} onPageSizeChange={(value) => { setWorkingPageSize(value); setWorkingPage(1); }} alwaysVisible />
      </PortalSection>
      <Dialog open={Boolean(editingWorkingUuid)} onOpenChange={(open) => { if (!open) setEditingWorkingUuid(""); }}>
        <DialogContent>
          <DialogHeader>
           <DialogTitle>Sửa số lượng lịch tối đa</DialogTitle>
            <DialogDescription>Cập nhật số lượt tối đa có thể nhận trong khung giờ này.</DialogDescription>
          </DialogHeader>
          <div className="mt-5 space-y-2">
            <Label htmlFor="editing-booking-capacity">Số lượng lịch tối đa</Label>
            <Input id="editing-booking-capacity" type="number" min={1} step={1} value={editingCapacity} onChange={(event) => setEditingCapacity(event.target.value)} disabled={saving} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => setEditingWorkingUuid("")}>Hủy</Button>
            <Button type="button" disabled={saving} onClick={() => void updateWorking(editingWorkingUuid)}>Lưu thay đổi</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type ScheduleFormValue = {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
};

function ScheduleForm({
  title,
  submitLabel,
  initialValue,
  submitting = false,
  onCancel,
  onSubmit,
}: {
  title: string;
  submitLabel: string;
  initialValue?: Partial<ScheduleFormValue>;
  submitting?: boolean;
  onCancel?: () => void;
  onSubmit: (value: ScheduleFormValue) => void;
}) {
  const [dayOfWeek, setDayOfWeek] = useState(initialValue?.dayOfWeek ?? 1);
  const [startTime, setStartTime] = useState(initialValue?.startTime ?? "07:00");
  const [endTime, setEndTime] = useState(initialValue?.endTime ?? "08:00");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit({ dayOfWeek, startTime, endTime });
  }

  return (
    <PortalSection title={title}>
      <form onSubmit={submit} className="grid gap-4 p-5 sm:grid-cols-3">
        <div className="space-y-2"><Label htmlFor={`${title}-day`}>Ngày</Label><select id={`${title}-day`} value={dayOfWeek} onChange={(event) => setDayOfWeek(Number(event.target.value))} className="h-10 w-full rounded-md border px-3 text-sm">{dayNames.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></div>
        <div className="space-y-2"><Label htmlFor={`${title}-start`}>Bắt đầu</Label><Input id={`${title}-start`} type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} required /></div>
        <div className="space-y-2"><Label htmlFor={`${title}-end`}>Kết thúc</Label><Input id={`${title}-end`} type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} required /></div>
        <div className="flex justify-end gap-2 sm:col-span-3">{onCancel ? <Button type="button" variant="outline" onClick={onCancel}>Hủy</Button> : null}<Button type="submit" disabled={submitting}><CalendarClock />{submitting ? "Đang lưu..." : submitLabel}</Button></div>
      </form>
    </PortalSection>
  );
}

function getWorkingError(error: unknown, fallback: string) {
  return isAxiosError(error) && typeof error.response?.data?.message === "string"
    ? error.response.data.message
    : error instanceof Error ? error.message : fallback;
}
