using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Serialization;
using WickCentral.Core;
#if IOS && NEXTBLOCK_WIDGETS
using Foundation;
#endif

namespace WickCentral.App;

public static class LiveActivityService
{
    private const string AutoStartKey = "wickcentral.liveActivity.autoStart";
    private const string ManualStopDateKey = "wickcentral.liveActivity.manualStopDate";
    public static event Action? StateChanged;

#if IOS && NEXTBLOCK_WIDGETS
    private static readonly TimeZoneInfo SchoolZone = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.Never
    };
    private static long lastSyncTicks;
    [DllImport("__Internal", EntryPoint = "wc_app_group_path")]
    private static extern IntPtr NativeAppGroupPath();

    [DllImport("__Internal", EntryPoint = "wc_widget_reload_all")]
    private static extern void NativeReloadWidgets();

    [DllImport("__Internal", EntryPoint = "wc_la_are_enabled")]
    private static extern int NativeAreEnabled();

    [DllImport("__Internal", EntryPoint = "wc_la_is_active")]
    private static extern int NativeIsActive();

    [DllImport("__Internal", EntryPoint = "wc_la_start_or_update")]
    private static extern int NativeStartOrUpdate([MarshalAs(UnmanagedType.LPUTF8Str)] string json);

    [DllImport("__Internal", EntryPoint = "wc_la_end_all")]
    private static extern int NativeEndAll();

    [DllImport("__Internal", EntryPoint = "wc_la_last_error")]
    private static extern IntPtr NativeLastError();
#endif

    public static bool IsSupported
    {
        get
        {
#if IOS && NEXTBLOCK_WIDGETS
            return OperatingSystem.IsIOSVersionAtLeast(16, 2);
#else
            return false;
#endif
        }
    }

    public static bool AutoStartEnabled
    {
        get => Preferences.Default.Get(AutoStartKey, true);
        set
        {
            Preferences.Default.Set(AutoStartKey, value);
            if (value) Preferences.Default.Remove(ManualStopDateKey);
            StateChanged?.Invoke();
        }
    }

    public static bool AreActivitiesEnabled
    {
        get
        {
#if IOS && NEXTBLOCK_WIDGETS
            if (!IsSupported) return false;
            try { return NativeAreEnabled() == 1; }
            catch { return false; }
#else
            return false;
#endif
        }
    }

    public static bool IsActivityActive
    {
        get
        {
#if IOS && NEXTBLOCK_WIDGETS
            if (!IsSupported) return false;
            try { return NativeIsActive() == 1; }
            catch { return false; }
#else
            return false;
#endif
        }
    }

    public static void SyncFromCache(WickCentralApi api, bool force = false)
    {
#if IOS && NEXTBLOCK_WIDGETS
        try
        {
            var nowTicks = DateTimeOffset.UtcNow.Ticks;
            if (!force && TimeSpan.FromTicks(nowTicks - Interlocked.Read(ref lastSyncTicks)).TotalSeconds < 1.5)
                return;
            Interlocked.Exchange(ref lastSyncTicks, nowTicks);

            var snapshot = BuildSnapshotFromCache(api);
            if (snapshot is null) return;

            WriteSnapshot(snapshot);
            try { NativeReloadWidgets(); } catch { }

            if (!IsSupported || !AreActivitiesEnabled) return;

            var active = IsActivityActive;
            var todayKey = SchoolClock.Today().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            var manuallyStoppedToday = Preferences.Default.Get(ManualStopDateKey, "") == todayKey;

            var payload = BuildLiveActivityPayload(snapshot, allowNextDay: active);
            if (payload is null)
            {
                if (active)
                {
                    try { NativeEndAll(); } catch { }
                    StateChanged?.Invoke();
                }
                return;
            }

            if (active || (AutoStartEnabled && !manuallyStoppedToday && payload.Mode is "current" or "upcoming"))
            {
                var json = JsonSerializer.Serialize(payload, JsonOptions);
                var code = NativeStartOrUpdate(json);
                if (code > 0) StateChanged?.Invoke();
            }
        }
        catch { }
#endif
    }

    public static async Task<(bool Ok, string Message)> StartOrUpdateAsync(WickCentralApi api)
    {
#if IOS && NEXTBLOCK_WIDGETS
        if (!IsSupported)
            return (false, "Live Activities require iOS 16.2 or newer.");
        if (!AreActivitiesEnabled)
            return (false, "Turn on Live Activities for Next Block in iOS Settings.");

        var snapshot = BuildSnapshotFromCache(api);
        if (snapshot is null)
        {
            try
            {
                var today = SchoolClock.Today();
                var daysTask = api.Days(today, 10);
                var coursesTask = api.Courses();
                var settingsTask = api.GetScheduleSettings();
                var assignTask = api.Assignments();
                await Task.WhenAll(daysTask, coursesTask, settingsTask, assignTask);
                snapshot = BuildSnapshot(await daysTask, await coursesTask, await settingsTask, await assignTask);
            }
            catch (Exception ex)
            {
                return (false, $"Could not load schedule: {ex.Message}");
            }
        }

        WriteSnapshot(snapshot);
        try { NativeReloadWidgets(); } catch { }

        var payload = BuildLiveActivityPayload(snapshot, allowNextDay: true);
        if (payload is null)
            return (false, "No upcoming classes found in your schedule.");

        Preferences.Default.Remove(ManualStopDateKey);
        var json = JsonSerializer.Serialize(payload, JsonOptions);
        try
        {
            var result = NativeStartOrUpdate(json);
            StateChanged?.Invoke();
            if (result == 1) return (true, "Live Activity started on your Lock Screen.");
            if (result == 2) return (true, "Live Activity updated.");
            var err = ReadNativeError();
            return (false, string.IsNullOrWhiteSpace(err) ? "Could not start Live Activity." : err);
        }
        catch (Exception ex)
        {
            return (false, ex.Message);
        }
#else
        await Task.CompletedTask;
        return (false, "Live Activities are only available on iOS.");
#endif
    }

    public static void EndLiveActivity(bool manual = true)
    {
#if IOS && NEXTBLOCK_WIDGETS
        if (manual)
        {
            var todayKey = SchoolClock.Today().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            Preferences.Default.Set(ManualStopDateKey, todayKey);
        }
        if (!IsSupported) return;
        try { NativeEndAll(); } catch { }
        StateChanged?.Invoke();
#endif
    }

    public static void ClearAllOnSignOut()
    {
#if IOS && NEXTBLOCK_WIDGETS
        try { NativeEndAll(); } catch { }
        try
        {
            var dir = ResolveAppGroupDirectory();
            if (!string.IsNullOrWhiteSpace(dir))
            {
                var path = Path.Combine(dir, "widget-snapshot.json");
                if (File.Exists(path)) File.Delete(path);
            }
            NativeReloadWidgets();
        }
        catch { }
        StateChanged?.Invoke();
#endif
    }

#if IOS && NEXTBLOCK_WIDGETS
    private static string? ReadNativeError()
    {
        try
        {
            var ptr = NativeLastError();
            return ptr == IntPtr.Zero ? null : Marshal.PtrToStringUTF8(ptr);
        }
        catch
        {
            return null;
        }
    }

    private static string? ResolveAppGroupDirectory()
    {
        try
        {
            var ptr = NativeAppGroupPath();
            var fromBridge = ptr == IntPtr.Zero ? null : Marshal.PtrToStringUTF8(ptr);
            if (!string.IsNullOrWhiteSpace(fromBridge)) return fromBridge;
        }
        catch { }

        try
        {
            var bundleId = NSBundle.MainBundle.BundleIdentifier ?? "gg.smke.wickcentral";
            var primary = NSFileManager.DefaultManager.GetContainerUrl($"group.{bundleId}")?.Path;
            if (!string.IsNullOrWhiteSpace(primary)) return primary;
            return NSFileManager.DefaultManager.GetContainerUrl("group.gg.smke.wickcentral")?.Path;
        }
        catch
        {
            return null;
        }
    }

    private static void WriteSnapshot(WidgetSnapshotDto snapshot)
    {
        var dir = ResolveAppGroupDirectory();
        if (string.IsNullOrWhiteSpace(dir)) return;
        Directory.CreateDirectory(dir);
        var target = Path.Combine(dir, "widget-snapshot.json");
        var temp = Path.Combine(dir, "widget-snapshot.tmp");
        var json = JsonSerializer.Serialize(snapshot, JsonOptions);
        File.WriteAllText(temp, json);
        File.Move(temp, target, overwrite: true);
    }

    private static WidgetSnapshotDto? BuildSnapshotFromCache(WickCentralApi api)
    {
        if (!api.TryCachedCourses(out var courses, out _) ||
            !api.TryCachedScheduleSettings(out var settings, out _))
            return null;

        var today = SchoolClock.Today();
        var days = new List<SchoolDay>();
        if (api.TryCachedDays(today, 10, out var cachedRange, out _))
        {
            days.AddRange(cachedRange);
        }
        else
        {
            for (var offset = 0; offset < 10; offset++)
            {
                if (api.TryCachedDays(today.AddDays(offset), 1, out var single, out _) && single.Count > 0)
                    days.Add(single[0]);
            }
        }
        if (days.Count == 0) return null;

        var assignments = api.TryCachedAssignments("upcoming", out var cachedAssignments, out _)
            ? cachedAssignments
            : [];

        return BuildSnapshot(days, courses, settings, assignments);
    }

    private static WidgetSnapshotDto BuildSnapshot(
        IReadOnlyList<SchoolDay> days,
        IReadOnlyList<Course> courses,
        ScheduleSettings settings,
        IReadOnlyList<Assignment> assignments)
    {
        var widgetDays = new List<WidgetDayDto>();
        foreach (var day in days)
        {
            if (!DateOnly.TryParseExact(day.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
                continue;
            var widgetSlots = new List<WidgetSlotDto>();
            foreach (var slot in day.Slots)
            {
                if (!TimeOnly.TryParse(slot.Start, out var startT) || !TimeOnly.TryParse(slot.End, out var endT))
                    continue;
                var startEpoch = ToSchoolUnixSeconds(date, startT);
                var endEpoch = ToSchoolUnixSeconds(date, endT);
                var (name, room) = ScheduleDisplay.For(slot, courses, settings);
                string? transitionLabel = null;
                if (!string.IsNullOrWhiteSpace(slot.Transition) && TimeOnly.TryParse(slot.Transition, out var transT))
                {
                    var transClock = transT.ToString("h:mm tt", CultureInfo.InvariantCulture);
                    transitionLabel = slot.ContainsLunch ? $"Lunch {transClock}" : $"Switch {transClock}";
                }
                widgetSlots.Add(new WidgetSlotDto(
                    name,
                    string.IsNullOrWhiteSpace(room) ? null : room,
                    string.IsNullOrWhiteSpace(slot.Block) ? null : slot.Block,
                    slot.Type,
                    slot.ContainsLunch,
                    transitionLabel,
                    startEpoch,
                    endEpoch,
                    startT.ToString("h:mm tt", CultureInfo.InvariantCulture),
                    endT.ToString("h:mm tt", CultureInfo.InvariantCulture)));
            }
            widgetDays.Add(new WidgetDayDto(day.Date, day.Open, day.Reason, day.RotationIndex, widgetSlots));
        }

        var nowEpoch = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var upcomingAssignments = assignments
            .Where(a => !string.Equals(a.State, "done", StringComparison.OrdinalIgnoreCase) &&
                        !string.Equals(a.State, "turned_in", StringComparison.OrdinalIgnoreCase) &&
                        DateTimeOffset.TryParse(a.DueAt, out var due) &&
                        due.ToUnixTimeSeconds() > nowEpoch)
            .OrderBy(a => DateTimeOffset.Parse(a.DueAt!).ToUnixTimeSeconds())
            .Take(3)
            .Select(a =>
            {
                var due = DateTimeOffset.Parse(a.DueAt!);
                var localDue = TimeZoneInfo.ConvertTime(due, SchoolZone);
                return new WidgetAssignmentDto(
                    a.Title,
                    a.CourseName,
                    localDue.ToString("ddd h:mm tt", CultureInfo.InvariantCulture),
                    due.ToUnixTimeSeconds());
            })
            .ToList();

        return new WidgetSnapshotDto(
            DateTimeOffset.UtcNow.ToUnixTimeSeconds(),
            Theme.Palette.ToString(),
            widgetDays,
            upcomingAssignments);
    }

    private static LiveActivityPayloadDto? BuildLiveActivityPayload(WidgetSnapshotDto snapshot, bool allowNextDay)
    {
        var nowEpoch = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var todayKey = SchoolClock.Today().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

        var today = snapshot.Days.FirstOrDefault(d => d.Date == todayKey);
        if (today is { Open: true, Slots.Count: > 0 })
        {
            var sorted = today.Slots.OrderBy(s => s.StartEpoch).ToList();
            var subtitle = today.RotationIndex is { } rot ? $"Day {rot}" : "School day";

            var currentIdx = sorted.FindIndex(s => s.StartEpoch <= nowEpoch && nowEpoch < s.EndEpoch);
            if (currentIdx >= 0)
            {
                var cur = sorted[currentIdx];
                var next = currentIdx + 1 < sorted.Count ? sorted[currentIdx + 1] : null;
                return MakePayload(today.Date, "current", cur, next, subtitle, snapshot.Theme);
            }

            var nextIdx = sorted.FindIndex(s => s.StartEpoch > nowEpoch);
            if (nextIdx >= 0)
            {
                var up = sorted[nextIdx];
                var after = nextIdx + 1 < sorted.Count ? sorted[nextIdx + 1] : null;
                return MakePayload(today.Date, "upcoming", up, after, subtitle, snapshot.Theme);
            }
        }

        if (!allowNextDay) return null;

        var nextDay = snapshot.Days
            .Where(d => string.CompareOrdinal(d.Date, todayKey) > 0 && d.Open && d.Slots.Count > 0)
            .OrderBy(d => d.Date, StringComparer.Ordinal)
            .FirstOrDefault();

        if (nextDay is null) return null;

        var nextSorted = nextDay.Slots.OrderBy(s => s.StartEpoch).ToList();
        var shortDay = DateOnly.TryParseExact(nextDay.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed)
            ? parsed.ToString("ddd", CultureInfo.InvariantCulture)
            : nextDay.Date;
        var nextSubtitle = nextDay.RotationIndex is { } nRot ? $"{shortDay} · Day {nRot}" : shortDay;
        var first = nextSorted[0];
        var second = nextSorted.Count > 1 ? nextSorted[1] : null;
        return MakePayload(nextDay.Date, "nextDay", first, second, nextSubtitle, snapshot.Theme);
    }

    private static LiveActivityPayloadDto MakePayload(
        string dateString,
        string mode,
        WidgetSlotDto primary,
        WidgetSlotDto? next,
        string subtitle,
        string theme) => new(
            dateString,
            mode,
            primary.Name,
            primary.Room ?? "",
            primary.Block ?? "",
            primary.Type,
            primary.ContainsLunch,
            primary.StartEpoch,
            primary.EndEpoch,
            primary.StartLabel,
            primary.EndLabel,
            primary.TransitionLabel ?? "",
            next?.Name ?? "",
            next?.Room ?? "",
            next?.Block ?? "",
            next?.StartLabel ?? "",
            subtitle,
            theme);

    private static double ToSchoolUnixSeconds(DateOnly date, TimeOnly time)
    {
        var local = date.ToDateTime(time, DateTimeKind.Unspecified);
        var offset = SchoolZone.GetUtcOffset(local);
        return new DateTimeOffset(local, offset).ToUnixTimeSeconds();
    }

    private sealed record WidgetSnapshotDto(
        double GeneratedAt,
        string Theme,
        List<WidgetDayDto> Days,
        List<WidgetAssignmentDto> UpcomingAssignments);

    private sealed record WidgetDayDto(
        string Date,
        bool Open,
        string? Reason,
        int? RotationIndex,
        List<WidgetSlotDto> Slots);

    private sealed record WidgetSlotDto(
        string Name,
        string? Room,
        string? Block,
        string Type,
        bool ContainsLunch,
        string? TransitionLabel,
        double StartEpoch,
        double EndEpoch,
        string StartLabel,
        string EndLabel);

    private sealed record WidgetAssignmentDto(
        string Title,
        string CourseName,
        string DueLabel,
        double DueEpoch);

    private sealed record LiveActivityPayloadDto(
        string DateString,
        string Mode,
        string Title,
        string Room,
        string Block,
        string SlotType,
        bool ContainsLunch,
        double StartEpoch,
        double EndEpoch,
        string StartLabel,
        string EndLabel,
        string TransitionLabel,
        string NextTitle,
        string NextRoom,
        string NextBlock,
        string NextTime,
        string Subtitle,
        string Theme);
#endif
}
