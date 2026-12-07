export type DoctorDashboardProfile = {
  uuid: string;
  name: string;
  specialty: string;
  departmentDisplay: string;
  hospitalName: string;
  workplace: string;
};

export type DoctorDashboardPeriod = {
  from: string;
  to: string;
};

export type DoctorDashboardCaseCounts = {
  total: number;
  waiting: number;
  pendingCount: number;
  approvedCount: number;
  checkedInCount: number;
  unconfirmedCount: number;
  inProgress: number;
  done: number;
  cancelled: number;
};

export type DoctorDashboardStatistics = {
  patientsReceived: number;
  totalReceivedCases: number;
  prescriptionsIssued: number;
  unpaidPrescriptions: number;
  paidPrescriptions: number;
  cancelledPrescriptions: number;
  servicesOrdered: number;
  completedServices: number;
  inProgressServices: number;
};

export type DoctorUpcomingCase = {
  uuid: string;
  patientName: string;
  medicalCode: string;
  patientPhone: string;
  appointmentAt: string;
  roomName: string;
  status: string;
  note: string;
  minutesUntilStart: number;
};

export type DoctorCaseAlert = {
  appointmentUuid: string;
  patientName: string;
  medicalCode: string;
  appointmentAt: string;
  roomName: string;
  status: string;
  alertType: "Delayed" | "MissingInfo" | "Both";
  severity: "high" | "medium";
  delayMinutes: number;
  missingFields: string[];
  message: string;
};

export type DoctorScheduleRow = {
  uuid: string;
  patientName: string;
  medicalCode: string;
  patientPhone: string;
  gender: string;
  appointmentAt: string;
  roomName: string;
  status: string;
  note: string;
  doctorNote: string;
  servicesCount: number;
  hasPrescription: boolean;
  alertType: string;
};

export type DoctorShiftItem = {
  roomName: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
};

export type DoctorDashboardData = {
  doctor: DoctorDashboardProfile;
  period: DoctorDashboardPeriod;
  caseCounts: DoctorDashboardCaseCounts;
  statistics: DoctorDashboardStatistics;
  upcomingCases: DoctorUpcomingCase[];
  alerts: DoctorCaseAlert[];
  schedule: DoctorScheduleRow[];
  todayShifts: DoctorShiftItem[];
};

export type DoctorDashboardQuery = {
  from?: string;
  to?: string;
  q?: string;
  status?: string;
};

