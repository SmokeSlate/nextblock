using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace WickCentral.Core;

public sealed partial class WickCentralApi(HttpClient http, Action<Action>? enqueueCacheWrite = null)
{
    public static readonly Uri ProductionOrigin = new("https://nextblock.fyi/");
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private CancellationTokenSource session = new();
    private string? accessToken;
    private int visibilityVersion;
    public int VisibilityVersion => Volatile.Read(ref visibilityVersion);
    public CancellationToken SessionEnded { get { lock (dataCacheLock) return session.Token; } }
    public string? Token
    {
        get { lock (dataCacheLock) return accessToken; }
        set
        {
            lock (dataCacheLock)
            {
                if (accessToken == value && RefreshToken is null) return;
                if (accessToken is not null || RefreshToken is not null) ClearTokens();
                accessToken = value;
                cachePrefix = PrefixFor(value);
            }
        }
    }
    public string? RefreshToken { get; private set; }
    public DateTimeOffset? AccessExpiresAt { get; private set; }
    public Func<OAuthTokens, Task>? OnTokensChanged { get; set; }
    public string? CacheDirectory { get; set; }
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
    private readonly object dataCacheLock = new();
    private readonly Dictionary<string, (object Value, DateTimeOffset ExpiresAt)> dataCache = new(StringComparer.Ordinal);
    private bool diskHydrated;
    private readonly Dictionary<string, object> pendingWrites = new();
    private readonly Dictionary<string, object> readRevisions = new();

    // Concurrent readers share one revision until a mutation invalidates the key.
    private (CancellationToken Owner, object Revision) BeginRead(string key)
    {
        lock (dataCacheLock)
        {
            if (!readRevisions.TryGetValue(key, out var revision))
                readRevisions[key] = revision = new object();
            return (session.Token, revision);
        }
    }

    private sealed record DiskScheduleSnapshot(string Start, List<SchoolDay> Days);
    private sealed record DiskLunchSnapshot(string Start, List<LunchMenu> Menus);

    public void HydrateDiskCache()
    {
        lock (dataCacheLock) HydrateLocked();
    }

    private void HydrateLocked()
    {
        if (diskHydrated || string.IsNullOrWhiteSpace(CacheDirectory)) return;
        diskHydrated = true;
        try
        {
            var sched = ReadDisk<DiskScheduleSnapshot>("schedule");
            if (sched is not null && SchoolClock.TryParseDate(sched.Start, out var sStart) && sched.Days.Count > 0)
            {
                var map = new Dictionary<DateOnly, SchoolDay>();
                foreach (var d in sched.Days)
                    if (SchoolClock.TryParseDate(d.Date, out var on)) map[on] = d;
                if (map.Count > 0 && scheduleCache.Count == 0)
                {
                    scheduleCacheStart = sStart;
                    scheduleCacheExpiresAt = DateTimeOffset.MinValue;
                    Volatile.Write(ref scheduleCache, map);
                    cachedScheduleVersion = Volatile.Read(ref scheduleVersion);
                }
            }
            var lunch = ReadDisk<DiskLunchSnapshot>("lunch");
            if (lunch is not null && SchoolClock.TryParseDate(lunch.Start, out var lStart) && lunchCache.Count == 0)
            {
                lunchCacheStart = lStart;
                lunchCacheExpiresAt = DateTimeOffset.MinValue;
                Volatile.Write(ref lunchCache, lunch.Menus);
                cachedLunchVersion = Volatile.Read(ref lunchVersion);
            }
            HydrateEntry<CourseList>("courses");
            HydrateEntry<ScheduleSettings>("settings");
            HydrateEntry<List<Assignment>>("assignments_upcoming");
            HydrateEntry<List<Assignment>>("assignments_all");
            HydrateEntry<List<PersonalTask>>("tasks");
            HydrateEntry<Profile>("profile");
            HydrateEntry<NotificationPreferences>("notifications");
        }
        catch { /* Disk cache is best-effort. */ }
    }

    private void HydrateEntry<T>(string key) where T : class
    {
        var value = ReadDisk<T>(key);
        if (value is null) return;
        if (value is List<Assignment> assignments) assignments.RemoveAll(item => !item.Visible);
        lock (dataCacheLock)
        {
            if (!dataCache.ContainsKey(key)) dataCache[key] = (value, DateTimeOffset.MinValue);
        }
    }

    private string? cachePrefix;
    private static string? PrefixFor(string? credential) => string.IsNullOrWhiteSpace(credential) ? null :
        "wc_v2_" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(credential))) + "_";

    private string? CachePath(string key) => cachePrefix is null || string.IsNullOrWhiteSpace(CacheDirectory)
        ? null : Path.Combine(CacheDirectory, $"{cachePrefix}{key}.json");

    private void RotateCache(string? previous)
    {
        if (previous is null || previous == cachePrefix || string.IsNullOrWhiteSpace(CacheDirectory)) return;
        try
        {
            foreach (var path in Directory.GetFiles(CacheDirectory, previous + "*.json"))
                File.Move(path, Path.Combine(CacheDirectory, cachePrefix + Path.GetFileName(path)[previous.Length..]), true);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    private T? ReadDisk<T>(string key) where T : class
    {
        try
        {
            var path = CachePath(key);
            if (path is null || !File.Exists(path)) return null;
            using var stream = File.OpenRead(path);
            return JsonSerializer.Deserialize<T>(stream, Json);
        }
        catch { return null; }
    }

    private void WriteDisk<T>(string key, T value)
    {
        if (CachePath(key) is null) return;
        // The caller holds dataCacheLock. Serialize outside it, then recheck
        // ownership under the same lock used for invalidation and sign-out.
        var ticket = pendingWrites[key] = new object();
        void Write()
        {
            try
            {
                var bytes = JsonSerializer.SerializeToUtf8Bytes(value, Json);
                lock (dataCacheLock)
                {
                    if (pendingWrites.GetValueOrDefault(key) != ticket || CachePath(key) is not string path) return;
                    Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                    File.WriteAllBytes(path + ".tmp", bytes);
                    File.Move(path + ".tmp", path, overwrite: true);
                }
            }
            catch { /* Offline storage is best effort. */ }
            finally
            {
                lock (dataCacheLock)
                    if (pendingWrites.GetValueOrDefault(key) == ticket) pendingWrites.Remove(key);
            }
        }
        if (enqueueCacheWrite is null) _ = Task.Run(Write);
        else enqueueCacheWrite(Write);
    }

    private void ClearDiskCache()
    {
        if (string.IsNullOrWhiteSpace(CacheDirectory)) return;
        try
        {
            if (!Directory.Exists(CacheDirectory)) return;
            foreach (var prefix in new[] { "wc_v1_", "wc_v2_" })
            foreach (var suffix in new[] { ".json", ".json.tmp" })
                foreach (var file in Directory.GetFiles(CacheDirectory, prefix + "*" + suffix))
                {
                    try { File.Delete(file); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                }
        }
        catch { }
    }

    private bool TryReadCache<T>(string key, out T value, out bool expired) where T : class
    {
        HydrateDiskCache();
        lock (dataCacheLock)
        {
            if (dataCache.TryGetValue(key, out var entry) && entry.Value is T typed)
            {
                value = typed;
                expired = entry.ExpiresAt <= DateTimeOffset.UtcNow;
                return true;
            }
        }
        value = default!;
        expired = true;
        return false;
    }

    private void StoreCache<T>(CancellationToken owner, string key, T value, TimeSpan ttl, bool persist = true, object? revision = null) where T : class
    {
        lock (dataCacheLock)
        {
            owner.ThrowIfCancellationRequested();
            if (revision is not null && readRevisions.GetValueOrDefault(key) != revision)
                throw new CacheInvalidatedException();
            if (revision is null) readRevisions.Remove(key);
            dataCache[key] = (value, DateTimeOffset.UtcNow.Add(ttl));
            if (persist) WriteDisk(key, value);
        }
    }

    private void RemoveCache(params string[] keys)
    {
        lock (dataCacheLock)
        {
            foreach (var key in keys)
            {
                dataCache.Remove(key);
                readRevisions.Remove(key);
                pendingWrites.Remove(key);
                if (CachePath(key) is string path)
                {
                    try { File.Delete(path); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                }
            }
        }
    }

    public bool TryCachedCourseCollection(out CourseList result, out bool expired) => TryReadCache("courses", out result, out expired);
    public bool TryCachedCourses(out List<Course> result, out bool expired)
    {
        if (TryReadCache<CourseList>("courses", out var list, out expired)) { result = list.Data; return true; }
        result = [];
        return false;
    }
    public bool TryCachedScheduleSettings(out ScheduleSettings result, out bool expired) => TryReadCache("settings", out result, out expired);
    public bool TryCachedAssignments(string status, out List<Assignment> result, out bool expired) => TryReadCache($"assignments_{status}", out result, out expired);
    public bool TryCachedTasks(out List<PersonalTask> result, out bool expired)
    {
        lock (dataCacheLock)
        {
            LoadJournal();
            return TryReadCache("tasks", out result, out expired);
        }
    }
    public bool TryCachedProfile(out Profile result, out bool expired) => TryReadCache("profile", out result, out expired);
    public bool TryCachedNotifications(out NotificationPreferences result, out bool expired) => TryReadCache("notifications", out result, out expired);
    public bool TryCachedAnnouncements(DateOnly date, out List<Announcement> result, out bool expired) => TryReadCache($"announcements_{date:O}", out result, out expired);

    public void InvalidateAll()
    {
        lock (dataCacheLock)
        {
            // Pull-to-refresh forces a fetch but keeps the last successful snapshot.
            var hadSchedule = cachedScheduleVersion == scheduleVersion;
            var hadLunch = cachedLunchVersion == lunchVersion;
            InvalidateSchedule();
            InvalidateLunch();
            if (hadSchedule) cachedScheduleVersion = scheduleVersion;
            if (hadLunch) cachedLunchVersion = lunchVersion;
            scheduleCacheExpiresAt = lunchCacheExpiresAt = DateTimeOffset.MinValue;
            foreach (var key in dataCache.Keys)
                dataCache[key] = (dataCache[key].Value, DateTimeOffset.MinValue);
            readRevisions.Clear();
        }
    }

    // The schedule page already requested the day, courses, settings, lunch and upcoming work.
    public async Task PrefetchWork()
    {
        var owner = SessionEnded;
        var assignments = TryCachedAssignments("all", out _, out var oldAssignments) && !oldAssignments
            ? Task.CompletedTask : Assignments("all", owner);
        var tasks = TryCachedTasks(out _, out var oldTasks) && !oldTasks
            ? Task.CompletedTask : Tasks(owner);
        var notifications = TryCachedNotifications(out _, out var oldPreferences) && !oldPreferences
            ? Task.CompletedTask : Notifications(owner);
        try { await Task.WhenAll(assignments, tasks, notifications); }
        catch { /* Each page retries missing data when opened. */ }
    }

    public void SetOAuthTokens(OAuthTokens tokens)
    {
        lock (dataCacheLock)
        {
            if (accessToken is not null || RefreshToken is not null) ClearTokens();
            ApplyTokens(tokens);
        }
    }

    private void ApplyTokens(OAuthTokens tokens)
    {
        var previous = cachePrefix;
        var next = PrefixFor(tokens.RefreshToken);
        if (previous != null && next != null && TaskDirectory != null)
            BindCredential(next, JournalKey());
        cachePrefix = next;
        RotateCache(previous);
        accessToken = tokens.AccessToken;
        RefreshToken = tokens.RefreshToken;
        AccessExpiresAt = DateTimeOffset.UtcNow.AddSeconds(tokens.ExpiresIn);
    }

    public void ClearTokens()
    {
        lock (dataCacheLock)
        {
            _ = session.CancelAsync();
            session = new();
            accessToken = RefreshToken = null;
            AccessExpiresAt = null;
            cachePrefix = null;
            DetachJournal();
            InvalidateSchedule();
            InvalidateLunch();
            Volatile.Write(ref scheduleCache, new());
            Volatile.Write(ref lunchCache, []);
            dataCache.Clear();
            pendingWrites.Clear();
            readRevisions.Clear();
            ClearDiskCache();
            diskHydrated = true;
        }
    }

    private async Task<string> AccessToken(CancellationToken owner, CancellationToken ct)
    {
        await refreshLock.WaitAsync(ct);
        try
        {
            string refresh;
            lock (dataCacheLock)
            {
                owner.ThrowIfCancellationRequested();
                ct.ThrowIfCancellationRequested();
                if (RefreshToken is null || AccessExpiresAt > DateTimeOffset.UtcNow.AddMinutes(1))
                    return !string.IsNullOrWhiteSpace(accessToken) ? accessToken
                        : throw new InvalidOperationException("Connect your Next Block account first.");
                refresh = RefreshToken;
            }
            var tokens = await OAuthFlow.Refresh(http, refresh, ct);
            lock (dataCacheLock)
            {
                owner.ThrowIfCancellationRequested();
                ct.ThrowIfCancellationRequested();
                ApplyTokens(tokens);
            }
            try { if (OnTokensChanged is not null) await OnTokensChanged(tokens); }
            catch
            {
                lock (dataCacheLock)
                    if (!owner.IsCancellationRequested && RefreshToken == tokens.RefreshToken) ClearTokens();
                throw;
            }
            owner.ThrowIfCancellationRequested();
            ct.ThrowIfCancellationRequested();
            return tokens.AccessToken;
        }
        finally { refreshLock.Release(); }
    }

    private async Task<T> Send<T>(HttpMethod method, string path, object? body = null, CancellationToken cancellationToken = default, CancellationToken? sessionOwner = null)
    {
        var owner = sessionOwner ?? SessionEnded;
        owner.ThrowIfCancellationRequested();
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(owner, cancellationToken);
        cancellationToken = linked.Token;
        var bearer = await AccessToken(owner, cancellationToken);
        using var request = new HttpRequestMessage(method, new Uri(ProductionOrigin, path));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearer);
        if (body is not null) request.Content = JsonContent.Create(body, options: Json);
        using var response = await http.SendAsync(request, cancellationToken);
        owner.ThrowIfCancellationRequested();
        if (!response.IsSuccessStatusCode)
        {
            var errorPayload = SanitizeJsonSurrogates(await response.Content.ReadAsStringAsync(cancellationToken));
            string? message = null;
            try { message = JsonDocument.Parse(errorPayload).RootElement.GetProperty("error").GetString(); }
            catch (JsonException) { }
            catch (KeyNotFoundException) { }
            throw new WickCentralApiException((int)response.StatusCode, message ?? $"Next Block returned {(int)response.StatusCode}.");
        }
        var bodyJson = SanitizeJsonSurrogates(await response.Content.ReadAsStringAsync(cancellationToken));
        owner.ThrowIfCancellationRequested();
        return JsonSerializer.Deserialize<T>(bodyJson, Json)
            ?? throw new InvalidDataException("Next Block returned an empty response.");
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

    public async Task<Profile> Profile(CancellationToken ct = default)
    {
        var owner = SessionEnded;
        var data = (await Send<Envelope<Profile>>(HttpMethod.Get, "api/v1/me", cancellationToken: ct)).Data;
        lock (dataCacheLock)
        {
            owner.ThrowIfCancellationRequested();
            BindAccount(data.Id);
            StoreCache(owner, "profile", data, TimeSpan.FromMinutes(10));
        }
        return data;
    }
    public void InvalidateSchedule() => Interlocked.Increment(ref scheduleVersion);
    public void InvalidateLunch() => Interlocked.Increment(ref lunchVersion);

    public bool TryCachedDays(DateOnly date, int days, out List<SchoolDay> result, out bool expired)
    {
        HydrateDiskCache();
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
        var owner = SessionEnded;
        using var load = CancellationTokenSource.CreateLinkedTokenSource(owner, ct);
        ct = load.Token;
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
                owner.ThrowIfCancellationRequested();
                var version = Volatile.Read(ref scheduleVersion);
                if (cachedScheduleVersion == version && scheduleCacheStart == windowStart &&
                    scheduleCacheExpiresAt > DateTimeOffset.UtcNow &&
                    Enumerable.Range(0, days).All(offset => scheduleCache.ContainsKey(date.AddDays(offset))))
                    return Enumerable.Range(0, days).Select(offset => scheduleCache[date.AddDays(offset)]).ToList();

                var fetched = await FetchDays(windowStart, 21, ct);
                if (version != Volatile.Read(ref scheduleVersion)) continue;
                if (fetched.Count != 21 || fetched.Where((day, index) => day.Date != windowStart.AddDays(index).ToString("O")).Any())
                    throw new InvalidDataException("Next Block returned an incomplete schedule.");
                var snapshot = new Dictionary<DateOnly, SchoolDay>();
                for (var index = 0; index < fetched.Count; index++) snapshot[windowStart.AddDays(index)] = fetched[index];
                lock (dataCacheLock)
                {
                    owner.ThrowIfCancellationRequested();
                    scheduleCacheStart = windowStart;
                    scheduleCacheExpiresAt = DateTimeOffset.UtcNow.AddMinutes(5);
                    Volatile.Write(ref scheduleCache, snapshot);
                    cachedScheduleVersion = version;
                    WriteDisk("schedule", new DiskScheduleSnapshot(windowStart.ToString("O"), fetched));
                }
            }
        }
        finally { scheduleLock.Release(); }
    }

    private async Task<List<SchoolDay>> FetchDays(DateOnly date, int days, CancellationToken ct) =>
        (await Send<Envelope<List<SchoolDay>>>(HttpMethod.Get, $"api/v1/schedule?start={date:O}&days={days}", cancellationToken: ct)).Data;
    public async Task<SchoolDay> Day(DateOnly date, CancellationToken ct = default) => (await Days(date, 1, ct)).Single();
    public async Task<CourseList> CourseCollection(CancellationToken ct = default)
    {
        var (owner, revision) = BeginRead("courses");
        var data = await Send<CourseList>(HttpMethod.Get, "api/v1/courses?limit=500", cancellationToken: ct, sessionOwner: owner);
        StoreCache(owner, "courses", data, TimeSpan.FromMinutes(5), revision: revision);
        return data;
    }
    public async Task<List<Course>> Courses(CancellationToken ct = default) => (await CourseCollection(ct)).Data;
    public async Task<ScheduleSettings> GetScheduleSettings(CancellationToken ct = default)
    {
        var (owner, revision) = BeginRead("settings");
        var data = (await Send<Envelope<ScheduleSettings>>(HttpMethod.Get, "api/v1/settings", cancellationToken: ct, sessionOwner: owner)).Data;
        StoreCache(owner, "settings", data, TimeSpan.FromMinutes(5), revision: revision);
        return data;
    }
    public Task<ScheduleSettings> SetLunchOrder(DateOnly date, string? order, CancellationToken ct = default) =>
        UpdateScheduleSettings(new { lunchOrderEdit = new { date = date.ToString("O"), order } }, ct);

    public async Task<ScheduleSettings> UpdateScheduleSettings(object patch, CancellationToken ct = default)
    {
        var owner = SessionEnded;
        var result = (await Send<Envelope<ScheduleSettings>>(HttpMethod.Patch, "api/v1/settings", patch, ct)).Data;
        StoreCache(owner, "settings", result, TimeSpan.FromMinutes(5));
        RemoveCache("courses");
        InvalidateSchedule();
        return result;
    }
    public async Task SetCourseBlock(string id, string? block, CancellationToken ct = default)
    {
        await Send<Envelope<JsonElement>>(HttpMethod.Patch, $"api/v1/courses/{Uri.EscapeDataString(id)}", new { block = block ?? "" }, ct);
        RemoveCache("courses");
        InvalidateSchedule();
    }
    public async Task SetCourseVisibility(string id, string visibility, CancellationToken ct = default)
    {
        await Send<Envelope<JsonElement>>(HttpMethod.Patch, $"api/v1/courses/{Uri.EscapeDataString(id)}", new { disposition = visibility }, ct);
        lock (dataCacheLock)
        {
            Interlocked.Increment(ref visibilityVersion);
            RemoveCache("courses", "assignments_all", "assignments_upcoming");
            InvalidateSchedule();
        }
    }
    private sealed record PageMeta(int Count);
    private sealed record WorkPage<T>(List<T> Data, PageMeta? Meta);

    private async Task<List<T>> AllWork<T>(string route, CancellationToken owner, CancellationToken ct)
    {
        var rows = new List<T>();
        while (rows.Count <= 10000)
        {
            var path = rows.Count == 0 ? route : $"{route}&offset={rows.Count}";
            var page = await Send<WorkPage<T>>(HttpMethod.Get, path, cancellationToken: ct, sessionOwner: owner);
            rows.AddRange(page.Data);
            if (page.Data.Count == 0 || (page.Meta is null ? page.Data.Count < 500 : rows.Count >= page.Meta.Count))
                break;
        }
        return rows;
    }

    public async Task<List<Assignment>> Assignments(CancellationToken ct = default) => await Assignments("upcoming", ct);
    public async Task<List<Assignment>> Assignments(string status, CancellationToken ct = default)
    {
        var key = $"assignments_{status}";
        var (owner, revision) = BeginRead(key);
        var data = await AllWork<Assignment>($"api/v1/assignments?status={Uri.EscapeDataString(status)}&limit=500", owner, ct);
        data.RemoveAll(item => !item.Visible);
        StoreCache(owner, key, data, TimeSpan.FromMinutes(3), revision: revision);
        return data;
    }
    public async Task<List<PersonalTask>> Tasks(CancellationToken ct = default)
    {
        var (owner, revision) = BeginRead("tasks");
        if (TaskDirectory != null)
        {
            await SyncTasks();
            lock (dataCacheLock)
            {
                owner.ThrowIfCancellationRequested();
                revision = BeginRead("tasks").Revision;
            }
        }
        List<PersonalTask> data;
        try { data = await AllWork<PersonalTask>("api/v1/tasks?limit=500", owner, ct).ConfigureAwait(false); }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException or WickCentralApiException { StatusCode: >= 500 })
        {
            owner.ThrowIfCancellationRequested();
            ct.ThrowIfCancellationRequested();
            lock (dataCacheLock)
            {
                owner.ThrowIfCancellationRequested();
                if (journal is { Changes.Count: > 0 }) return journal.Rows;
            }
            throw;
        }
        lock (dataCacheLock)
        {
            owner.ThrowIfCancellationRequested();
            ct.ThrowIfCancellationRequested();
            if (readRevisions.GetValueOrDefault("tasks") != revision) throw new CacheInvalidatedException();
            var pending = journal is { Changes.Count: > 0 };
            if (pending) data = OverlayChanges(data, journal!);
            if (journal != null && !journal.Rows.SequenceEqual(data)) SaveJournal(new(data, journal.Changes));
            StoreCache(owner, "tasks", data, pending ? TimeSpan.Zero : TimeSpan.FromMinutes(3), revision: revision);
        }
        return data;
    }
    public async Task<PersonalTask> SetTaskDone(string id, bool done, CancellationToken ct = default)
    {
        if (TaskDirectory != null)
            return await QueueChange(id, "patch", new() { ["done"] = done }, ct);
        var data = (await Send<Envelope<PersonalTask>>(HttpMethod.Patch, $"api/v1/tasks/{Uri.EscapeDataString(id)}", new { done }, ct)).Data;
        RemoveCache("tasks");
        return data;
    }
    public async Task SaveTaskDetails(PersonalTask? original, string title, DateOnly? date, TimeOnly? time, int? estimate, bool done, CancellationToken ct = default, string? notes = null, bool? notify = null)
    {
        var fields = new Dictionary<string, object?>();
        if (original?.Title != title) fields["title"] = title;
        var day = date?.ToString("O");
        var clock = date is null ? null : time?.ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture);
        if (day != original?.DueDate) fields["due_date"] = day;
        if (clock != original?.DueTime) fields["due_time"] = clock;
        if (original?.EstimateMinutes != estimate) fields["estimate_minutes"] = estimate;
        if (original?.Done != done) fields["done"] = done;
        if (notes is not null && notes != (original?.Notes ?? "")) fields["notes"] = notes;
        var reminder = date is not null && (notify ?? original?.Notify ?? false);
        if (reminder != (original?.Notify ?? false)) fields["notify"] = reminder;
        if (fields.Count == 0) return;
        if (TaskDirectory != null)
        {
            if (title.Length > 300 || notes?.Length > 2000)
                throw new ArgumentException("Use up to 300 characters for the title and 2,000 for notes.");
            var id = original?.Id ?? Guid.NewGuid().ToString();
            if (original == null) fields["client_id"] = id;
            await QueueChange(id, original == null ? "create" : "patch", fields, ct);
            return;
        }
        var route = original is null ? "api/v1/tasks" : $"api/v1/tasks/{Uri.EscapeDataString(original.Id)}";
        await Send<Envelope<PersonalTask>>(original is null ? HttpMethod.Post : HttpMethod.Patch, route, fields, ct);
        RemoveCache("tasks");
    }

    public async Task SetAssignmentEstimate(Assignment item, int? minutes, CancellationToken ct = default)
    {
        await Send<Envelope<JsonElement>>(HttpMethod.Patch, $"api/v1/assignments/{Uri.EscapeDataString(item.CourseId)}/{Uri.EscapeDataString(item.Id)}/estimate", new { estimate_minutes = minutes }, ct);
        RemoveCache("assignments_all", "assignments_upcoming");
    }

    public async Task DeleteTask(string id, CancellationToken ct = default)
    {
        if (TaskDirectory != null)
        {
            await QueueChange(id, "delete", new(), ct);
            return;
        }
        await SendDelete(id, SessionEnded, ct);
        RemoveCache("tasks");
    }

    private async Task SendDelete(string id, CancellationToken owner, CancellationToken ct)
    {
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(owner, ct);
        ct = linked.Token;
        var bearer = await AccessToken(owner, ct);
        using var request = new HttpRequestMessage(HttpMethod.Delete, new Uri(ProductionOrigin, $"api/v1/tasks/{Uri.EscapeDataString(id)}"));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearer);
        using var response = await http.SendAsync(request, ct);
        if (!response.IsSuccessStatusCode) throw new WickCentralApiException((int)response.StatusCode, "Could not delete the task.");
    }
    public async Task SetAssignmentDone(Assignment item, bool done, CancellationToken ct = default)
    {
        await Send<Envelope<JsonElement>>(HttpMethod.Patch, $"api/v1/assignments/{Uri.EscapeDataString(item.CourseId)}/{Uri.EscapeDataString(item.Id)}/completion", new { done }, ct);
        RemoveCache("assignments_all", "assignments_upcoming");
    }
    public Task<List<LunchMenu>> Lunch(DateOnly date, CancellationToken ct = default) => Lunch(date, 7, ct);
    public bool TryCachedLunch(DateOnly date, int days, out List<LunchMenu> result, out bool expired)
    {
        HydrateDiskCache();
        var snapshot = Volatile.Read(ref lunchCache);
        expired = lunchCacheExpiresAt <= DateTimeOffset.UtcNow;
        result = [];
        if (days < 1 || cachedLunchVersion != Volatile.Read(ref lunchVersion) ||
            date < lunchCacheStart || date.AddDays(days - 1) > lunchCacheStart.AddDays(20)) return false;
        result = snapshot.Where(menu => SchoolClock.TryParseDate(menu.Date, out var on) && on >= date && on < date.AddDays(days)).ToList();
        return true;
    }

    public async Task<List<LunchMenu>> Lunch(DateOnly date, int days, CancellationToken ct = default)
    {
        var owner = SessionEnded;
        using var load = CancellationTokenSource.CreateLinkedTokenSource(owner, ct);
        ct = load.Token;
        var today = SchoolClock.Today();
        var windowStart = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        if (days < 1 || date < windowStart || date.AddDays(days - 1) > windowStart.AddDays(20))
            return await FetchLunch(date, days, ct);

        await lunchLock.WaitAsync(ct);
        try
        {
            while (true)
            {
                owner.ThrowIfCancellationRequested();
                var version = Volatile.Read(ref lunchVersion);
                if (cachedLunchVersion == version && lunchCacheStart == windowStart && lunchCacheExpiresAt > DateTimeOffset.UtcNow)
                    return lunchCache.Where(menu => SchoolClock.TryParseDate(menu.Date, out var on) && on >= date && on < date.AddDays(days)).ToList();

                var fetched = await FetchLunch(windowStart, 21, ct);
                if (version != Volatile.Read(ref lunchVersion)) continue;
                lock (dataCacheLock)
                {
                    owner.ThrowIfCancellationRequested();
                    lunchCacheStart = windowStart;
                    lunchCacheExpiresAt = DateTimeOffset.UtcNow.AddMinutes(5);
                    Volatile.Write(ref lunchCache, fetched);
                    cachedLunchVersion = version;
                    WriteDisk("lunch", new DiskLunchSnapshot(windowStart.ToString("O"), fetched));
                }
            }
        }
        finally { lunchLock.Release(); }
    }

    private async Task<List<LunchMenu>> FetchLunch(DateOnly date, int days, CancellationToken ct) =>
        (await Send<Envelope<List<LunchMenu>>>(HttpMethod.Get, $"api/v1/lunch?start={date:O}&days={Math.Clamp(days, 1, 90)}&limit=100", cancellationToken: ct)).Data;
    public Task<System.Text.Json.JsonElement> RegisterNativePush(string installationId, string provider, string token, CancellationToken ct = default) =>
        Send<System.Text.Json.JsonElement>(HttpMethod.Post, "api/v1/notifications/native/register", new { installationId, provider, token }, ct);
    public Task<System.Text.Json.JsonElement> UnregisterNativePush(string installationId, CancellationToken ct = default) =>
        Send<System.Text.Json.JsonElement>(HttpMethod.Post, "api/v1/notifications/native/unregister", new { installationId }, ct);
    public async Task<List<Announcement>> Announcements(DateOnly date, CancellationToken ct = default)
    {
        var owner = SessionEnded;
        var data = (await Send<Envelope<List<Announcement>>>(HttpMethod.Get, $"api/v1/announcements?date={date:O}", cancellationToken: ct)).Data;
        StoreCache(owner, $"announcements_{date:O}", data, TimeSpan.FromMinutes(5), persist: false);
        return data;
    }
    public async Task<NotificationPreferences> Notifications(CancellationToken ct = default)
    {
        var (owner, revision) = BeginRead("notifications");
        var data = (await Send<Envelope<NotificationPreferences>>(HttpMethod.Get, "api/v1/notifications", cancellationToken: ct, sessionOwner: owner)).Data;
        StoreCache(owner, "notifications", data, TimeSpan.FromMinutes(10), revision: revision);
        return data;
    }
    public async Task<NotificationPreferences> SetNotifications(NotificationPreferences value, CancellationToken ct = default)
    {
        var owner = SessionEnded;
        var data = (await Send<Envelope<NotificationPreferences>>(HttpMethod.Patch, "api/v1/notifications", value, ct)).Data;
        StoreCache(owner, "notifications", data, TimeSpan.FromMinutes(10));
        return data;
    }
}

public sealed class CacheInvalidatedException : OperationCanceledException { }

public sealed class WickCentralApiException(int statusCode, string message) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
}
