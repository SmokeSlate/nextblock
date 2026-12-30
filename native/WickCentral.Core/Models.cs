using System.Globalization;
using System.Text.Json.Serialization;

namespace WickCentral.Core;

public sealed record Envelope<T>([property: JsonPropertyName("data")] T Data);

public sealed record Profile(
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("bridgeState")] string BridgeState,
    [property: JsonPropertyName("syncError")] string? SyncError,
    [property: JsonPropertyName("id")] string? Id = null);

public sealed record SchoolDay(
    [property: JsonPropertyName("date")] string Date,
    [property: JsonPropertyName("open")] bool Open,
    [property: JsonPropertyName("reason")] string? Reason,
    [property: JsonPropertyName("rotationIndex")] int? RotationIndex,
    [property: JsonPropertyName("slots")] List<ScheduleSlot> Slots,
    [property: JsonPropertyName("fixedLunchOrder")] bool FixedLunchOrder = false);

public sealed record ScheduleSlot(
    [property: JsonPropertyName("label")] string Label,
    [property: JsonPropertyName("start")] string Start,
    [property: JsonPropertyName("end")] string End,
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("block")] string? Block,
    [property: JsonPropertyName("containsLunch")] bool ContainsLunch = false,
    [property: JsonPropertyName("transition")] string? Transition = null);

public sealed record Course(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("section")] string? Section,
    [property: JsonPropertyName("room")] string? Room,
    [property: JsonPropertyName("block")] string? Block,
    [property: JsonPropertyName("url")] string? Url,
    [property: JsonPropertyName("source")] string? Source,
    [property: JsonPropertyName("visibility")] string? Visibility);

public sealed record ManualClass(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("room")] string Room,
    [property: JsonPropertyName("block")] string Block);

public sealed record ScheduleSettings(
    [property: JsonPropertyName("blockNames")] Dictionary<string, string>? BlockNames,
    [property: JsonPropertyName("rooms")] Dictionary<string, string>? Rooms,
    [property: JsonPropertyName("lunchOrderDays")] Dictionary<string, string>? LunchOrderDays = null,
    [property: JsonPropertyName("manualClasses")] List<ManualClass>? ManualClasses = null);

public static class ScheduleDisplay
{
    public static (string Name, string? Room) For(ScheduleSlot slot, IReadOnlyList<Course> courses, ScheduleSettings settings)
    {
        if (slot.Type != "class" || string.IsNullOrWhiteSpace(slot.Block)) return (slot.Label, null);
        var block = slot.Block;
        var matches = courses.Where(course => course.Block == block && course.Visibility != "hidden" && course.Visibility != "removed").ToList();
        var course = matches.Count == 1 ? matches[0] : null;
        var name = settings.BlockNames?.GetValueOrDefault(block);
        var room = settings.Rooms?.GetValueOrDefault(block);
        return (string.IsNullOrWhiteSpace(name) ? course?.Name ?? $"Block {block}" : name,
            string.IsNullOrWhiteSpace(room) ? course?.Room : room);
    }
}

public sealed record Assignment(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("course_id")] string CourseId,
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("course_name")] string CourseName,
    [property: JsonPropertyName("due_at")] string? DueAt,
    [property: JsonPropertyName("state")] string? State,
    [property: JsonPropertyName("url")] string? Url,
    [property: JsonPropertyName("manual_completion_allowed")] bool ManualCompletionAllowed,
    [property: JsonPropertyName("description")] string? Description,
    [property: JsonPropertyName("source")] string? Source,
    [property: JsonPropertyName("completion_url")] string? CompletionUrl,
    [property: JsonPropertyName("late")] bool Late,
    [property: JsonPropertyName("course_visibility")] string? CourseVisibility,
    [property: JsonPropertyName("estimate_minutes")] int? EstimateMinutes = null)
{
    [JsonIgnore] public AssignmentDeadline? Deadline => AssignmentDeadline.Parse(DueAt);
    [JsonIgnore] public bool Visible => CourseVisibility is not ("hidden" or "removed");
}

public sealed record RemovedCourse(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("source")] string? Source);

public sealed record CourseList(
    [property: JsonPropertyName("data")] List<Course> Data,
    [property: JsonPropertyName("removed")] List<RemovedCourse> Removed);

public sealed record PersonalTask(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("due_date")] string? DueDate,
    [property: JsonPropertyName("done")] bool Done,
    [property: JsonPropertyName("due_time")] string? DueTime = null,
    [property: JsonPropertyName("estimate_minutes")] int? EstimateMinutes = null,
    [property: JsonPropertyName("notify")] bool Notify = false,
    [property: JsonPropertyName("notes")] string? Notes = null);

public sealed record LunchMenu(
    [property: JsonPropertyName("date")] string Date,
    [property: JsonPropertyName("school")] string School,
    [property: JsonPropertyName("summary")] string Summary,
    [property: JsonPropertyName("items")] List<string>? Items);

public sealed record Announcement(
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("body")] string Body,
    [property: JsonPropertyName("severity")] string? Severity);

public sealed record NotificationPreferences(
    [property: JsonPropertyName("assignments")] bool Assignments,
    [property: JsonPropertyName("announcements")] bool Announcements,
    [property: JsonPropertyName("lunch")] bool Lunch);

public readonly record struct AssignmentDeadline(DateOnly Day, DateTimeOffset? Instant)
{

    public static AssignmentDeadline? Parse(string? value)
    {
        if (SchoolClock.TryParseDate(value, out var date)) return new(date, null);
        if (value is not { Length: > 10 } || !DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal, out var instant)) return null;
        var schoolTime = TimeZoneInfo.ConvertTime(instant, SchoolClock.Zone);
        return new(DateOnly.FromDateTime(schoolTime.DateTime), schoolTime);
    }

    public string Label => Instant?.ToString("MMM d, h:mm tt", CultureInfo.InvariantCulture)
        ?? Day.ToString("MMM d", CultureInfo.InvariantCulture);

    // Keep an untimed assignment visible through the school day without inventing an alert time.
    public DateTimeOffset WidgetExpiry => Instant
        ?? TimeZoneInfo.ConvertTimeToUtc(Day.ToDateTime(TimeOnly.MaxValue), SchoolClock.Zone);
}

public static class SchoolClock
{
    public static bool TryParseDate(string? value, out DateOnly date) =>
        DateOnly.TryParseExact(value, "O", System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.None, out date);

    public static TimeZoneInfo Zone { get; } = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
    public static DateTime Now() => TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, Zone);
    public static DateOnly Today() => DateOnly.FromDateTime(Now());
}
