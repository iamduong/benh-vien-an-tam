"use client";

import { isAxiosError } from "axios";
import { AlertTriangle, CalendarDays, CircleDollarSign, DoorOpen, Package, RefreshCw, Stethoscope, UserRound, UsersRound } from "lucide-react";
import { useEffect, useState } from "react";

import { MetricCard, MetricGrid, PortalPageHeader, PortalSection, PortalTable, StatusPill } from "@/components/internal/portal-ui";
import { Button } from "@/components/ui/button";
import { branchOperationsService, type BranchOverview } from "@/lib/services/branch/BranchOperationsService";

const number = new Intl.NumberFormat("vi-VN");
const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });

export function BranchOverviewScreen() {
  const [overview, setOverview] = useState<BranchOverview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    branchOperationsService.getOverview(controller.signal)
      .then((data) => { if (!controller.signal.aborted) setOverview(data); })
      .catch((caught) => {
        if (controller.signal.aborted) return;
        setError(isAxiosError(caught) && caught.response?.status === 403
          ? "Tài khoản không có quyền xem dữ liệu chi nhánh."
          : "Không thể tải tổng quan chi nhánh.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request]);

  return (
    <div className="space-y-6">
      <PortalPageHeader eyebrow="Vận hành chi nhánh" title="Tổng quan chi nhánh"
        description={overview ? `Theo dõi hoạt động, nguồn lực và cảnh báo của ${overview.hospitalName}.` : "Theo dõi hoạt động vận hành trong chi nhánh của bạn."}
        actions={<Button variant="outline" onClick={() => { setError(""); setRequest((v) => v + 1); }} disabled={loading}><RefreshCw className="size-4" />Làm mới</Button>} />
      {loading && <p role="status" className="border bg-white p-6 text-sm text-muted-foreground">Đang tải dữ liệu tổng quan…</p>}
      {error && <p role="alert" className="border border-red-200 bg-red-50 p-6 text-sm text-red-700">{error}</p>}
      {overview && (
        <>
          <MetricGrid>
            <MetricCard label="Tổng lịch hẹn" value={number.format(overview.totalAppointments)} detail="Tất cả lịch thuộc chi nhánh" icon={<CalendarDays className="size-5" />} />
            <MetricCard label="Bệnh nhân" value={number.format(overview.patientCount)} detail="Bệnh nhân có lịch trong dữ liệu" icon={<UserRound className="size-5" />} tone="cyan" />
            <MetricCard label="Ca hoàn thành" value={number.format(overview.completedAppointments)} detail={`Check-in: ${number.format(overview.checkedInAppointments)}`} icon={<Stethoscope className="size-5" />} tone="green" />
            <MetricCard label="Ca bị hủy" value={number.format(overview.cancelledAppointments)} detail="Trạng thái lịch hẹn đã hủy" icon={<AlertTriangle className="size-5" />} tone="red" />
            <MetricCard label="Doanh thu" value={money.format(overview.revenue)} detail="Lịch hẹn và đơn thuốc đã thu" icon={<CircleDollarSign className="size-5" />} tone="green" />
            <MetricCard label="Nhân sự" value={number.format(overview.activeStaffCount)} detail={`${number.format(overview.doctorCount)} bác sĩ`} icon={<UsersRound className="size-5" />} />
            <MetricCard label="Phòng khám" value={number.format(overview.rooms.available + overview.rooms.occupied + overview.rooms.maintenance + overview.rooms.disabled)} detail={`${number.format(overview.rooms.available)} đang sẵn sàng`} icon={<DoorOpen className="size-5" />} />
            <MetricCard label="Kho thuốc" value={money.format(overview.inventory.inventoryValue)} detail={`${number.format(overview.inventory.lowStockCount)} sắp hết · ${number.format(overview.inventory.outOfStockCount)} hết hàng`} icon={<Package className="size-5" />} tone="amber" />
          </MetricGrid>

          {overview.warnings.length > 0 && (
            <PortalSection title="Cảnh báo cần xử lý" description="Các vấn đề được phát hiện từ dữ liệu vận hành hiện tại.">
              <ul className="divide-y">
                {overview.warnings.map((warning, index) => (
                  <li key={`${warning.type}-${index}`} className="flex items-center justify-between gap-4 px-5 py-4">
                    <span className="text-sm">{warning.message}</span>
                    <StatusPill tone={warning.severity === "high" ? "red" : warning.severity === "medium" ? "amber" : "blue"}>{warning.severity === "high" ? "Ưu tiên cao" : warning.severity === "medium" ? "Cần xử lý" : "Theo dõi"}</StatusPill>
                  </li>
                ))}
              </ul>
            </PortalSection>
          )}

          <div className="grid gap-6 xl:grid-cols-2">
            <PortalSection title="Dịch vụ được sử dụng nhiều" description="Top dịch vụ theo số lượt sử dụng.">
              <PortalTable caption="Dịch vụ sử dụng nhiều" columns={["Dịch vụ", "Lượt sử dụng", "Doanh thu"]}
                rows={overview.topServices.map((item) => [item.name, number.format(item.usageCount), money.format(item.revenue)])} />
            </PortalSection>
            <PortalSection title="Hiệu suất bác sĩ" description="Tỷ lệ hoàn thành trên tổng lịch được giao.">
              <PortalTable caption="Hiệu suất bác sĩ" columns={["Bác sĩ", "Lịch", "Hoàn thành", "Tỷ lệ"]}
                rows={overview.doctorPerformance.map((item) => [item.name, number.format(item.totalAppointments), number.format(item.completedAppointments), `${item.completionRate.toFixed(1)}%`])} />
            </PortalSection>
          </div>

          <PortalSection title="Tình hình phòng khám và kho thuốc" description="Nguồn lực hiện tại trong phạm vi chi nhánh.">
            <PortalTable caption="Nguồn lực chi nhánh" columns={["Nguồn lực", "Sẵn sàng", "Đang sử dụng", "Bảo trì", "Ngừng hoạt động"]}
              rows={[
                ["Phòng khám", number.format(overview.rooms.available), number.format(overview.rooms.occupied), number.format(overview.rooms.maintenance), number.format(overview.rooms.disabled)],
                ["Kho thuốc", number.format(overview.inventory.medicineCount), `${number.format(overview.inventory.lowStockCount)} sắp hết`, `${number.format(overview.inventory.outOfStockCount)} hết hàng`, money.format(overview.inventory.inventoryValue)],
              ]} />
          </PortalSection>
        </>
      )}
    </div>
  );
}
