import { ApiImplementationRequired } from "@/components/internal/portal-ui";
import { PermissionManagementScreen } from "@/components/internal/trang-tong/permission-screen";
import { SystemOverviewScreen } from "@/components/internal/trang-tong/system-overview-screen";
import { AccountsManagementScreen } from "@/components/internal/trang-tong/system-management/accounts-management-screen";
import {
  DepartmentsManagementScreen,
  HospitalsManagementScreen,
  MedicalServicesManagementScreen,
  MedicinesManagementScreen,
} from "@/components/internal/trang-tong/system-management/catalog-management-screens";
import { SystemReportsScreen } from "@/components/internal/trang-tong/system-management/system-reports-screen";
import { TimeWorkingCatalogScreen } from "@/components/internal/trang-tong/working-hours-screens";
import { PaymentAuditScreen } from "@/components/internal/trang-tong/payment-audit-screen";

export function SystemScreens({ slug }: { slug: string }) {
  switch (slug) {
    case "tong-quan": return <SystemOverviewScreen />;
    case "co-so-y-te": return <HospitalsManagementScreen />;
    case "chuyen-khoa": return <DepartmentsManagementScreen />;
    case "dich-vu": return <MedicalServicesManagementScreen />;
    case "thuoc": return <MedicinesManagementScreen />;
    case "tai-khoan": return <AccountsManagementScreen />;
    case "bao-cao": return <SystemReportsScreen />;
    case "nhat-ky-thanh-toan": return <PaymentAuditScreen />;
    case "khung-gio-lam-viec": return <TimeWorkingCatalogScreen />;
    case "phan-quyen": return <PermissionManagementScreen />;
    default: return null;
  }
}

function SystemAuditScreen() {
  return (
    <ApiImplementationRequired
      title="Nhật ký hệ thống"
      description="Chưa có API cung cấp audit log hệ thống."
    />
  );
}
