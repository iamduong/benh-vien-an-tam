using System.Text.Json;
using api.Lib;
using api.Lib.Setting;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.Options;
using Microsoft.EntityFrameworkCore;

namespace api.Service;

public sealed class ChatbotKnowledgeService(
    DBContext dbContext,
    IDistributedCache cache,
    IOptions<RedisSetting> options)
{
    private readonly string _keyPrefix = options.Value.InstanceName + "chatbot:";
    private static readonly DistributedCacheEntryOptions CacheOptions = new()
    {
        AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(30)
    };

    public async Task<string> GetPublicKnowledgeAsync(CancellationToken cancellationToken)
    {
        var cacheKey = _keyPrefix + "public-knowledge";
        try
        {
            var cached = await cache.GetStringAsync(cacheKey, cancellationToken);
            if (!string.IsNullOrWhiteSpace(cached))
            {
                return cached;
            }
        }
        catch
        {
            // Redis is an optimization; chatbot can fall back to PostgreSQL.
        }

        var departments = await dbContext.Departments
            .AsNoTracking()
            .Where(item => item.Status == Model.Enum.BaseStatus.Active && item.DeletedAt == null)
            .Select(item => new { item.Uuid, item.Name, item.Slug, item.Description })
            .ToListAsync(cancellationToken);
        var hospitals = await dbContext.Hospitals
            .AsNoTracking()
            .Where(item => item.Status == Model.Enum.BaseStatus.Active && item.DeletedAt == null)
            .Select(item => new { item.Uuid, item.Name, item.Slug, item.Address, item.Description, item.WorkingHour })
            .ToListAsync(cancellationToken);
        var doctors = await dbContext.DoctorProfiles
            .AsNoTracking()
            .Where(item => item.DeletedAt == null)
            .Where(item => !item.AccountUuid.HasValue || dbContext.Accounts.Any(account =>
                account.Uuid == item.AccountUuid.Value &&
                account.Status == Model.Enum.BaseStatus.Active &&
                account.DeletedAt == null))
            .Select(item => new
            {
                item.Uuid,
                item.Name,
                item.Slug,
                item.Specialty,
                item.DepartmentDisplay,
                item.Workplace,
                item.Introduction,
                item.HospitalUuid
            })
            .ToListAsync(cancellationToken);
        var services = await dbContext.MedicalServices
            .AsNoTracking()
            .Where(item => item.Status == Model.Enum.BaseStatus.Active && item.DeletedAt == null)
            .Select(item => new
            {
                item.Uuid,
                item.Name,
                item.Slug,
                item.Price,
                item.Description,
                item.DetailService,
                item.IsInsured,
                item.InsuranceCap
            })
            .ToListAsync(cancellationToken);

        var knowledge = JsonSerializer.Serialize(new
        {
            departments,
            hospitals,
            doctors,
            medicalServices = services
        });

        try
        {
            await cache.SetStringAsync(cacheKey, knowledge, CacheOptions, cancellationToken);
        }
        catch
        {
            // Redis is optional for local development.
        }

        return knowledge;
    }
}
