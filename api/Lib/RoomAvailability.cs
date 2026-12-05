using api.Model.Enum;
using Microsoft.EntityFrameworkCore;

namespace api.Lib;

internal static class RoomAvailability
{
    internal static async Task<int> GetBookingCapacityAsync(
        DBContext dbContext,
        Guid? hospitalUuid,
        CancellationToken cancellationToken,
        int? configuredCapacity = null)
    {
        var counts = await dbContext.Rooms.AsNoTracking()
            .Where(room => room.HospitalUuid == hospitalUuid && room.DeletedAt == null &&
                (room.Status == RoomStatus.Available || room.Status == RoomStatus.Disabled))
            .GroupBy(room => room.Status)
            .Select(group => new { Status = group.Key, Total = group.Count() })
            .ToDictionaryAsync(count => count.Status, count => count.Total, cancellationToken);

        if (counts.TryGetValue(RoomStatus.Available, out var available)) return available;
        if (counts.ContainsKey(RoomStatus.Disabled)) return 0;

        var capacity = configuredCapacity ?? await dbContext.Hospitals.AsNoTracking()
            .Where(hospital => hospital.Uuid == hospitalUuid)
            .Select(hospital => hospital.NumberOfRoom)
            .FirstOrDefaultAsync(cancellationToken);
        return Math.Max(capacity, 1);
    }
}
