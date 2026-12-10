export type SystemReportFilters = {
  from: string;
  to: string;
  hospitalUuid?: string | null;
  medicalServiceUuid?: string | null;
  appointmentStatus?: string | null;
  prescriptionStatus?: string | null;
  groupBy: "day" | "month";
  search: string;
};

export type FilterOption = {
  uuid: string;
  name: string;
};

export type SystemReportFilterOptions = {
  hospitals: FilterOption[];
  medicalServices: FilterOption[];
};

export type SystemReportSummary = {
  totalRevenue: number;
  appointmentRevenue: number;
  prescriptionRevenue: number;
  unpaidAmount: number;
  expectedAppointmentTotal: number;
  paidAppointmentsCount: number;
  unpaidAppointmentsCount: number;

  totalPatients: number;
  newPatientsInPeriod: number;
  activePatientsInPeriod: number;

  totalAppointments: number;
  pendingAppointments: number;
  approvedAppointments: number;
  checkedInAppointments: number;
  inProgressAppointments: number;
  doneAppointments: number;
  cancelledAppointments: number;
  unconfirmedAppointments: number;
  completionRate: number;
  cancellationRate: number;

  totalInventoryItems: number;
  totalInventoryQuantity: number;
  totalInventoryValue: number;
  lowStockCount: number;
  outOfStockCount: number;
  importTicketsCount: number;
  confirmedImportValue: number;
  exportTicketsCount: number;
  confirmedExportValue: number;
  pendingTicketsCount: number;
  activeProvidersCount: number;
};

export type BranchReportRow = {
  hospitalUuid: string;
  hospitalName: string;
  status: string;
  appointmentCount: number;
  doneCount: number;
  cancelledCount: number;
  patientCount: number;
  appointmentRevenue: number;
  prescriptionRevenue: number;
  totalRevenue: number;
  inventorySkuCount: number;
  inventoryValue: number;
  lowOrOutStockCount: number;
  staffCount: number;
};

export type ServiceReportRow = {
  medicalServiceUuid: string;
  serviceName: string;
  unitPrice: number;
  usageCount: number;
  completedCount: number;
  inProgressCount: number;
  totalRevenue: number;
  hospitalCount: number;
  status: string;
};

export type TimeSeriesReportRow = {
  periodKey: string;
  periodLabel: string;
  appointmentCount: number;
  doneCount: number;
  cancelledCount: number;
  newPatientsCount: number;
  appointmentRevenue: number;
  prescriptionRevenue: number;
  totalRevenue: number;
  importValue: number;
  exportValue: number;
};

export type StatusCountRow = {
  status: string;
  label: string;
  count: number;
  amount: number;
  percentage: number;
};

export type SystemReportStatusBreakdown = {
  appointments: StatusCountRow[];
  prescriptions: StatusCountRow[];
  importTickets: StatusCountRow[];
  exportTickets: StatusCountRow[];
};

export type RoleReportRow = {
  roleUuid: string;
  roleName: string;
  scope: string;
  isDoctor: boolean;
  status: string;
  accountCount: number;
  permissionCount: number;
  actionCount: number;
  permissionsSummary: string;
};

export type SystemActivityLog = {
  timestamp: string;
  category: string;
  action: string;
  subject: string;
  hospitalName: string;
  status: string;
  detail: string;
};

export type SystemReportUsersAndRoles = {
  totalAccounts: number;
  activeAccounts: number;
  inactiveAccounts: number;
  deletedAccounts: number;
  patientAccounts: number;
  internalAccounts: number;
  totalRoles: number;
  activeRoles: number;
  totalPermissions: number;
  totalRolePermissionAssignments: number;
  roleBreakdown: RoleReportRow[];
  recentActivities: SystemActivityLog[];
};

export type SystemAuditErrorItem = {
  id: string;
  timestamp: string;
  category: "Audit" | "ApiError" | "PaymentError" | "SyncError";
  severity: "info" | "warning" | "error";
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  actor: string;
  hospitalName: string;
  message: string;
  source: string;
};

export type SystemReportAuditAndErrors = {
  totalAuditLogs: number;
  apiErrorsCount: number;
  paymentErrorsCount: number;
  syncErrorsCount: number;
  logs: SystemAuditErrorItem[];
};

export type SystemReportData = {
  filters: SystemReportFilters;
  filterOptions: SystemReportFilterOptions;
  summary: SystemReportSummary;
  byBranch: BranchReportRow[];
  byService: ServiceReportRow[];
  byTime: TimeSeriesReportRow[];
  byStatus: SystemReportStatusBreakdown;
  usersAndRoles: SystemReportUsersAndRoles;
  auditAndErrors: SystemReportAuditAndErrors;
  generatedAt: string;
};

export type SystemReportQuery = {
  from?: string;
  to?: string;
  hospitalUuid?: string;
  medicalServiceUuid?: string;
  appointmentStatus?: string;
  prescriptionStatus?: string;
  groupBy?: "day" | "month";
  q?: string;
};

