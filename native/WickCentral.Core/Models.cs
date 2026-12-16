using System.Text.Json.Serialization;

namespace WickCentral.Core;

public sealed record Envelope<T>([property: JsonPropertyName("data")] T Data);

public sealed record Profile(
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("bridgeState")] string BridgeState,
    [property: JsonPropertyName("syncError")] string? SyncError);

public sealed record SchoolDay(
    [property: JsonPropertyName("date")] string Date,
    [property: JsonPropertyName("open")] bool Open,
    [property: JsonPropertyName("reason")] string? Reason,
    [property: JsonPropertyName("rotationIndex")] int? RotationIndex,
    [property: JsonPropertyName("slots")] List<ScheduleSlot> Slots);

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
    [property: JsonPropertyName("visibility")] string? Visibility,
    [property: JsonPropertyName("chatEnabled")] bool ChatEnabled = false);

public sealed record ManualClass(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("room")] string Room,
    [property: JsonPropertyName("block")] string Block);

public sealed record ScheduleSettings(
    [property: JsonPropertyName("blockNames")] Dictionary<string, string>? BlockNames,
    [property: JsonPropertyName("rooms")] Dictionary<string, string>? Rooms,
    [property: JsonPropertyName("discoverable")] bool Discoverable = false,
    [property: JsonPropertyName("hiddenCourses")] List<string>? HiddenCourses = null,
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
    [JsonIgnore] public bool Visible => CourseVisibility is not ("hidden" or "removed");
}

public sealed record Classmate(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name);

public sealed record RemovedCourse(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("source")] string? Source);

public sealed record CourseList(
    [property: JsonPropertyName("data")] List<Course> Data,
    [property: JsonPropertyName("removed")] List<RemovedCourse> Removed);

public sealed record ClubMembership(
    [property: JsonPropertyName("role")] string Role,
    [property: JsonPropertyName("status")] string Status);

public sealed record Club(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("description")] string? Description,
    [property: JsonPropertyName("category")] string? Category,
    [property: JsonPropertyName("meeting_schedule")] string? MeetingSchedule,
    [property: JsonPropertyName("location")] string? Location,
    [property: JsonPropertyName("website_url")] string? WebsiteUrl,
    [property: JsonPropertyName("membership_mode")] string MembershipMode,
    [property: JsonPropertyName("activeCount")] int ActiveCount,
    [property: JsonPropertyName("membership")] ClubMembership? Membership,
    [property: JsonPropertyName("leaders")] List<Classmate> Leaders,
    [property: JsonPropertyName("tags")] List<string> Tags);

public sealed record ClubMember(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("role")] string Role,
    [property: JsonPropertyName("status")] string Status);

public sealed record ChatMessage(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("body")] string Body,
    [property: JsonPropertyName("author")] string Author,
    [property: JsonPropertyName("mine")] bool Mine,
    [property: JsonPropertyName("created_at")] long CreatedAt);

public sealed record ChatThread(
    [property: JsonPropertyName("course")] Course Course,
    [property: JsonPropertyName("messages")] List<ChatMessage> Messages);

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

public static class SchoolClock
{
    public static DateOnly Today()
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
        return DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, zone));
    }
}
