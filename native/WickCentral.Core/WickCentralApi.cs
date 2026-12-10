using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace WickCentral.Core;

public sealed class WickCentralApi(HttpClient http)
{
    public static readonly Uri ProductionOrigin = new("https://wc.smke.gg/");
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public string? Token { get; set; }
    public string? RefreshToken { get; private set; }
    public DateTimeOffset? AccessExpiresAt { get; private set; }
    public Func<OAuthTokens, Task>? OnTokensChanged { get; set; }
    private readonly SemaphoreSlim refreshLock = new(1, 1);
    private readonly SemaphoreSlim scheduleLock = new(1, 1);
    private Dictionary<DateOnly, SchoolDay> scheduleCache = new();
    private DateOnly scheduleCacheStart;
    private DateTimeOffset scheduleCacheExpiresAt;
    private int scheduleVersion;
    private int cachedScheduleVersion = -1;
    private readonly SemaphoreSlim lunchLock = new(1, 1);
    private List<LunchMenu> lunchCache = [];
    private DateOnly lunchCacheStart;
    private DateTimeOffset lunchCacheExpiresAt;
    private int lunchVersion;
    private int cachedLunchVersion = -1;

    public void SetOAuthTokens(OAuthTokens tokens)
    {
        InvalidateSchedule();
        InvalidateLunch();
        Token = tokens.AccessToken;
        RefreshToken = tokens.RefreshToken;
        AccessExpiresAt = DateTimeOffset.UtcNow.AddSeconds(tokens.ExpiresIn);
    }

    public void ClearTokens()
    {
        InvalidateSchedule();
        InvalidateLunch();
        Token = null;
        RefreshToken = null;
        AccessExpiresAt = null;
    }

    private async Task EnsureAccessToken(CancellationToken ct)
    {
        if (RefreshToken is null || AccessExpiresAt > DateTimeOffset.UtcNow.AddMinutes(1)) return;
        await refreshLock.WaitAsync(ct);
        try
        {
            if (RefreshToken is null || AccessExpiresAt > DateTimeOffset.UtcNow.AddMinutes(1)) return;
            var tokens = await OAuthFlow.Refresh(http, RefreshToken, ct);
            SetOAuthTokens(tokens);
            try { if (OnTokensChanged is not null) await OnTokensChanged(tokens); }
            catch { ClearTokens(); throw; }
        }
        finally { refreshLock.Release(); }
    }

    private async Task<T> Send<T>(HttpMethod method, string path, object? body = null, CancellationToken cancellationToken = default)
    {
        await EnsureAccessToken(cancellationToken);
        using var request = new HttpRequestMessage(method, new Uri(ProductionOrigin, path));
        if (string.IsNullOrWhiteSpace(Token)) throw new InvalidOperationException("Connect your WickCentral account first.");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Token);
        if (body is not null) request.Content = JsonContent.Create(body, options: Json);
        using var response = await http.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            var errorPayload = SanitizeJsonSurrogates(await response.Content.ReadAsStringAsync(cancellationToken));
            string? message = null;
            try { message = JsonDocument.Parse(errorPayload).RootElement.GetProperty("error").GetString(); }
            catch (JsonException) { }
            catch (KeyNotFoundException) { }
            throw new WickCentralApiException((int)response.StatusCode, message ?? $"WickCentral returned {(int)response.StatusCode}.");
        }
        var bodyJson = SanitizeJsonSurrogates(await response.Content.ReadAsStringAsync(cancellationToken));
        return JsonSerializer.Deserialize<T>(bodyJson, Json)
            ?? throw new InvalidDataException("WickCentral returned an empty response.");
    }

    public static string SanitizeJsonSurrogates(string json)
    {
        if (json.IndexOf("\\u", StringComparison.Ordinal) < 0) return json;
        StringBuilder? output = null;
        var copied = 0;
        var inString = false;
        for (var i = 0; i < json.Length;)
        {
            var ch = json[i];
            if (!inString)
            {
                if (ch == '"') inString = true;
                i++;
                continue;
            }
            if (ch == '"')
            {
                inString = false;
                i++;
                continue;
            }
            if (ch != '\\')
            {
                i++;
                continue;
            }
            if (i + 5 < json.Length && json[i + 1] == 'u' && TryParseHex4(json, i + 2, out var unit))
            {
                if (char.IsHighSurrogate((char)unit))
                {
                    if (i + 11 < json.Length && json[i + 6] == '\\' && json[i + 7] == 'u' &&
                        TryParseHex4(json, i + 8, out var low) && char.IsLowSurrogate((char)low))
                    {
                        i += 12;
                        continue;
                    }
                    output ??= new StringBuilder(json.Length);
                    output.Append(json, copied, i - copied);
                    i += 6;
                    copied = i;
                    continue;
                }
                if (char.IsLowSurrogate((char)unit))
                {
                    output ??= new StringBuilder(json.Length);
                    output.Append(json, copied, i - copied);
                    i += 6;
                    copied = i;
                    continue;
                }
                i += 6;
                continue;
            }
            i += i + 1 < json.Length ? 2 : 1;
        }
        if (output is null) return json;
        output.Append(json, copied, json.Length - copied);
        return output.ToString();
    }

    private static bool TryParseHex4(string text, int start, out int value)
    {
        value = 0;
        for (var offset = 0; offset < 4; offset++)
        {
            var ch = text[start + offset];
            var digit = ch switch
            {
                >= '0' and <= '9' => ch - '0',
                >= 'a' and <= 'f' => ch - 'a' + 10,
                >= 'A' and <= 'F' => ch - 'A' + 10,
                _ => -1
            };
            if (digit < 0) return false;
            value = (value << 4) | digit;
        }
        return true;
    }

    public async Task<Profile> Profile(CancellationToken ct = default) => (await Send<Envelope<Profile>>(HttpMethod.Get, "api/v1/me", cancellationToken: ct)).Data;
    public void InvalidateSchedule() => Interlocked.Increment(ref scheduleVersion);
    public void InvalidateLunch() => Interlocked.Increment(ref lunchVersion);

    public bool TryCachedDays(DateOnly date, int days, out List<SchoolDay> result, out bool expired)
    {
        var snapshot = Volatile.Read(ref scheduleCache);
        expired = scheduleCacheExpiresAt <= DateTimeOffset.UtcNow;
        result = [];
        if (days < 1 || cachedScheduleVersion != Volatile.Read(ref scheduleVersion)) return false;
        for (var offset = 0; offset < days; offset++)
        {
            if (!snapshot.TryGetValue(date.AddDays(offset), out var day)) { result = []; return false; }
            result.Add(day);
        }
        return true;
    }

    public async Task<List<SchoolDay>> Days(DateOnly date, int days, CancellationToken ct = default)
    {
        var today = SchoolClock.Today();
        var windowStart = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        // Include the current week so Week can reuse the cache even after Monday.
        if (days < 1 || date < windowStart || date.AddDays(days - 1) > windowStart.AddDays(20))
            return await FetchDays(date, days, ct);

        await scheduleLock.WaitAsync(ct);
        try
        {
            while (true)
            {
                var version = Volatile.Read(ref scheduleVersion);
                if (cachedScheduleVersion == version && scheduleCacheStart == windowStart &&
                    scheduleCacheExpiresAt > DateTimeOffset.UtcNow &&
                    Enumerable.Range(0, days).All(offset => scheduleCache.ContainsKey(date.AddDays(offset))))
                    return Enumerable.Range(0, days).Select(offset => scheduleCache[date.AddDays(offset)]).ToList();

                var fetched = await FetchDays(windowStart, 21, ct);
                if (version != Volatile.Read(ref scheduleVersion)) continue;
                if (fetched.Count != 21 || fetched.Where((day, index) => day.Date != windowStart.AddDays(index).ToString("yyyy-MM-dd")).Any())
                    throw new InvalidDataException("WickCentral returned an incomplete schedule.");
                var snapshot = new Dictionary<DateOnly, SchoolDay>();
                for (var index = 0; index < fetched.Count; index++) snapshot[windowStart.AddDays(index)] = fetched[index];
                scheduleCacheStart = windowStart;
                scheduleCacheExpiresAt = DateTimeOffset.UtcNow.AddMinutes(5);
                Volatile.Write(ref scheduleCache, snapshot);
                cachedScheduleVersion = version;
            }
        }
        finally { scheduleLock.Release(); }
    }

    private async Task<List<SchoolDay>> FetchDays(DateOnly date, int days, CancellationToken ct) =>
        (await Send<Envelope<List<SchoolDay>>>(HttpMethod.Get, $"api/v1/schedule?start={date:yyyy-MM-dd}&days={days}", cancellationToken: ct)).Data;
    public async Task<SchoolDay> Day(DateOnly date, CancellationToken ct = default) => (await Days(date, 1, ct)).Single();
    public async Task<CourseList> CourseCollection(CancellationToken ct = default) => await Send<CourseList>(HttpMethod.Get, "api/v1/courses?limit=500", cancellationToken: ct);
    public async Task<List<Course>> Courses(CancellationToken ct = default) => (await CourseCollection(ct)).Data;
    public async Task<ScheduleSettings> GetScheduleSettings(CancellationToken ct = default) =>
        (await Send<Envelope<ScheduleSettings>>(HttpMethod.Get, "api/v1/settings", cancellationToken: ct)).Data;
    public async Task<ScheduleSettings> UpdateScheduleSettings(object patch, CancellationToken ct = default)
    {
        var result = (await Send<Envelope<ScheduleSettings>>(HttpMethod.Patch, "api/v1/settings", patch, ct)).Data;
        InvalidateSchedule();
        return result;
    }
    public async Task SetCourseBlock(string id, string? block, CancellationToken ct = default)
    {
        await Send<Envelope<JsonElement>>(HttpMethod.Patch, $"api/v1/courses/{Uri.EscapeDataString(id)}", new { block = block ?? "" }, ct);
        InvalidateSchedule();
    }
    public async Task SetCourseVisibility(string id, string visibility, CancellationToken ct = default)
    {
        await Send<Envelope<JsonElement>>(HttpMethod.Patch, $"api/v1/courses/{Uri.EscapeDataString(id)}", new { disposition = visibility }, ct);
        InvalidateSchedule();
    }
    public async Task<List<Classmate>> Classmates(string id, CancellationToken ct = default) =>
        (await Send<Envelope<List<Classmate>>>(HttpMethod.Get, $"api/v1/courses/{Uri.EscapeDataString(id)}/classmates", cancellationToken: ct)).Data;
    public async Task<ChatThread> Chat(string id, CancellationToken ct = default) =>
        (await Send<Envelope<ChatThread>>(HttpMethod.Get, $"api/v1/courses/{Uri.EscapeDataString(id)}/chat", cancellationToken: ct)).Data;
    public async Task<ChatMessage> SendChat(string id, string body, CancellationToken ct = default) =>
        (await Send<Envelope<ChatMessage>>(HttpMethod.Post, $"api/v1/courses/{Uri.EscapeDataString(id)}/chat", new { body }, ct)).Data;
    public async Task<List<Club>> Clubs(CancellationToken ct = default) =>
        (await Send<Envelope<List<Club>>>(HttpMethod.Get, "api/v1/clubs?limit=500", cancellationToken: ct)).Data;
    public async Task<Club> Club(string id, CancellationToken ct = default) =>
        (await Send<Envelope<Club>>(HttpMethod.Get, $"api/v1/clubs/{Uri.EscapeDataString(id)}", cancellationToken: ct)).Data;
    public async Task JoinClub(string id, CancellationToken ct = default) =>
        await Send<Envelope<JsonElement>>(HttpMethod.Post, $"api/v1/clubs/{Uri.EscapeDataString(id)}/membership", new { }, ct);
    public async Task LeaveClub(string id, CancellationToken ct = default) =>
        await Send<Envelope<JsonElement>>(HttpMethod.Delete, $"api/v1/clubs/{Uri.EscapeDataString(id)}/membership", cancellationToken: ct);
    public async Task<List<ClubMember>> ClubRoster(string id, CancellationToken ct = default) =>
        (await Send<Envelope<List<ClubMember>>>(HttpMethod.Get, $"api/v1/clubs/{Uri.EscapeDataString(id)}/members", cancellationToken: ct)).Data;
    public async Task ManageClubMember(string id, string userId, string status, string role, CancellationToken ct = default) =>
        await Send<Envelope<JsonElement>>(HttpMethod.Patch, $"api/v1/clubs/{Uri.EscapeDataString(id)}/members/{Uri.EscapeDataString(userId)}", new { status, role }, ct);
    public async Task<List<Assignment>> Assignments(CancellationToken ct = default) => await Assignments("upcoming", ct);
    public async Task<List<Assignment>> Assignments(string status, CancellationToken ct = default) =>
        (await Send<Envelope<List<Assignment>>>(HttpMethod.Get, $"api/v1/assignments?status={Uri.EscapeDataString(status)}&limit=500", cancellationToken: ct)).Data;
    public async Task<List<PersonalTask>> Tasks(CancellationToken ct = default) => (await Send<Envelope<List<PersonalTask>>>(HttpMethod.Get, "api/v1/tasks?limit=500", cancellationToken: ct)).Data;
    public async Task<PersonalTask> AddTask(string title, DateOnly? dueDate = null, CancellationToken ct = default) =>
        (await Send<Envelope<PersonalTask>>(HttpMethod.Post, "api/v1/tasks", new { title, due_date = dueDate?.ToString("yyyy-MM-dd") }, ct)).Data;
    public async Task<PersonalTask> SetTaskDone(string id, bool done, CancellationToken ct = default) =>
        (await Send<Envelope<PersonalTask>>(HttpMethod.Patch, $"api/v1/tasks/{Uri.EscapeDataString(id)}", new { done }, ct)).Data;
    public async Task<PersonalTask> EditTask(string id, string title, DateOnly? dueDate, CancellationToken ct = default) =>
        (await Send<Envelope<PersonalTask>>(HttpMethod.Patch, $"api/v1/tasks/{Uri.EscapeDataString(id)}", new { title, due_date = dueDate?.ToString("yyyy-MM-dd") }, ct)).Data;
    public async Task DeleteTask(string id, CancellationToken ct = default)
    {
        await EnsureAccessToken(ct);
        using var request = new HttpRequestMessage(HttpMethod.Delete, new Uri(ProductionOrigin, $"api/v1/tasks/{Uri.EscapeDataString(id)}"));
        if (string.IsNullOrWhiteSpace(Token)) throw new InvalidOperationException("Connect your WickCentral account first.");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Token);
        using var response = await http.SendAsync(request, ct);
        if (!response.IsSuccessStatusCode) throw new WickCentralApiException((int)response.StatusCode, "Could not delete the task.");
    }
    public async Task SetAssignmentDone(Assignment item, bool done, CancellationToken ct = default) =>
        await Send<Envelope<JsonElement>>(HttpMethod.Patch, $"api/v1/assignments/{Uri.EscapeDataString(item.CourseId)}/{Uri.EscapeDataString(item.Id)}/completion", new { done }, ct);
    public Task<List<LunchMenu>> Lunch(DateOnly date, CancellationToken ct = default) => Lunch(date, 7, ct);
    public bool TryCachedLunch(DateOnly date, int days, out List<LunchMenu> result, out bool expired)
    {
        var snapshot = Volatile.Read(ref lunchCache);
        expired = lunchCacheExpiresAt <= DateTimeOffset.UtcNow;
        result = [];
        if (days < 1 || cachedLunchVersion != Volatile.Read(ref lunchVersion) ||
            date < lunchCacheStart || date.AddDays(days - 1) > lunchCacheStart.AddDays(20)) return false;
        result = snapshot.Where(menu => DateOnly.TryParse(menu.Date, out var on) && on >= date && on < date.AddDays(days)).ToList();
        return true;
    }

    public async Task<List<LunchMenu>> Lunch(DateOnly date, int days, CancellationToken ct = default)
    {
        var today = SchoolClock.Today();
        var windowStart = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        if (days < 1 || date < windowStart || date.AddDays(days - 1) > windowStart.AddDays(20))
            return await FetchLunch(date, days, ct);

        await lunchLock.WaitAsync(ct);
        try
        {
            while (true)
            {
                var version = Volatile.Read(ref lunchVersion);
                if (cachedLunchVersion == version && lunchCacheStart == windowStart && lunchCacheExpiresAt > DateTimeOffset.UtcNow)
                    return lunchCache.Where(menu => DateOnly.TryParse(menu.Date, out var on) && on >= date && on < date.AddDays(days)).ToList();

                var fetched = await FetchLunch(windowStart, 21, ct);
                if (version != Volatile.Read(ref lunchVersion)) continue;
                lunchCacheStart = windowStart;
                lunchCacheExpiresAt = DateTimeOffset.UtcNow.AddMinutes(5);
                Volatile.Write(ref lunchCache, fetched);
                cachedLunchVersion = version;
            }
        }
        finally { lunchLock.Release(); }
    }

    private async Task<List<LunchMenu>> FetchLunch(DateOnly date, int days, CancellationToken ct) =>
        (await Send<Envelope<List<LunchMenu>>>(HttpMethod.Get, $"api/v1/lunch?start={date:yyyy-MM-dd}&days={Math.Clamp(days, 1, 90)}&limit=100", cancellationToken: ct)).Data;
    public async Task<List<Announcement>> Announcements(DateOnly date, CancellationToken ct = default) =>
        (await Send<Envelope<List<Announcement>>>(HttpMethod.Get, $"api/v1/announcements?date={date:yyyy-MM-dd}", cancellationToken: ct)).Data;
    public async Task<NotificationPreferences> Notifications(CancellationToken ct = default) =>
        (await Send<Envelope<NotificationPreferences>>(HttpMethod.Get, "api/v1/notifications", cancellationToken: ct)).Data;
    public async Task<NotificationPreferences> SetNotifications(NotificationPreferences value, CancellationToken ct = default) =>
        (await Send<Envelope<NotificationPreferences>>(HttpMethod.Patch, "api/v1/notifications", value, ct)).Data;
}

public sealed class WickCentralApiException(int statusCode, string message) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
}
