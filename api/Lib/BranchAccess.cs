using System.Security.Claims;
using api.Model.Enum;
using Microsoft.EntityFrameworkCore;

namespace api.Lib;

internal static class BranchAccess
{
    internal static Task<bool> HasBranchPermission(this DBContext db, ClaimsPrincipal user, Guid? hospitalUuid,
        PermissionAction action, CancellationToken cancellationToken, params string[] slugs)
    {
        if (hospitalUuid is null || user.GetAccountUuid() is not Guid accountUuid) return Task.FromResult(false);

        return (from account in db.Accounts
                join role in db.Roles on account.RoleUuid equals (Guid?)role.Uuid
                join grant in db.RolePermissions on (Guid?)role.Uuid equals grant.RoleUuid
                join permission in db.Permissions on grant.PermissionUuid equals (Guid?)permission.Uuid
                where account.Uuid == accountUuid && account.HospitalUuid == hospitalUuid &&
                    account.Status == BaseStatus.Active && account.DeletedAt == null &&
                    role.Scope == AccessScope.Hospital && role.Status == BaseStatus.Active && role.DeletedAt == null &&
                    grant.Action == action && slugs.Contains(permission.Slug)
                 select account.Uuid).AnyAsync(cancellationToken);
    }

    internal static Task<bool> HasSystemPermission(this DBContext db, ClaimsPrincipal user,
        PermissionAction action, CancellationToken cancellationToken, params string[] slugs)
    {
        if (user.GetAccountUuid() is not Guid accountUuid) return Task.FromResult(false);

        return (from account in db.Accounts
                join role in db.Roles on account.RoleUuid equals (Guid?)role.Uuid
                join grant in db.RolePermissions on (Guid?)role.Uuid equals grant.RoleUuid
                join permission in db.Permissions on grant.PermissionUuid equals (Guid?)permission.Uuid
                where account.Uuid == accountUuid &&
                    account.Status == BaseStatus.Active &&
                    account.DeletedAt == null &&
                    role.Scope == AccessScope.System &&
                    role.Status == BaseStatus.Active &&
                    role.DeletedAt == null &&
                    grant.Action == action &&
                    slugs.Contains(permission.Slug)
                select account.Uuid).AnyAsync(cancellationToken);
    }

    internal static IQueryable<api.Model.PatientProfile> PatientAccounts(this DBContext db) =>
        db.PatientProfiles.Where(profile => db.Accounts.Any(account => account.Uuid == profile.AccountUuid &&
            account.RoleUuid == null && account.Status == BaseStatus.Active && account.DeletedAt == null));
}
