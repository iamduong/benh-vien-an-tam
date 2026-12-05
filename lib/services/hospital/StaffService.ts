import { httpClient } from "@/lib/http/client";
import type { ApiResponse, PaginatedData } from "@/lib/http/response";
import { BaseStatus, type Gender, type Guid } from "@/types/models";

export type HospitalStaffMember = {
  accountUuid: Guid;
  doctorUuid: Guid | null;
  avatar: string | null;
  DisplayName: string;
  hasStaffNameProfile: boolean;
  email: string | null;
  gender: Gender | null;
  birthdate: string | null;
  phone: string;
  roleUuid: Guid;
  RoleName: string;
  departmentUuid: Guid | null;
  DepartmentName: string | null;
  specialty: string | null;
  slug: string | null;
  introduction: string | null;
  expertise: string | null;
  workplace: string | null;
  isFeatured: boolean;
  medicalCode: string | null;
  status: BaseStatus;
  createdAt: Date;
  updatedAt: Date;
};

export type HospitalStaffQuery = {
  search?: string;
  roleUuid?: Guid;
  status?: BaseStatus;
  page?: number;
  pageSize?: number;
};

export type HospitalStaffRole = { uuid: Guid; name: string; isDoctor: boolean };

export type HospitalStaffDetails = {
  phone: string;
  roleUuid: Guid;
  name?: string;
  specialty?: string;
  departmentUuid?: Guid;
  email?: string;
  gender?: Gender;
  birthdate?: string;
  avatar?: string;
  slug?: string;
  introduction?: string;
  expertise?: string;
  workplace?: string;
  medicalCode?: string;
  isFeatured?: boolean;
};

export type CreateHospitalStaffRequest = HospitalStaffDetails & { password: string };

type StaffPage = PaginatedData<HospitalStaffMember> & {
  canUpdate: boolean;
  canCreate: boolean;
  roles: HospitalStaffRole[];
};

export type HospitalStaffStatusResult = {
  accountUuid: Guid;
  status: BaseStatus;
  updatedAt: Date;
};

type StaffApiDto = {
  accountUuid: Guid;
  doctorUuid: Guid | null;
  avatar: string | null;
  displayName: string;
  hasStaffNameProfile: boolean;
  email: string | null;
  gender: Gender | null;
  birthdate: string | null;
  phone: string;
  roleUuid: Guid;
  roleName: string;
  departmentUuid: Guid | null;
  departmentName: string | null;
  specialty: string | null;
  slug: string | null;
  introduction: string | null;
  expertise: string | null;
  workplace: string | null;
  isFeatured: boolean;
  medicalCode: string | null;
  status: BaseStatus;
  createdAt: string;
  updatedAt: string;
};

type StaffListApiResponse = {
  message: string;
  data: StaffApiDto[];
  canUpdate: boolean;
  canCreate: boolean;
  roles: HospitalStaffRole[];
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
  };
};

type StaffApiResponse = {
  message: string;
  data: StaffApiDto;
};

type StaffStatusApiResponse = {
  message: string;
  data: {
    accountUuid: Guid;
    status: BaseStatus;
    updatedAt: string;
  };
};

export class StaffService {
  async getAll(
    hospitalUuid: Guid,
    query: HospitalStaffQuery = {},
    signal?: AbortSignal,
  ): Promise<ApiResponse<StaffPage>> {
    const response = await httpClient.get<StaffListApiResponse>(
      `/hospitals/${encodeURIComponent(hospitalUuid)}/staff`,
      { params: query, signal },
    );
    return {
      message: response.data.message,
      data: {
        Items: response.data.data.map(toStaffMember),
        Page: response.data.pagination.page,
        PageSize: response.data.pagination.pageSize,
        TotalItems: response.data.pagination.totalCount,
        TotalPages: response.data.pagination.totalPages,
        canUpdate: response.data.canUpdate === true,
        canCreate: response.data.canCreate === true,
        roles: response.data.roles,
      },
    };
  }

  async create(
    hospitalUuid: Guid,
    request: CreateHospitalStaffRequest,
  ): Promise<ApiResponse<HospitalStaffMember>> {
    const response = await httpClient.post<StaffApiResponse>(
      `/hospitals/${encodeURIComponent(hospitalUuid)}/staff`,
      request,
    );
    return {
      message: response.data.message,
      data: toStaffMember(response.data.data),
    };
  }

  async updateStatus(
    hospitalUuid: Guid,
    accountUuid: Guid,
    status: BaseStatus,
  ): Promise<ApiResponse<HospitalStaffStatusResult>> {
    const response = await httpClient.put<StaffStatusApiResponse>(
      `/hospitals/${encodeURIComponent(hospitalUuid)}/staff/${encodeURIComponent(accountUuid)}/status`,
      { status },
    );
    return {
      message: response.data.message,
      data: {
        accountUuid: response.data.data.accountUuid,
        status: response.data.data.status,
        updatedAt: new Date(response.data.data.updatedAt),
      },
    };
  }

  async update(hospitalUuid: Guid, accountUuid: Guid, request: HospitalStaffDetails) {
    const { data } = await httpClient.put<StaffApiResponse>(
      `/hospitals/${encodeURIComponent(hospitalUuid)}/staff/${encodeURIComponent(accountUuid)}`,
      request,
    );
    return toStaffMember(data.data);
  }

  async resetPassword(hospitalUuid: Guid, accountUuid: Guid, password: string) {
    const { data } = await httpClient.put<ApiResponse<{ updatedAt: string }>>(
      `/hospitals/${encodeURIComponent(hospitalUuid)}/staff/${encodeURIComponent(accountUuid)}/password`,
      { password },
    );
    return new Date(data.data.updatedAt);
  }

  async updateDoctorDepartment(
    hospitalUuid: Guid,
    accountUuid: Guid,
    departmentUuid: Guid,
  ): Promise<ApiResponse<HospitalStaffMember>> {
    const { data } = await httpClient.put<StaffApiResponse>(
      `/hospitals/${encodeURIComponent(hospitalUuid)}/staff/${encodeURIComponent(accountUuid)}/department`,
      { departmentUuid },
    );
    return { message: data.message, data: toStaffMember(data.data) };
  }
}

function toStaffMember(staff: StaffApiDto): HospitalStaffMember {
  return {
    accountUuid: staff.accountUuid,
    doctorUuid: staff.doctorUuid,
    avatar: staff.avatar,
    DisplayName: staff.displayName,
    hasStaffNameProfile: staff.hasStaffNameProfile === true,
    email: staff.email,
    gender: staff.gender,
    birthdate: staff.birthdate,
    phone: staff.phone,
    roleUuid: staff.roleUuid,
    RoleName: staff.roleName,
    departmentUuid: staff.departmentUuid,
    DepartmentName: staff.departmentName,
    specialty: staff.specialty,
    slug: staff.slug,
    introduction: staff.introduction,
    expertise: staff.expertise,
    workplace: staff.workplace,
    isFeatured: staff.isFeatured === true,
    medicalCode: staff.medicalCode,
    status: staff.status,
    createdAt: new Date(staff.createdAt),
    updatedAt: new Date(staff.updatedAt),
  };
}

export const staffService = new StaffService();
