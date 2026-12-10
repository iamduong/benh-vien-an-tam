"use client";

import { DoctorWorkingScreen } from "@/components/internal/trang-tong/working-hours-screens";
import { DoctorScheduleScreen } from "@/components/internal/trang-tong/clinical/doctor-schedule-screen";
import { DoctorPrescriptionsScreen } from "@/components/internal/trang-tong/clinical/doctor-prescriptions-screen";
import { DoctorDashboardScreen } from "@/components/internal/trang-tong/clinical/doctor-dashboard-screen";
import DoctorProfileScreen from "@/components/internal/trang-tong/clinical/doctor-profile-screen";

export function ClinicalScreens({ slug }: { slug: string }) {
  switch (slug) {
    case "tong-quan": return <DoctorDashboardScreen />;
    case "lich-kham": return <DoctorScheduleScreen />;
    case "ca-kham": return null;
    case "don-thuoc": return <DoctorPrescriptionsScreen />;
    case "ho-so-nghe-nghiep": return <DoctorProfileScreen />;
    case "gio-lam-viec-bac-si": return <DoctorWorkingScreen view="schedule" />;
    default: return null;
  }
}
