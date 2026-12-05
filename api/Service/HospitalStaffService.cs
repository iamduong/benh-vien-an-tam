using System.Security.Claims;
using System.Text;
using api.Contract.Hospital;
using api.Lib;
using api.Model;
using api.Model.Enum;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace api.Service;

[NonController]
public sealed class HospitalStaffService(
    DBContext dbContext,
    PasswordHasher passwordHasher) : ControllerBase
{
    private const string StaffPermissionSlug = "nhan-su";

    public async Task<IActionResult> GetStaff(
        Guid hospitalUuid,
        string? search = null,
        Guid? roleUuid = null,
        BaseStatus? status = null,
        int page = 1,
        int pageSize = 100,
        CancellationToken cancellationToken = default)
    {
        if (!await CanManageStaff(hospitalUuid, PermissionAction.Read, cancellationToken))
            return Forbid();

        var canUpdate = await CanManageStaff(hospitalUuid, PermissionAction.Update, cancellationToken);
        var canCreate = await CanManageStaff(hospitalUuid, PermissionAction.Create, cancellationToken);
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var roles = await GetStaffRoles(cancellationToken);
        var roleOptions = roles.Values.OrderBy(role => role.Name).Select(role => new { role.Uuid, role.Name, IsDoctor = IsDoctorRole(role) });
        if (roles.Count == 0)
            return Ok(new
            {
                message = "Fetched successfully",
                data = Array.Empty<HospitalStaffResponse>(),
                canUpdate,
                canCreate,
                roles = roleOptions,
                pagination = new { page, pageSize, totalCount = 0, totalPages = 0 }
            });

        var allowedRoleIds = roles.Keys.ToHashSet();
        var accounts = await dbContext.Accounts
            .AsNoTracking()
            .Where(account =>
                account.HospitalUuid == hospitalUuid &&
                account.DeletedAt == null &&
                account.RoleUuid.HasValue &&
                allowedRoleIds.Contains(account.RoleUuid.Value) &&
                (!status.HasValue || account.Status == status.Value))
            .OrderByDescending(account => account.CreatedAt)
            .ToListAsync(cancellationToken);

        var accountIds = accounts.Select(account => account.Uuid).ToArray();
        // Account administration already uses these profiles for non-doctor staff names.
        var staffProfiles = await dbContext.PatientProfiles.AsNoTracking()
            .Where(profile => profile.AccountUuid.HasValue && accountIds.Contains(profile.AccountUuid.Value))
            .ToDictionaryAsync(profile => profile.AccountUuid!.Value, cancellationToken);
        var doctors = await dbContext.DoctorProfiles
            .AsNoTracking()
            .Where(doctor =>
                doctor.HospitalUuid == hospitalUuid &&
                doctor.AccountUuid.HasValue &&
                accountIds.Contains(doctor.AccountUuid.Value) &&
                doctor.DeletedAt == null)
            .ToListAsync(cancellationToken);
        var doctorIds = doctors.Select(doctor => doctor.Uuid).ToArray();
        var doctorDepartments = await dbContext.DoctorDepartments
            .AsNoTracking()
            .Where(relation => doctorIds.Contains(relation.DoctorUuid))
            .OrderBy(relation => relation.Uuid)
            .ToListAsync(cancellationToken);
        var departmentsByDoctor = doctorDepartments.ToLookup(relation => relation.DoctorUuid);
        var departmentIds = doctorDepartments
            .Select(relation => relation.DepartmentUuid)
            .Distinct()
            .ToArray();
        var departments = await dbContext.Departments
            .AsNoTracking()
            .Where(department => departmentIds.Contains(department.Uuid))
            .ToDictionaryAsync(department => department.Uuid, cancellationToken);
        var doctorsByAccount = doctors
            .Where(doctor => doctor.AccountUuid.HasValue)
            .ToDictionary(doctor => doctor.AccountUuid!.Value);

        var items = accounts.Select(account =>
        {
            var doctor = doctorsByAccount.GetValueOrDefault(account.Uuid);
            var departmentUuid = doctor is null ? null : GetCurrentDoctorDepartment(
                doctor.DepartmentDisplay, departmentsByDoctor[doctor.Uuid], departments)?.DepartmentUuid;
            var role = roles[account.RoleUuid!.Value];
            var staffProfile = staffProfiles.GetValueOrDefault(account.Uuid);

            return new HospitalStaffResponse
            {
                AccountUuid = account.Uuid,
                DoctorUuid = doctor?.Uuid,
                Avatar = doctor?.Avatar ?? staffProfile?.Avatar,
                DisplayName = doctor?.Name ?? StaffDisplayName(staffProfile?.Name, account.Phone),
                HasStaffNameProfile = staffProfile is not null,
                Email = staffProfile?.Email,
                Gender = staffProfile?.Gender.ToString(),
                Birthdate = staffProfile is null ? null : DateOnly.FromDateTime(staffProfile.Birthdate),
                Phone = account.Phone,
                RoleUuid = role.Uuid,
                RoleName = role.Name,
                DepartmentUuid = departmentUuid,
                DepartmentName = departmentUuid.HasValue &&
                    departments.TryGetValue(departmentUuid.Value, out var department)
                        ? department.Name
                        : null,
                Specialty = doctor?.Specialty,
                Slug = doctor?.Slug,
                Introduction = doctor?.Introduction,
                Expertise = doctor?.Expertise,
                Workplace = doctor?.Workplace,
                IsFeatured = doctor?.IsFeatured ?? false,
                MedicalCode = staffProfile?.MedicalCode,
                Status = account.Status,
                CreatedAt = account.CreatedAt,
                UpdatedAt = account.UpdatedAt
            };
        })
        .Where(item =>
            (!roleUuid.HasValue || item.RoleUuid == roleUuid.Value) &&
            (string.IsNullOrWhiteSpace(search) ||
                item.DisplayName.Contains(search.Trim(), StringComparison.OrdinalIgnoreCase) ||
                item.Phone.Contains(search.Trim(), StringComparison.OrdinalIgnoreCase) ||
                item.RoleName.Contains(search.Trim(), StringComparison.OrdinalIgnoreCase) ||
                (item.DepartmentName?.Contains(search.Trim(), StringComparison.OrdinalIgnoreCase) ?? false)))
        .ToList();

        return Ok(new
        {
            message = "Fetched successfully",
            data = items.Skip((page - 1) * pageSize).Take(pageSize),
            canUpdate,
            canCreate,
            roles = roleOptions,
            pagination = new
            {
                page,
                pageSize,
                totalCount = items.Count,
                totalPages = (int)Math.Ceiling((double)items.Count / pageSize)
            }
        });
    }

    public async Task<IActionResult> CreateStaff(
        Guid hospitalUuid,
        CreateHospitalStaffRequest request,
        CancellationToken cancellationToken = default)
    {
        if (!await CanManageStaff(hospitalUuid, PermissionAction.Create, cancellationToken))
            return Forbid();

        if (Encoding.UTF8.GetByteCount(request.Password) > 72)
            return BadRequest(new { error = "INVALID_STAFF_PASSWORD" });

        var hospital = await dbContext.Hospitals
            .FirstOrDefaultAsync(item =>
                item.Uuid == hospitalUuid && item.DeletedAt == null,
                cancellationToken);
        if (hospital is null)
            return NotFound(new { message = "Hospital not found", error = "Resource does not exist" });

        var phone = NormalizePhone(request.Phone);
        if (await PhoneInUse(phone, null, cancellationToken))
            return PhoneConflict();

        var roles = await GetStaffRoles(cancellationToken);
        if (!roles.TryGetValue(request.RoleUuid, out var selectedRole))
            return BadRequest(new { message = "Staff role is invalid", error = "INVALID_STAFF_ROLE" });

        var name = request.Name?.Trim();
        Department? department = null;
        if (IsDoctorRole(selectedRole))
        {
            if (string.IsNullOrEmpty(name) || name.Length < 2 ||
                string.IsNullOrWhiteSpace(request.Specialty) ||
                request.Specialty.Trim().Length < 2 ||
                !request.DepartmentUuid.HasValue)
                return BadRequest(new { message = "Doctor name, specialty, and department are required", error = "DOCTOR_PROFILE_REQUIRED" });

            department = await FindAssignedDepartment(hospitalUuid, request.DepartmentUuid.Value, cancellationToken);
            if (department is null)
                return BadRequest(new { message = "Department is not assigned to this hospital", error = "DEPARTMENT_NOT_ASSIGNED" });
        }

        var now = DateTime.UtcNow;
        var account = new Account
        {
            Uuid = Guid.NewGuid(),
            Phone = phone,
            Password = passwordHasher.Hash(request.Password),
            RoleUuid = selectedRole.Uuid,
            Status = BaseStatus.Active,
            HospitalUuid = hospitalUuid,
            CreatedAt = now,
            UpdatedAt = now
        };

        DoctorProfile? doctor = null;
        PatientProfile? staffProfile = null;
        if (IsDoctorRole(selectedRole))
        {
            doctor = new DoctorProfile
            {
                Uuid = Guid.NewGuid(),
                AccountUuid = account.Uuid,
                Avatar = string.IsNullOrWhiteSpace(request.Avatar) ? "/images/doctor-placeholder.svg" : request.Avatar.Trim(),
                Slug = string.IsNullOrWhiteSpace(request.Slug) ? $"{ToSlug(name!)}-{account.Uuid.ToString("N")[..8]}" : request.Slug.Trim(),
                Name = name!,
                Specialty = request.Specialty!.Trim(),
                DepartmentDisplay = department!.Name,
                Introduction = string.IsNullOrWhiteSpace(request.Introduction) ? "Hồ sơ bác sĩ mới." : request.Introduction.Trim(),
                Expertise = string.IsNullOrWhiteSpace(request.Expertise) ? request.Specialty.Trim() : request.Expertise.Trim(),
                Workplace = string.IsNullOrWhiteSpace(request.Workplace) ? hospital.Name : request.Workplace.Trim(),
                IsFeatured = request.IsFeatured ?? false,
                HospitalUuid = hospitalUuid,
                CreatedAt = now,
                UpdatedAt = now
            };
        }
        else
        {
            var error = await ValidateStaffProfile(request, null, cancellationToken);
            if (error is not null) return error;
            staffProfile = new PatientProfile
            {
                Uuid = Guid.NewGuid(),
                AccountUuid = account.Uuid,
                Avatar = request.Avatar?.Trim() ?? string.Empty,
                MedicalCode = request.MedicalCode?.Trim() ?? string.Empty
            };
            ApplyBasicProfile(account, staffProfile, request);
            dbContext.PatientProfiles.Add(staffProfile);
        }

        dbContext.Accounts.Add(account);
        if (doctor is not null)
        {
            dbContext.DoctorProfiles.Add(doctor);
            dbContext.DoctorDepartments.Add(new DoctorDepartment
            {
                Uuid = Guid.NewGuid(),
                DoctorUuid = doctor.Uuid,
                DepartmentUuid = department!.Uuid
            });
        }

        var saveError = await SaveStaff(cancellationToken);
        if (saveError is not null) return saveError;

        var response = ToResponse(account, selectedRole, doctor, department, staffProfile);
        return StatusCode(StatusCodes.Status201Created,
            new { message = "Created successfully", data = response });
    }

    public async Task<IActionResult> UpdateStaff(Guid hospitalUuid, Guid accountUuid, UpdateHospitalStaffRequest request,
        CancellationToken cancellationToken)
    {
        if (!await CanManageStaff(hospitalUuid, PermissionAction.Update, cancellationToken)) return Forbid();

        var account = await FindStaffAccount(hospitalUuid, accountUuid, cancellationToken);
        if (account is null) return StaffNotFound();

        var roles = await GetStaffRoles(cancellationToken);
        if (!roles.TryGetValue(request.RoleUuid, out var role))
            return BadRequest(new { error = "INVALID_STAFF_ROLE" });

        var doctorRole = IsDoctorRole(role);
        var staffProfile = await dbContext.PatientProfiles.SingleOrDefaultAsync(item => item.AccountUuid == accountUuid, cancellationToken);
        var name = request.Name?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length < 2)
            return BadRequest(new { error = "STAFF_NAME_REQUIRED" });
        if (!doctorRole)
        {
            var error = await ValidateStaffProfile(request, accountUuid, cancellationToken);
            if (error is not null) return error;
        }

        var phone = NormalizePhone(request.Phone);
        if (await PhoneInUse(phone, accountUuid, cancellationToken)) return PhoneConflict();

        var now = DateTime.UtcNow;
        var doctor = await dbContext.DoctorProfiles.SingleOrDefaultAsync(item => item.AccountUuid == accountUuid, cancellationToken);
        Department? department = null;
        if (doctorRole && (doctor is null || doctor.DeletedAt.HasValue || doctor.HospitalUuid != hospitalUuid))
        {
            var specialty = request.Specialty?.Trim();
            if (string.IsNullOrEmpty(specialty) || specialty.Length < 2 || request.DepartmentUuid is not Guid departmentUuid)
                return BadRequest(new { error = "DOCTOR_PROFILE_REQUIRED" });

            department = await FindAssignedDepartment(hospitalUuid, departmentUuid, cancellationToken);
            if (department is null) return BadRequest(new { error = "DEPARTMENT_NOT_ASSIGNED" });

            if (doctor is null)
            {
                doctor = new DoctorProfile
                {
                    Uuid = Guid.NewGuid(), AccountUuid = accountUuid, CreatedAt = now,
                    Avatar = string.IsNullOrWhiteSpace(request.Avatar) ? "/images/doctor-placeholder.svg" : request.Avatar.Trim(),
                    Slug = string.IsNullOrWhiteSpace(request.Slug) ? $"{ToSlug(name!)}-{accountUuid:N}" : request.Slug.Trim(),
                    Introduction = "Hồ sơ bác sĩ mới.", Expertise = specialty
                };
                dbContext.DoctorProfiles.Add(doctor);
            }
            doctor.Specialty = specialty;
            doctor.DepartmentDisplay = department.Name;
            doctor.Avatar = string.IsNullOrWhiteSpace(request.Avatar) ? doctor.Avatar : request.Avatar.Trim();
            doctor.Slug = string.IsNullOrWhiteSpace(request.Slug) ? doctor.Slug : request.Slug.Trim();
            doctor.Introduction = string.IsNullOrWhiteSpace(request.Introduction) ? doctor.Introduction : request.Introduction.Trim();
            doctor.Expertise = string.IsNullOrWhiteSpace(request.Expertise) ? doctor.Expertise : request.Expertise.Trim();
            doctor.Workplace = string.IsNullOrWhiteSpace(request.Workplace) ? doctor.Workplace : request.Workplace.Trim();
            doctor.IsFeatured = request.IsFeatured ?? doctor.IsFeatured;
            doctor.HospitalUuid = hospitalUuid;
            doctor.DeletedAt = null;
            doctor.Workplace = await dbContext.Hospitals.Where(item => item.Uuid == hospitalUuid)
                .Select(item => item.Name).SingleAsync(cancellationToken);
            if (!await dbContext.DoctorDepartments.AnyAsync(item => item.DoctorUuid == doctor.Uuid &&
                item.DepartmentUuid == departmentUuid, cancellationToken))
                dbContext.DoctorDepartments.Add(new DoctorDepartment
                {
                    Uuid = Guid.NewGuid(), DoctorUuid = doctor.Uuid, DepartmentUuid = departmentUuid
                });
        }
        else if (doctorRole && doctor is not null)
        {
            var links = await dbContext.DoctorDepartments.AsNoTracking()
                .Where(item => item.DoctorUuid == doctor.Uuid).OrderBy(item => item.Uuid).ToListAsync(cancellationToken);
            var ids = links.Select(item => item.DepartmentUuid).ToArray();
            var departments = await dbContext.Departments.AsNoTracking().Where(item => ids.Contains(item.Uuid))
                .ToDictionaryAsync(item => item.Uuid, cancellationToken);
            var current = GetCurrentDoctorDepartment(doctor.DepartmentDisplay, links, departments);
            if (current is not null) department = departments.GetValueOrDefault(current.DepartmentUuid);
        }
        else if (doctor is { DeletedAt: null })
        {
            if (await dbContext.Appointments.AnyAsync(item => item.DoctorUuid == doctor.Uuid &&
                item.DeletedAt == null && (item.Status == AppointmentStatus.Pending ||
                item.Status == AppointmentStatus.Approved || item.Status == AppointmentStatus.CheckedIn ||
                item.Status == AppointmentStatus.InProgress), cancellationToken))
                return Conflict(new { error = "DOCTOR_HAS_OPEN_APPOINTMENTS" });

            doctor.DeletedAt = now;
            doctor.UpdatedAt = now;
        }

        if (doctorRole && doctor is not null)
        {
            doctor.Name = name!;
            doctor.Avatar = string.IsNullOrWhiteSpace(request.Avatar) ? doctor.Avatar : request.Avatar.Trim();
            doctor.Slug = string.IsNullOrWhiteSpace(request.Slug) ? doctor.Slug : request.Slug.Trim();
            doctor.Introduction = string.IsNullOrWhiteSpace(request.Introduction) ? doctor.Introduction : request.Introduction.Trim();
            doctor.Expertise = string.IsNullOrWhiteSpace(request.Expertise) ? doctor.Expertise : request.Expertise.Trim();
            doctor.Workplace = string.IsNullOrWhiteSpace(request.Workplace) ? doctor.Workplace : request.Workplace.Trim();
            doctor.IsFeatured = request.IsFeatured ?? doctor.IsFeatured;
            doctor.UpdatedAt = now;
        }
        else
        {
            if (staffProfile is null)
            {
                staffProfile = new PatientProfile { Uuid = Guid.NewGuid(), AccountUuid = accountUuid };
                dbContext.PatientProfiles.Add(staffProfile);
            }
            ApplyBasicProfile(account, staffProfile, request);
        }

        account.Phone = phone;
        account.RoleUuid = role.Uuid;
        account.UpdatedAt = now;
        var saveError = await SaveStaff(cancellationToken);
        if (saveError is not null) return saveError;

        return Ok(new { message = "Updated successfully", data = ToResponse(account, role, doctorRole ? doctor : null, department, staffProfile) });
    }

    public async Task<IActionResult> ResetPassword(Guid hospitalUuid, Guid accountUuid, ResetHospitalStaffPasswordRequest request,
        CancellationToken cancellationToken)
    {
        if (!await CanManageStaff(hospitalUuid, PermissionAction.Update, cancellationToken)) return Forbid();
        if (Encoding.UTF8.GetByteCount(request.Password) > 72)
            return BadRequest(new { error = "INVALID_STAFF_PASSWORD" });

        var account = await FindStaffAccount(hospitalUuid, accountUuid, cancellationToken);
        if (account is null) return StaffNotFound();

        account.Password = passwordHasher.Hash(request.Password);
        account.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Password reset successfully", data = new { accountUuid, updatedAt = account.UpdatedAt } });
    }

    public async Task<IActionResult> UpdateStatus(
        Guid hospitalUuid,
        Guid accountUuid,
        UpdateHospitalStaffStatusRequest request,
        CancellationToken cancellationToken = default)
    {
        if (!await CanManageStaff(hospitalUuid, PermissionAction.Update, cancellationToken))
            return Forbid();

        if (!Enum.IsDefined(request.Status))
            return BadRequest(new { message = "Account status is invalid" });

        var account = await FindStaffAccount(hospitalUuid, accountUuid, cancellationToken);
        if (account is null)
            return StaffNotFound();

        account.Status = request.Status;
        account.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { message = "Updated successfully", data = new { accountUuid, status = account.Status, updatedAt = account.UpdatedAt } });
    }

    public async Task<IActionResult> UpdateDoctorDepartment(
        Guid hospitalUuid,
        Guid accountUuid,
        UpdateHospitalStaffDepartmentRequest request,
        CancellationToken cancellationToken)
    {
        if (!await CanManageStaff(hospitalUuid, PermissionAction.Update, cancellationToken))
            return Forbid();

        var account = await FindStaffAccount(hospitalUuid, accountUuid, cancellationToken);
        var role = account?.RoleUuid is Guid roleUuid
            ? await dbContext.Roles.FindAsync([roleUuid], cancellationToken)
            : null;
        var doctor = await dbContext.DoctorProfiles.AsNoTracking().SingleOrDefaultAsync(item =>
            item.AccountUuid == accountUuid && item.HospitalUuid == hospitalUuid && item.DeletedAt == null,
            cancellationToken);
        if (account is null || role is null || !IsDoctorRole(role) || doctor is null)
            return NotFound(new { message = "Doctor not found in this hospital", error = "DOCTOR_NOT_FOUND" });

        var department = await FindAssignedDepartment(hospitalUuid, request.DepartmentUuid, cancellationToken);
        if (department is null)
            return BadRequest(new { message = "Department is not assigned to this hospital", error = "DEPARTMENT_NOT_ASSIGNED" });

        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
        var updatedAt = DateTime.UtcNow;
        // Update the profile before its links so concurrent changes serialize on the profile row.
        var updated = await dbContext.DoctorProfiles
            .Where(item => item.Uuid == doctor.Uuid && item.HospitalUuid == hospitalUuid &&
                item.DeletedAt == null && item.UpdatedAt == doctor.UpdatedAt &&
                item.DepartmentDisplay == doctor.DepartmentDisplay)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(item => item.DepartmentDisplay, department.Name)
                .SetProperty(item => item.UpdatedAt, updatedAt), cancellationToken);
        if (updated == 0)
            return Conflict(new { message = "Doctor profile has changed", error = "DOCTOR_PROFILE_CHANGED" });

        var links = await dbContext.DoctorDepartments.Where(item => item.DoctorUuid == doctor.Uuid)
            .OrderBy(item => item.Uuid).ToListAsync(cancellationToken);
        var departmentIds = links.Select(item => item.DepartmentUuid).ToArray();
        var departments = await dbContext.Departments.Where(item => departmentIds.Contains(item.Uuid))
            .ToDictionaryAsync(item => item.Uuid, cancellationToken);
        var current = GetCurrentDoctorDepartment(doctor.DepartmentDisplay, links, departments);
        var target = links.FirstOrDefault(item => item.DepartmentUuid == department.Uuid);

        if (target is null)
        {
            if (current is null)
                dbContext.DoctorDepartments.Add(new DoctorDepartment
                {
                    Uuid = Guid.NewGuid(),
                    DoctorUuid = doctor.Uuid,
                    DepartmentUuid = department.Uuid
                });
            else
                current.DepartmentUuid = department.Uuid;
        }
        else if (current is not null && current.Uuid != target.Uuid)
        {
            dbContext.DoctorDepartments.Remove(current);
        }

        account.UpdatedAt = updatedAt;
        await dbContext.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        var staffProfile = await dbContext.PatientProfiles.AsNoTracking()
            .SingleOrDefaultAsync(item => item.AccountUuid == accountUuid, cancellationToken);
        return Ok(new { message = "Updated successfully", data = ToResponse(account, role, doctor, department, staffProfile) });
    }

    private Task<bool> CanManageStaff(Guid hospitalUuid, PermissionAction action, CancellationToken cancellationToken) =>
        CanManageStaff(User, hospitalUuid, action, cancellationToken);

    internal Task<bool> CanManageStaff(
        ClaimsPrincipal user,
        Guid hospitalUuid,
        PermissionAction action,
        CancellationToken cancellationToken) =>
        dbContext.HasBranchPermission(user, hospitalUuid, action, cancellationToken, StaffPermissionSlug);

    internal Task<Department?> FindAssignedDepartment(Guid hospitalUuid, Guid departmentUuid, CancellationToken cancellationToken) =>
        dbContext.Departments.FirstOrDefaultAsync(item =>
            item.Uuid == departmentUuid && item.Status == BaseStatus.Active && item.DeletedAt == null &&
            dbContext.HospitalDepartments.Any(assignment =>
                assignment.HospitalUuid == hospitalUuid && assignment.DepartmentUuid == item.Uuid), cancellationToken);

    private static DoctorDepartment? GetCurrentDoctorDepartment(
        string departmentDisplay,
        IEnumerable<DoctorDepartment> links,
        IReadOnlyDictionary<Guid, Department> departments) =>
        links.FirstOrDefault(item => departments.GetValueOrDefault(item.DepartmentUuid)?.Name == departmentDisplay)
        ?? links.FirstOrDefault();

    private async Task<Account?> FindStaffAccount(
        Guid hospitalUuid,
        Guid accountUuid,
        CancellationToken cancellationToken)
    {
        var roleIds = (await GetStaffRoles(cancellationToken)).Keys.ToArray();
        return await dbContext.Accounts
            .Where(account =>
                account.Uuid == accountUuid &&
                account.HospitalUuid == hospitalUuid &&
                account.DeletedAt == null &&
                account.RoleUuid.HasValue &&
                roleIds.Contains(account.RoleUuid.Value))
            .FirstOrDefaultAsync(cancellationToken);
    }

    private async Task<Dictionary<Guid, Role>> GetStaffRoles(
        CancellationToken cancellationToken)
    {
        var roles = await dbContext.Roles
            .Where(role => role.DeletedAt == null &&
                role.Status == BaseStatus.Active &&
                role.Scope == AccessScope.Hospital &&
                !(from grant in dbContext.RolePermissions
                  join permission in dbContext.Permissions on grant.PermissionUuid equals (Guid?)permission.Uuid
                  where grant.RoleUuid == role.Uuid &&
                        permission.Description != "Khám chữa bệnh" &&
                        permission.Description != "Tiếp nhận và điều phối" &&
                        permission.Description != "Kho thuốc"
                  select grant.Uuid).Any())
            .ToListAsync(cancellationToken);
        return roles
            .Where(IsSupportedStaffRole)
            .ToDictionary(role => role.Uuid);
    }

    private static bool IsSupportedStaffRole(Role role)
    {
        var normalized = role.Name.Trim().ToLowerInvariant();
        return IsDoctorRole(role) ||
            normalized.Contains("warehouse") ||
            normalized.Contains("kho") ||
            normalized.Contains("staff") ||
            normalized.Contains("reception") ||
            normalized.Contains("lễ tân") ||
            normalized.Contains("tiếp nhận");
    }

    private static bool IsDoctorRole(Role role) =>
        role.IsDoctor ||
        role.Name.Trim().Contains("doctor", StringComparison.OrdinalIgnoreCase) ||
        role.Name.Trim().Contains("bác sĩ", StringComparison.OrdinalIgnoreCase);

    private static HospitalStaffResponse ToResponse(
        Account account,
        Role role,
        DoctorProfile? doctor,
        Department? department,
        PatientProfile? staffProfile = null) =>
        new()
        {
            AccountUuid = account.Uuid,
            DoctorUuid = doctor?.Uuid,
            Avatar = doctor?.Avatar ?? staffProfile?.Avatar,
            DisplayName = doctor?.Name ?? StaffDisplayName(staffProfile?.Name, account.Phone),
            HasStaffNameProfile = staffProfile is not null,
            Email = staffProfile?.Email,
            Gender = staffProfile?.Gender.ToString(),
            Birthdate = staffProfile is null ? null : DateOnly.FromDateTime(staffProfile.Birthdate),
            Phone = account.Phone,
            RoleUuid = role.Uuid,
            RoleName = role.Name,
            DepartmentUuid = department?.Uuid,
            DepartmentName = department?.Name,
            Specialty = doctor?.Specialty,
            Slug = doctor?.Slug,
            Introduction = doctor?.Introduction,
            Expertise = doctor?.Expertise,
            Workplace = doctor?.Workplace,
            IsFeatured = doctor?.IsFeatured ?? false,
            MedicalCode = staffProfile?.MedicalCode,
            Status = account.Status,
            CreatedAt = account.CreatedAt,
            UpdatedAt = account.UpdatedAt
        };

    private static string StaffDisplayName(string? name, string phone) =>
        string.IsNullOrWhiteSpace(name) ? phone : name;

    private static string NormalizePhone(string phone) =>
        phone.StartsWith("+84", StringComparison.Ordinal) ? $"0{phone[3..]}" : phone;

    private Task<bool> PhoneInUse(string phone, Guid? exceptAccount, CancellationToken cancellationToken)
    {
        var international = $"+84{phone[1..]}";
        return dbContext.Accounts.AnyAsync(account => (account.Phone == phone || account.Phone == international) &&
            account.Uuid != exceptAccount, cancellationToken);
    }

    private async Task<IActionResult?> ValidateStaffProfile(UpdateHospitalStaffRequest request, Guid? accountUuid, CancellationToken cancellationToken)
    {
        if (request.Name?.Trim().Length is not >= 2 || string.IsNullOrWhiteSpace(request.Email) ||
            !request.Gender.HasValue || !request.Birthdate.HasValue || request.Birthdate.Value > DateOnly.FromDateTime(DateTime.UtcNow))
            return BadRequest(new { error = "STAFF_PROFILE_REQUIRED" });

        var email = request.Email.Trim().ToLowerInvariant();
        if (await dbContext.Accounts.AnyAsync(item => item.Uuid != accountUuid && item.Email == email, cancellationToken) ||
            await dbContext.PatientProfiles.AnyAsync(item => (accountUuid == null || item.AccountUuid != accountUuid) && item.Email == email, cancellationToken))
            return Conflict(new { error = "STAFF_EMAIL_EXISTS" });

        return null;
    }

    private static void ApplyBasicProfile(Account account, PatientProfile profile, UpdateHospitalStaffRequest request)
    {
        account.Email = request.Email!.Trim().ToLowerInvariant();
        profile.Avatar = request.Avatar?.Trim() ?? profile.Avatar;
        profile.Email = account.Email;
        profile.Name = request.Name!.Trim();
        profile.Gender = request.Gender!.Value;
        profile.Birthdate = request.Birthdate!.Value.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        profile.MedicalCode = request.MedicalCode?.Trim() ?? profile.MedicalCode;
    }

    private async Task<IActionResult?> SaveStaff(CancellationToken cancellationToken)
    {
        try
        {
            await dbContext.SaveChangesAsync(cancellationToken);
            return null;
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_Account_Phone" })
        {
            return PhoneConflict();
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_PatientProfile_Email" })
        {
            return Conflict(new { error = "STAFF_EMAIL_EXISTS" });
        }
    }

    private IActionResult PhoneConflict() => Conflict(new { error = "PHONE_ALREADY_EXISTS" });

    private IActionResult StaffNotFound() => NotFound(new { error = "STAFF_NOT_FOUND" });

    private static string ToSlug(string value)
    {
        var normalized = value
            .Replace("đ", "d", StringComparison.OrdinalIgnoreCase)
            .Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder(normalized.Length);
        foreach (var character in normalized)
        {
            if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(character) ==
                System.Globalization.UnicodeCategory.NonSpacingMark)
                continue;
            builder.Append(char.IsLetterOrDigit(character) ? char.ToLowerInvariant(character) : '-');
        }

        return string.Join('-', builder.ToString().Split('-', StringSplitOptions.RemoveEmptyEntries));
    }
}
