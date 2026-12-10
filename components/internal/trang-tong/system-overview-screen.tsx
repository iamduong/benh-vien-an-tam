"use client";

import { isAxiosError } from "axios";
import {
  Archive, Building2, CalendarDays, CircleDollarSign, ReceiptText, RefreshCw,
  Stethoscope, UserRound, UsersRound,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  MetricCard, MetricGrid, PortalPageHeader, PortalPagination, PortalSection, PortalTable,
} from "@/components/internal/portal-ui";
import { Button } from "@/components/ui/button";
import type { AsyncState } from "@/lib/http/response";
import {
  systemOverviewService, type SystemOverview, type SystemOverviewBranch,
} from "@/lib/services/system/SystemOverviewService";

const number = new Intl.NumberFormat("vi-VN");
const money = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
});

const comparisonMetrics = {
  appointmentCount: { label: "Lịch hẹn", formatter: number },
  revenue: { label: "Doanh thu", formatter: money },
  inventoryValue: { label: "Giá trị tồn kho", formatter: money },
  transactionCount: { label: "Giao dịch", formatter: number },
};

type ComparisonMetric = keyof typeof comparisonMetrics;
const comparisonMetricKeys = Object.keys(comparisonMetrics) as ComparisonMetric[];
const branchPageSizes = [5, 10, 20];

export function SystemOverviewScreen() {
  const [state, setState] = useState<AsyncState<SystemOverview>>({ status: "loading" });
  const [request, setRequest] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    systemOverviewService.get(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ status: "success", data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message = isAxiosError(error) && error.response?.status === 403
          ? "Tài khoản của bạn không có quyền xem tổng quan hệ thống."
          : "Không tải được dữ liệu tổng quan. Vui lòng thử lại.";
        setState({ status: "error", message });
      });
    return () => controller.abort();
  }, [request]);

  function reload() {
    setState({ status: "loading" });
    setRequest((current) => current + 1);
  }

  return (
    <div className="space-y-6">
      <PortalPageHeader
        eyebrow="Quản trị hệ thống"
        title="Tổng quan hệ thống"
        description="Theo dõi hoạt động, doanh thu và nguồn lực của các chi nhánh."
        actions={
          <Button variant="outline" onClick={reload} disabled={state.status === "loading"}>
            <RefreshCw className="size-4" /> Làm mới
          </Button>
        }
      />
      {state.status === "loading" && (
        <p role="status" className="border bg-white p-6 text-sm text-muted-foreground">
          Đang tải dữ liệu tổng quan…
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className="border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {state.message}
        </p>
      )}
      {state.status === "success" && <OverviewContent overview={state.data} />}
    </div>
  );
}

function OverviewContent({ overview }: { overview: SystemOverview }) {
  const [resourcePage, setResourcePage] = useState(1);
  const [resourcePageSize, setResourcePageSize] = useState(branchPageSizes[0]);
  const safeResourcePage = Math.min(resourcePage, Math.max(1, Math.ceil(overview.branches.length / resourcePageSize)));
  const resourceStart = (safeResourcePage - 1) * resourcePageSize;
  const resourceBranches = overview.branches.slice(resourceStart, resourceStart + resourcePageSize);

  return (
    <>
      <MetricGrid>
        <MetricCard label="Chi nhánh" value={number.format(overview.branchCount)}
          detail="Cơ sở y tế trong hệ thống" icon={<Building2 className="size-5" />} />
        <MetricCard label="Người dùng" value={number.format(overview.accountCount)}
          detail="Tài khoản chưa bị xóa" icon={<UsersRound className="size-5" />} />
        <MetricCard label="Bác sĩ" value={number.format(overview.doctorCount)}
          detail="Hồ sơ bác sĩ chưa bị xóa" icon={<Stethoscope className="size-5" />} tone="cyan" />
        <MetricCard label="Bệnh nhân" value={number.format(overview.patientCount)}
          detail="Hồ sơ bệnh nhân" icon={<UserRound className="size-5" />} tone="cyan" />
        <MetricCard label="Lịch hẹn" value={number.format(overview.appointmentCount)}
          detail="Tất cả trạng thái lịch hẹn" icon={<CalendarDays className="size-5" />} />
        <MetricCard label="Doanh thu đã thu" value={money.format(overview.revenue)}
          detail={`Lịch hẹn ${money.format(overview.appointmentRevenue)} · Đơn thuốc ${money.format(overview.prescriptionRevenue)}`}
          icon={<CircleDollarSign className="size-5" />} tone="green" />
        <MetricCard label="Giá trị tồn kho" value={money.format(overview.inventoryValue)}
          detail={`${number.format(overview.inventoryQuantity)} đơn vị tồn · Theo giá danh mục`}
          icon={<Archive className="size-5" />} tone="amber" />
        <MetricCard label="Giao dịch" value={number.format(overview.transactionCount)}
          detail={`${number.format(overview.paymentCount)} thanh toán · ${number.format(overview.importCount)} nhập · ${number.format(overview.exportCount)} xuất`}
          icon={<ReceiptText className="size-5" />} tone="green" />
      </MetricGrid>

      <BranchComparison branches={overview.branches} />

      <PortalSection
        title="Nguồn lực theo chi nhánh"
        description={`Toàn hệ thống có ${number.format(overview.medicineCount)} loại thuốc trong danh mục, ${number.format(overview.departmentCount)} chuyên khoa, ${number.format(overview.roomCount)} phòng và ${number.format(overview.medicalServiceCount)} dịch vụ.`}
      >
        {overview.branches.length > 0 ? (
          <>
            <PortalTable
              caption="Nguồn lực theo chi nhánh"
              columns={["Chi nhánh", "Loại thuốc còn tồn", "Đơn vị tồn", "Chuyên khoa", "Phòng", "Dịch vụ"]}
              rows={resourceBranches.map((branch) => [
                branch.name,
                number.format(branch.medicineCount),
                number.format(branch.inventoryQuantity),
                number.format(branch.departmentCount),
                number.format(branch.roomCount),
                number.format(branch.medicalServiceCount),
              ])}
            />
            <PortalPagination
              page={safeResourcePage}
              pageSize={resourcePageSize}
              pageSizeOptions={branchPageSizes}
              totalItems={overview.branches.length}
              onPageChange={setResourcePage}
              onPageSizeChange={(size) => {
                setResourcePageSize(size);
                setResourcePage(1);
              }}
              alwaysVisible
            />
          </>
        ) : <p className="p-5 text-sm text-muted-foreground">Chưa có chi nhánh để thống kê.</p>}
      </PortalSection>
    </>
  );
}

function BranchComparison({ branches }: { branches: SystemOverviewBranch[] }) {
  const [metric, setMetric] = useState<ComparisonMetric>("appointmentCount");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(branchPageSizes[0]);
  const rankedBranches = useMemo(() => [...branches].sort(
    (first, second) => second[metric] - first[metric] || first.name.localeCompare(second.name, "vi"),
  ), [branches, metric]);
  const safePage = Math.min(page, Math.max(1, Math.ceil(rankedBranches.length / pageSize)));
  const pageStart = (safePage - 1) * pageSize;
  const visibleBranches = rankedBranches.slice(pageStart, pageStart + pageSize);
  const chartBranches = rankedBranches.slice(0, 6);
  const max = chartBranches[0]?.[metric] ?? 0;
  const { formatter, label } = comparisonMetrics[metric];

  return (
    <PortalSection
      title="So sánh hoạt động chi nhánh"
      description="Bệnh nhân theo chi nhánh được đếm theo hồ sơ có lịch hẹn. Giao dịch gồm thanh toán và phiếu nhập, xuất đã xác nhận."
      action={branches.length > 0 && (
        <label className="flex shrink-0 items-center gap-2 text-sm font-medium">
          Chỉ số
          <select
            className="h-9 rounded-md border bg-white px-3 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            value={metric}
            onChange={(event) => {
              setMetric(event.target.value as ComparisonMetric);
              setPage(1);
            }}
          >
            {comparisonMetricKeys.map((key) => (
              <option key={key} value={key}>{comparisonMetrics[key].label}</option>
            ))}
          </select>
        </label>
      )}
    >
      {rankedBranches.length === 0 ? (
        <p className="p-5 text-sm text-muted-foreground">Chưa có chi nhánh để so sánh.</p>
      ) : (
        <>
          <figure className="border-b px-5 py-5">
            <figcaption className="mb-4 text-sm font-semibold text-[#173b57]">
              {label}{rankedBranches.length > chartBranches.length ? " · 6 chi nhánh dẫn đầu" : ""}
            </figcaption>
            <ul className="space-y-3">
              {chartBranches.map((branch) => (
                <li key={branch.uuid} className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[minmax(8rem,1fr)_minmax(0,2fr)_minmax(7rem,auto)]">
                  <span className="text-sm font-medium">{branch.name}</span>
                  <span className="h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                    <span className="block h-full rounded-full bg-primary"
                      style={{ width: `${max > 0 ? branch[metric] / max * 100 : 0}%` }} />
                  </span>
                  <span className="text-sm tabular-nums text-muted-foreground sm:text-right">
                    {formatter.format(branch[metric])}
                  </span>
                </li>
              ))}
            </ul>
          </figure>
          <PortalTable
            caption={`Hoạt động theo chi nhánh, sắp xếp theo ${label.toLocaleLowerCase("vi")}`}
            columns={["Chi nhánh", "Tài khoản", "Bác sĩ", "Bệnh nhân", "Lịch hẹn", "Doanh thu", "Giá trị tồn kho", "Giao dịch"]}
            rows={visibleBranches.map((branch) => [
              branch.name,
              number.format(branch.accountCount),
              number.format(branch.doctorCount),
              number.format(branch.patientCount),
              number.format(branch.appointmentCount),
              money.format(branch.revenue),
              money.format(branch.inventoryValue),
              number.format(branch.transactionCount),
            ])}
          />
          <PortalPagination
            page={safePage}
            pageSize={pageSize}
            pageSizeOptions={branchPageSizes}
            totalItems={rankedBranches.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            alwaysVisible
          />
        </>
      )}
    </PortalSection>
  );
}
