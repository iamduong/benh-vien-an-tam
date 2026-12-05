using System.Security.Claims;
using System.Text;
using api.Contract.Hospital;
using api.Lib;
using api.Model;
using api.Model.Enum;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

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
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var roles = await GetStaffRoles(cancellationToken);
        if (roles.Count == 0)
            return Ok(new
            {
                message = "Fetched successfully",
                data = Array.Empty<HospitalStaffResponse>(),
                canUpdate,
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

            return new HospitalStaffResponse
            {
                AccountUuid = account.Uuid,
                DoctorUuid = doctor?.Uuid,
                DisplayName = doctor?.Name ?? account.Phone,
                Phone = account.Phone,
                RoleUuid = role.Uuid,
                RoleName = role.Name,
                DepartmentUuid = departmentUuid,
                DepartmentName = departmentUuid.HasValue &&
                    departments.TryGetValue(departmentUuid.Value, out var department)
                        ? department.Name
                        : null,
                Specialty = doctor?.Specialty,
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

        var hospital = await dbContext.Hospitals
            .FirstOrDefaultAsync(item =>
                item.Uuid == hospitalUuid && item.DeletedAt == null,
                cancellationToken);
        if (hospital is null)
            return NotFound(new { message = "Hospital not found", error = "Resource does not exist" });

        var phone = request.Phone.Trim();
        if (await dbContext.Accounts.AnyAsync(account => account.Phone == phone, cancellationToken))
            return Conflict(new { message = "Phone number is already in use", error = "PHONE_ALREADY_EXISTS" });

        var roles = await GetStaffRoles(cancellationToken);
        if (!roles.TryGetValue(request.RoleUuid, out var selectedRole))
            return BadRequest(new { message = "Staff role is invalid", error = "INVALID_STAFF_ROLE" });

        Department? department = null;
        if (IsDoctorRole(selectedRole))
        {
            if (string.IsNullOrWhiteSpace(request.Name) ||
                request.Name.Trim().Length < 2 ||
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
        if (IsDoctorRole(selectedRole))
        {
            doctor = new DoctorProfile
            {
                Uuid = Guid.NewGuid(),
                AccountUuid = account.Uuid,
                Avatar = "/images/doctor-placeholder.svg",
                Slug = $"{ToSlug(request.Name!)}-{account.Uuid.ToString("N")[..8]}",
                Name = request.Name!.Trim(),
                Specialty = request.Specialty!.Trim(),
                DepartmentDisplay = department!.Name,
                Introduction = "Hồ sơ bác sĩ mới.",
                Expertise = request.Specialty.Trim(),
                Workplace = hospital.Name,
                HospitalUuid = hospitalUuid,
                CreatedAt = now,
                UpdatedAt = now
            };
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

        await dbContext.SaveChangesAsync(cancellationToken);

        var response = ToResponse(account, selectedRole, doctor, department);
        return StatusCode(StatusCodes.Status201Created,
            new { message = "Created successfully", data = response });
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
            return NotFound(new { message = "Staff account not found", error = "Resource does not exist" });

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

        return Ok(new { message = "Updated successfully", data = ToResponse(account, role, doctor, department) });
    }

    private Task<bool> CanManageStaff(Guid hospitalUuid, PermissionAction action, CancellationToken cancellationToken) =>
        CanManageStaff(User, hospitalUuid, action, cancellationToken);

    internal Task<bool> CanManageStaff(
        ClaimsPrincipal user,
        Guid hospitalUuid,
        PermissionAction action,
        CancellationToken cancellationToken)
    {
        var accountUuid = user.GetAccountUuid();
        if (!accountUuid.HasValue)
            return Task.FromResult(false);

        return (
            from account in dbContext.Accounts
            join role in dbContext.Roles on account.RoleUuid equals (Guid?)role.Uuid
            join rolePermission in dbContext.RolePermissions on (Guid?)role.Uuid equals rolePermission.RoleUuid
            join permission in dbContext.Permissions on rolePermission.PermissionUuid equals (Guid?)permission.Uuid
            where account.Uuid == accountUuid.Value &&
                  account.HospitalUuid == hospitalUuid &&
                  account.Status == BaseStatus.Active &&
                  account.DeletedAt == null &&
                  role.Scope == AccessScope.Hospital &&
                  role.Status == BaseStatus.Active &&
                  role.DeletedAt == null &&
                  permission.Slug == StaffPermissionSlug &&
                  rolePermission.Action == action
            select account.Uuid).AnyAsync(cancellationToken);
    }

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
                role.Scope == AccessScope.Hospital)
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
        Department? department) =>
        new()
        {
            AccountUuid = account.Uuid,
            DoctorUuid = doctor?.Uuid,
            DisplayName = doctor?.Name ?? account.Phone,
            Phone = account.Phone,
            RoleUuid = role.Uuid,
            RoleName = role.Name,
            DepartmentUuid = department?.Uuid,
            DepartmentName = department?.Name,
            Specialty = doctor?.Specialty,
            Status = account.Status,
            CreatedAt = account.CreatedAt,
            UpdatedAt = account.UpdatedAt
        };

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
