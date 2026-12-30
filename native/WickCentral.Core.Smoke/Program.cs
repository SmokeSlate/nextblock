using System.Net;
using System.Text;
using System.Security.Cryptography;
using System.Text.Json;
using WickCentral.Core;

if (args is ["--parity"])
{
    Environment.ExitCode = await ParityChecks.Run();
    return;
}

const string instructions = "Read (https://example.com/wiki/Math_(topic)).\nThen visit www.example.org. Ignore javascript:alert(1).";
var parts = AssignmentLinks.Parse(instructions).ToArray();
if (string.Concat(parts.Select(part => part.Text)) != instructions ||
    !parts.Where(part => part.Url is not null).Select(part => part.Url!.AbsoluteUri)
        .SequenceEqual(new[] { "https://example.com/wiki/Math_(topic)", "https://www.example.org/" }))
    throw new Exception("Assignment links did not preserve text or identify the expected HTTP addresses.");

if (args is ["--verify-feed", var feedFile, var platform])
{
    var bytes = await File.ReadAllBytesAsync(feedFile);
    var feedHttp = new HttpClient(new StubHandler(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(bytes) }));
    var checkedFeed = await new UpdateClient(feedHttp, new Uri("https://nextblock.fyi/native-releases/stable.json"))
        .Check(platform, "0.0", 0);
    if (checkedFeed is null) throw new Exception($"Signed feed has no {platform} release");
    Console.WriteLine($"Pinned key verified {checkedFeed.Version} ({checkedFeed.Build}).");
    return;
}

var requests = new List<HttpRequestMessage>();
var requestBodies = new List<string>();
var api = new WickCentralApi(new HttpClient(new StubHandler(request =>
{
    requests.Add(request);
    if (request.Content is not null) requestBodies.Add(request.Content.ReadAsStringAsync().GetAwaiter().GetResult());
    var path = request.RequestUri!.PathAndQuery;
    var json = path switch
    {
        "/api/v1/announcements?date=2026-11-09" => """{"data":[]}""",
        "/api/v1/me" => """{"data":{"name":"Student","email":"student@example.com","bridgeState":"healthy","syncError":null}}""",
        "/api/v1/schedule?start=2026-11-09&days=1" => """{"data":[{"date":"2026-11-09","open":true,"reason":"","rotationIndex":2,"slots":[{"label":"Math","start":"08:10","end":"09:10","type":"class","block":"A","containsLunch":true}]}]}""",
        "/api/v1/courses?limit=500" => """{"data":[{"id":"course-1","name":"Math","section":"1","room":"B12","block":"A","url":"https://classroom.google.com/c/1","source":"classroom","visibility":"visible"}]}""",
        "/api/v1/settings" when request.Method == HttpMethod.Patch => """{"data":{"blockNames":{},"rooms":{},"lunchOrderDays":{"2026-11-09":"eat_then_meet"}}}""",
        "/api/v1/settings" => """{"data":{"blockNames":{},"rooms":{},"lunchOrderDays":{}}}""",
        "/api/v1/courses/course-1" when request.Method == HttpMethod.Patch => """{"data":{"id":"course-1","name":"Math"}}""",
        "/api/v1/tasks?limit=500" when request.Method == HttpMethod.Get => """{"data":[{"id":"task-1","title":"Read","due_date":"2026-11-09","due_time":"15:45","estimate_minutes":25,"done":false}]}""",
        "/api/v1/assignments?status=all&limit=500" => """{"data":[{"id":"1","course_id":"course-1","title":"Review","course_name":"Math","estimate_minutes":35}]}""",
        "/api/v1/assignments/course-1/1/estimate" when request.Method == HttpMethod.Patch => """{"data":{"estimate_minutes":null}}""",
        "/api/v1/tasks/task-1" when request.Method == HttpMethod.Patch => """{"data":{"id":"task-1","title":"Read","due_date":null,"done":true}}""",
        _ => throw new Exception($"Unexpected request: {request.Method} {path}")
    };
    return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
})));

api.Token = "wc_pat_test";
if ((await api.Profile()).Name != "Student") throw new Exception("Profile mapping failed");
var day = await api.Day(new DateOnly(2026, 11, 9));
if (day.RotationIndex != 2 || day.Slots.Single().Block != "A" || !day.Slots.Single().ContainsLunch) throw new Exception("Schedule mapping failed");
var courses = await api.Courses();
var settings = await api.GetScheduleSettings();
if (courses.Single().Source != "classroom" || courses.Single().Visibility != "visible") throw new Exception("Course mapping failed");
var (className, room) = ScheduleDisplay.For(day.Slots.Single(), courses, settings);
if (className != "Math" || room != "B12") throw new Exception("Schedule did not resolve the imported class");
var custom = ScheduleDisplay.For(day.Slots.Single(), courses, new ScheduleSettings(new() { ["A"] = "Algebra" }, new() { ["A"] = "C4" }));
if (custom != ("Algebra", "C4")) throw new Exception("Schedule did not honor custom block details");
var duplicate = ScheduleDisplay.For(day.Slots.Single(), courses.Concat(courses).ToList(), settings);
if (duplicate.Name != "Block A") throw new Exception("Schedule chose an ambiguous class");
var lunchDays = new Dictionary<string, string> { ["2026-11-09"] = "eat_then_meet" };
var lunchSettings = await api.UpdateScheduleSettings(new { lunchOrderDays = lunchDays });
if (lunchSettings.LunchOrderDays?.GetValueOrDefault("2026-11-09") != "eat_then_meet" || !requestBodies.Last().Contains("\"eat_then_meet\"")) throw new Exception("Lunch order update failed");
await api.SetCourseBlock("course-1", "B");
if (!requestBodies.Last().Contains("\"block\":\"B\"")) throw new Exception("Course block update failed");
var task = (await api.Tasks()).Single();
if ((await api.SetTaskDone(task.Id, true)).Done != true) throw new Exception("Task mutation mapping failed");
if (task.EstimateMinutes != 25 || task.DueTime != "15:45") throw new Exception("Task details were lost");
await api.SaveTaskDetails(task, task.Title, new DateOnly(2026,11,9), new TimeOnly(9,30), 25, task.Done);
if (requestBodies.Last() != """{"due_time":"09:30"}""") throw new Exception("A time edit overwrote the day");
await api.SaveTaskDetails(task, task.Title, new DateOnly(2026,11,10), new TimeOnly(15,45), 25, task.Done);
if (requestBodies.Last() != """{"due_date":"2026-11-10"}""") throw new Exception("A day edit overwrote the time");
await api.SaveTaskDetails(task, "Study", new DateOnly(2026,11,9), new TimeOnly(15,45), 25, false);
if (requestBodies.Last() != """{"title":"Study"}""") throw new Exception("Rename should not overwrite time or estimate");
await api.SaveTaskDetails(task, task.Title, null, null, null, task.Done);
if (!requestBodies.Last().Contains("\"estimate_minutes\":null") || !requestBodies.Last().Contains("\"due_time\":null")) throw new Exception("Clearing task details failed");
var assignment = (await api.Assignments("all")).Single();
if (assignment.EstimateMinutes != 35) throw new Exception("Assignment estimate missing");
await api.SetAssignmentEstimate(assignment, 55);
if (requestBodies.Last() != """{"estimate_minutes":55}""") throw new Exception("Changing assignment estimate failed");
await api.SetAssignmentEstimate(assignment, null);
if (requestBodies.Last() != """{"estimate_minutes":null}""") throw new Exception("Clearing assignment estimate failed");
if (requests.Any(request => request.Headers.Authorization?.ToString() != "Bearer wc_pat_test")) throw new Exception("Missing bearer authentication");
await api.SaveTaskDetails(task, task.Title, new DateOnly(2026, 11, 10), new TimeOnly(8, 30), 50, false, notes: "Review notes", notify: true);
using (var update = JsonDocument.Parse(requestBodies.Last()))
{
    var data = update.RootElement;
    if (data.GetProperty("due_time").GetString() != "08:30" || data.GetProperty("estimate_minutes").GetInt32() != 50 ||
        !data.GetProperty("notify").GetBoolean() || data.GetProperty("notes").GetString() != "Review notes")
        throw new Exception("Editing a timed reminder failed");
}
await api.SaveTaskDetails(task with { Notify = true }, task.Title, null, null, null, false);
if (!requestBodies.Last().Contains("\"notify\":false")) throw new Exception("Removing a deadline should clear its reminder");

var manualBlock = "A";
var paged = new WickCentralApi(new HttpClient(new StubHandler(request =>
{
    var path = request.RequestUri!.PathAndQuery;
    string body;
    if (path == "/api/v1/courses?limit=500")
        body = JsonSerializer.Serialize(new { data = new[] { new { id = "manual:1", name = "Studio", block = manualBlock, source = "manual" } } });
    else if (path == "/api/v1/settings" && request.Method == HttpMethod.Patch)
    {
        using var update = JsonDocument.Parse(request.Content!.ReadAsStringAsync().GetAwaiter().GetResult());
        manualBlock = update.RootElement.GetProperty("manualClasses")[0].GetProperty("block").GetString()!;
        body = """{"data":{"blockNames":{},"rooms":{}}}""";
    }
    else if (path.StartsWith("/api/v1/assignments?") || path.StartsWith("/api/v1/tasks?"))
    {
        var offset = path.Contains("&offset=500") ? 500 : 0;
        var rows = Enumerable.Range(offset, offset == 0 ? 500 : 1)
            .Select(i => new { id = i.ToString(), title = "Item", course_id = "math", done = i < 500, state = i < 500 ? "RETURNED" : "NEW" });
        body = JsonSerializer.Serialize(new { data = rows, meta = new { count = 501 } });
    }
    else throw new Exception("Unexpected page request " + path);
    return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
}))) { Token = "wc_pat_test" };
await paged.Courses();
foreach (var block in new[] { "B", "A" })
{
    if (!paged.TryCachedCourses(out _, out _)) throw new Exception("Expected warm course cache");
    await paged.UpdateScheduleSettings(new { manualClasses = new[] { new ManualClass("manual:1", "Studio", "", block) } });
    if (paged.TryCachedCourses(out _, out _) || (await paged.Courses()).Single().Block != block)
        throw new Exception("A manual block edit left the old course cached");
}
if ((await paged.Assignments("all")).Single(item => item.State == "NEW").Id != "500" ||
    (await paged.Tasks()).Single(item => !item.Done).Id != "500")
    throw new Exception("The last work page is missing");
var today = SchoolClock.Today();
var weekStart = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
var scheduleFetches = 0;
var lunchFetches = 0;
var cacheApiHttp = new HttpClient(new StubHandler(request =>
{
    var path = request.RequestUri!.PathAndQuery;
    if (path == $"/api/v1/schedule?start={weekStart:O}&days=21")
    {
        scheduleFetches++;
        var days = Enumerable.Range(0, 21).Select(offset => new { date = weekStart.AddDays(offset).ToString("O"), open = true, reason = "", rotationIndex = (int?)null, slots = Array.Empty<object>() });
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(JsonSerializer.Serialize(new { data = days }), Encoding.UTF8, "application/json") };
    }
    if (path == $"/api/v1/lunch?start={weekStart:O}&days=21&limit=100")
    {
        lunchFetches++;
        var menus = new[] { new { date = today.ToString("O"), school = "north", summary = "Soup", items = new[] { "Soup" } } };
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(JsonSerializer.Serialize(new { data = menus }), Encoding.UTF8, "application/json") };
    }
    if (path == "/api/v1/settings" && request.Method == HttpMethod.Patch)
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("""{"data":{"blockNames":{},"rooms":{}}}""", Encoding.UTF8, "application/json") };
    throw new Exception($"Unexpected cached request: {request.Method} {path}");
}));
// Thai devices default to the Buddhist calendar. API dates must stay Gregorian.
var savedCulture = System.Globalization.CultureInfo.CurrentCulture;
try
{
    System.Globalization.CultureInfo.CurrentCulture = new System.Globalization.CultureInfo("th-TH");
    var dayOnly = AssignmentDeadline.Parse("2026-09-22");
    if (dayOnly is not { Instant: null } deadline || deadline.Day != new DateOnly(2026, 9, 22) ||
        deadline.Label != "Sep 22" || deadline.WidgetExpiry.AddTicks(1) != new DateTimeOffset(2026, 9, 23, 4, 0, 0, TimeSpan.Zero))
        throw new Exception("An untimed deadline changed day or gained a notification time.");
    var timed = AssignmentDeadline.Parse("2026-09-23T00:00:00Z");
    if (timed?.Day != deadline.Day || timed?.Instant?.Hour != 20 || timed?.Label != "Sep 22, 8:00 PM" ||
        AssignmentDeadline.Parse("2026-02-30") != null || AssignmentDeadline.Parse(null) != null)
        throw new Exception("Invalid or timed assignment deadlines did not preserve school time.");
    await api.Announcements(new DateOnly(2026, 11, 9));
    var calendarApi = new WickCentralApi(cacheApiHttp) { Token = "wc_pat_test" };
    if ((await calendarApi.Day(today)).Date != today.ToString("O") ||
        (await calendarApi.Lunch(today, 1)).Count != 1 ||
        !calendarApi.TryCachedLunch(today, 1, out var cachedMenus, out _) || cachedMenus.Count != 1)
        throw new Exception("The current culture changed a school date.");
}
finally
{
    System.Globalization.CultureInfo.CurrentCulture = savedCulture;
}
scheduleFetches = lunchFetches = 0;
var cacheApi = new WickCentralApi(cacheApiHttp) { Token = "wc_pat_test" };
var firstDay = cacheApi.Day(today);
var secondDay = cacheApi.Day(today.AddDays(1));
var currentWeek = cacheApi.Days(weekStart, 5);
await Task.WhenAll(firstDay, secondDay, currentWeek);
if (scheduleFetches != 1 || firstDay.Result.Date != today.ToString("O") || currentWeek.Result.Count != 5)
    throw new Exception("The two-week schedule cache did not reuse one fetch");
if (!cacheApi.TryCachedDays(today.AddDays(1), 1, out var instantDay, out var expired) ||
    expired || instantDay.Single().Date != today.AddDays(1).ToString("O") || scheduleFetches != 1)
    throw new Exception("Day switching did not read the cache synchronously");
await cacheApi.UpdateScheduleSettings(new { blockNames = new Dictionary<string, string>() });
if (cacheApi.TryCachedDays(today, 1, out _, out _)) throw new Exception("A schedule edit left stale days available");
await cacheApi.Day(today);
if (scheduleFetches != 2) throw new Exception("A schedule edit did not invalidate the cached days");
cacheApi.InvalidateSchedule();
await cacheApi.Day(today);
if (scheduleFetches != 3) throw new Exception("Refresh did not invalidate the cached days");
var lunchToday = cacheApi.Lunch(today, 1);
var lunchTomorrow = cacheApi.Lunch(today.AddDays(1), 1);
await Task.WhenAll(lunchToday, lunchTomorrow);
if (lunchFetches != 1 || lunchToday.Result.Single().Summary != "Soup" || lunchTomorrow.Result.Count != 0 ||
    !cacheApi.TryCachedLunch(today, 1, out var instantLunch, out var lunchExpired) || lunchExpired || instantLunch.Count != 1)
    throw new Exception("Lunch menus were not available from one cached fetch");
cacheApi.InvalidateLunch();
if (cacheApi.TryCachedLunch(today, 1, out _, out _)) throw new Exception("Lunch refresh left stale menus available");
await cacheApi.Lunch(today, 1);
if (lunchFetches != 2) throw new Exception("Lunch refresh did not fetch fresh menus");
var authorization = OAuthFlow.Begin(OAuthFlow.MobileRedirect);
var authorizationQuery = authorization.Url.Query;
var expectedChallenge = Convert.ToBase64String(SHA256.HashData(Encoding.ASCII.GetBytes(authorization.Verifier))).TrimEnd('=').Replace('+', '-').Replace('/', '_');
if (!authorizationQuery.Contains("code_challenge=" + expectedChallenge) || !authorizationQuery.Contains("code_challenge_method=S256")) throw new Exception("PKCE authorization request failed");
var oauthHttp = new HttpClient(new StubHandler(request =>
{
    var form = request.Content!.ReadAsStringAsync().GetAwaiter().GetResult();
    if (request.RequestUri!.AbsolutePath != "/oauth/token" || !form.Contains("code_verifier=" + authorization.Verifier)) throw new Exception("OAuth code exchange failed");
    return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("""{"access_token":"wc_oat_test","refresh_token":"wc_ort_test","expires_in":900,"token_type":"Bearer"}""", Encoding.UTF8, "application/json") };
}));
var oauthTokens = await OAuthFlow.Exchange(oauthHttp, authorization, "wc_oc_test", authorization.State);
if (oauthTokens.AccessToken != "wc_oat_test" || oauthTokens.RefreshToken != "wc_ort_test") throw new Exception("OAuth token mapping failed");
try { await OAuthFlow.Exchange(oauthHttp, authorization, "wc_oc_test", "wrong-state"); throw new Exception("OAuth state validation failed"); }
catch (InvalidOperationException error) when (error.Message == "OAuth state did not match.") { }
using var releaseKey = ECDsa.Create(ECCurve.NamedCurves.nistP256);
var publicKey = releaseKey.ExportSubjectPublicKeyInfoPem();
var download = Encoding.UTF8.GetBytes("verified native installer bytes");
var updateArtifact = new UpdateArtifact("https://nextblock.fyi/native-releases/test.exe", Convert.ToHexString(SHA256.HashData(download)), download.Length);
var updateRelease = new UpdateRelease("1.0.1", 2, "A faster schedule.", new() { ["windows"] = updateArtifact });
var updatePayload = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(updateRelease));
var updateSignature = releaseKey.SignData(updatePayload, HashAlgorithmName.SHA256, DSASignatureFormat.Rfc3279DerSequence);
var envelope = JsonSerializer.Serialize(new UpdateEnvelope(Convert.ToBase64String(updatePayload), Convert.ToBase64String(updateSignature)));
var releaseHttp = new HttpClient(new StubHandler(request => request.RequestUri!.AbsolutePath.EndsWith(".json")
    ? new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(envelope, Encoding.UTF8, "application/json") }
    : new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(download) }));
var updates = new UpdateClient(releaseHttp, new Uri("https://nextblock.fyi/native-releases/stable.json"), publicKey);
if ((await updates.Check("windows", "1.0", 1))?.Version != "1.0.1" ||
    await updates.Check("windows", "1.0.1", 2) is not null || await updates.Check("windows", "1.0", 2) is not null)
    throw new Exception("Update version comparison failed");
var updatePath = Path.Combine(Path.GetTempPath(), "wickcentral-update-smoke-" + Guid.NewGuid() + ".exe");
try
{
    await updates.Download(updateArtifact, updatePath);
    if (!File.ReadAllBytes(updatePath).SequenceEqual(download)) throw new Exception("Verified update download failed");
    var badArtifact = updateArtifact with { Sha256 = new string('0', 64) };
    try { await updates.Download(badArtifact, updatePath); throw new Exception("Corrupt update was accepted"); }
    catch (InvalidDataException) { }
}
finally { File.Delete(updatePath); }
var forgedEnvelope = JsonSerializer.Serialize(new UpdateEnvelope(Convert.ToBase64String(Encoding.UTF8.GetBytes("{}")), Convert.ToBase64String(updateSignature)));
var forgedHttp = new HttpClient(new StubHandler(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(forgedEnvelope, Encoding.UTF8, "application/json") }));
try { await new UpdateClient(forgedHttp, new Uri("https://nextblock.fyi/native-releases/stable.json"), publicKey).Check("windows", "1.0", 1); throw new Exception("Forged update feed was accepted"); }
catch (InvalidDataException) { }
var surrogateLunchApi = new WickCentralApi(new HttpClient(new StubHandler(_ => new HttpResponseMessage(HttpStatusCode.OK)
{
    Content = new StringContent(
        """{"data":[{"date":"2026-12-16","school":"north","summary":"🍲 Soup, \ud83e\udd6a Sandwich, \ud83e… +2 more","items":["🍲 Soup","🥪 Sandwich"]}]}""",
        Encoding.UTF8, "application/json")
}))) { Token = "wc_pat_test" };
var surrogateLunch = (await surrogateLunchApi.Lunch(new DateOnly(2026, 12, 16), 1)).Single();
if (surrogateLunch.Summary != "🍲 Soup, 🥪 Sandwich, … +2 more" || surrogateLunch.Items?.Count != 2)
    throw new Exception($"Lone surrogate lunch payload failed to sanitize: {surrogateLunch.Summary}");
if (WickCentralApi.SanitizeJsonSurrogates("""{"text":"\\ud83e"}""") != """{"text":"\\ud83e"}""")
    throw new Exception("Escaped backslash before surrogate text was corrupted");
if (await updates.Check("windows", "1.0.1.1", 1) is null)
    throw new Exception("A newer build of the same Windows display version was skipped.");
if (await updates.Check("windows", "1.0.1", 2) is not null)
    throw new Exception("The installed Windows release was offered again.");

static HttpResponseMessage Response(string json) => new(HttpStatusCode.OK)
{
    Content = new StringContent(json, Encoding.UTF8, "application/json")
};

foreach (var approve in new[] { false, true })
{
    var store = new TestSecrets();
    var client = new WickCentralApi(new HttpClient(new StubHandler(_ => Response("""{"data":{"id":"new"}}"""))));
    var signIn = new NativeSignIn(client, new CredentialStore(store));
    var approval = new TaskCompletionSource<OAuthTokens>(TaskCreationOptions.RunContinuationsAsynchronously);
    var saves = 0;
    client.OnTokensChanged = _ => { saves++; return Task.CompletedTask; };
    var pending = signIn.WithSchool(_ => approval.Task);
    if (await signIn.WithToken("blocked") || client.Token != null) throw new Exception("Two sign-ins overlapped");
    signIn.Cancel();
    // Simulate an external session replacement, even if the provider ignores cancellation.
    client.Token = "replacement";
    if (approve) approval.SetResult(new OAuthTokens("old", "refresh", 900, "Bearer"));
    else approval.SetException(new TimeoutException());
    if (await pending || signIn.Busy || client.Token != "replacement" || saves != 0)
        throw new Exception("A stale school attempt replaced or cleared a newer login");
    client.ClearTokens();
    if (!await signIn.WithToken("personal") || await store.GetAsync("wickcentral.apiToken") != "personal")
        throw new Exception("Could not connect with a token after cancellation");
    client.ClearTokens();
    if (!await signIn.WithSchool(_ => Task.FromResult(new OAuthTokens("school", "refresh", 900, "Bearer")))
        || client.Token != "school" || saves != 1) throw new Exception("School sign-in did not commit exactly once");
}

{
    var store = new TestSecrets();
    var client = new WickCentralApi(new HttpClient(new StubHandler(_ => Response("""{"data":{"id":"test"}}"""))));
    var signIn = new NativeSignIn(client, new CredentialStore(store));
    client.OnTokensChanged = async tokens =>
    {
        await store.SetAsync("wickcentral.oauthRefresh", tokens.RefreshToken);
        signIn.Cancel();
    };
    var saved = await signIn.WithSchool(_ => Task.FromResult(new OAuthTokens("school", "refresh", 900, "Bearer")));
    if (saved || client.Token != null || await store.GetAsync("wickcentral.oauthRefresh") != null)
        throw new Exception("Leaving Connect during a credential write preserved an abandoned sign-in");
}

foreach (var pauseAt in new[] { 0, 1 })
{
    var paused = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var resume = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var reads = 0;
    var client = new WickCentralApi(new HttpClient(new DelayedHandler(async request =>
    {
        var index = reads++;
        if (index == pauseAt)
        {
            paused.SetResult();
            await resume.Task; // Simulate a transport that ignores cancellation.
        }
        return Response("""{"data":[{"id":"old","title":"Private","notes":"A"}],"meta":{"count":2}}""");
    }))) { Token = "account-a" };
    var original = client.Tasks();
    await paused.Task.WaitAsync(TimeSpan.FromSeconds(5));
    if (pauseAt == 0) client.ClearTokens();
    client.Token = "account-b";
    resume.SetResult();
    try { await original; throw new Exception("A previous account's tasks crossed a sign-in"); }
    catch (OperationCanceledException) { }
    if (reads != pauseAt + 1 || client.TryCachedTasks(out _, out _))
        throw new Exception("A stale load fetched another page or committed data");
}

{
    var page = new PageReload();
    var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var reads = 0;
    var client = new WickCentralApi(new HttpClient(new DelayedHandler(async _ =>
    {
        var current = ++reads;
        if (current == 1) await release.Task;
        return Response(JsonSerializer.Serialize(new { data = new[] { new { id = "t", title = "Study", done = current > 1 } } }));
    }))) { Token = "test" };
    var displayed = false;
    async Task Render() => displayed = (await client.Tasks()).Single().Done;
    var first = page.Run(Render);
    client.InvalidateAll();
    await page.Run(Render);
    await page.Run(Render);
    release.SetResult();
    await first.WaitAsync(TimeSpan.FromSeconds(5));
    if (reads != 2 || !displayed) throw new Exception("Refresh during Work loading left the old view or did duplicate reads");
}

foreach (var key in new[] { "tasks", "assignments_all", "assignments_upcoming" })
{
    var folder = Directory.CreateTempSubdirectory("nb-revision-");
    try
    {
        var held = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var estimate = 10;
        var client = new WickCentralApi(new HttpClient(new DelayedHandler(async req =>
        {
            if (req.Method == HttpMethod.Patch)
            {
                estimate = 42;
                return Response("""{"data":{}}""");
            }
            var snapshot = estimate;
            if (snapshot == 10) { held.SetResult(); await release.Task; }
            return Response(JsonSerializer.Serialize(new {
                data = new[] { new { id = "t", course_id = "c", title = "Study", estimate_minutes = snapshot } }
            }));
        })), write => write()) { Token = "test", CacheDirectory = folder.FullName };
        var status = key.Split('_').Last();
        async Task<int?> Load() => key == "tasks" ? (await client.Tasks()).Single().EstimateMinutes
            : (await client.Assignments(status)).Single().EstimateMinutes;
        var stale = Load();
        await held.Task.WaitAsync(TimeSpan.FromSeconds(5));
        if (key == "tasks") await client.SaveTaskDetails(task, task.Title, null, null, 42, task.Done);
        else await client.SetAssignmentEstimate(assignment, 42);
        if (await Load() != 42) throw new Exception("Post-edit read failed");
        release.SetResult();
        try { await stale; throw new Exception("A delayed read returned old work"); }
        catch (CacheInvalidatedException) { }
        var fresh = key == "tasks"
            ? client.TryCachedTasks(out var tasks, out _) && tasks.Single().EstimateMinutes == 42
            : client.TryCachedAssignments(status, out var items, out _) && items.Single().EstimateMinutes == 42;
        var disk = File.ReadAllText(Directory.GetFiles(folder.FullName, $"wc_v2_*_{key}.json").Single());
        if (!fresh || !disk.Contains("\"estimate_minutes\":42")) throw new Exception($"Old {key} replaced the latest estimate");
    }
    finally { folder.Delete(true); }
}

var offlineFolder = Directory.CreateTempSubdirectory("nb-offline-");
try
{
    WickCentralApi Restart(string token) => new(new HttpClient(new StubHandler(_ => throw new HttpRequestException("Offline"))))
        { Token = token, CacheDirectory = offlineFolder.FullName };
    var online = new WickCentralApi(cacheApiHttp, write => write()) { Token = "a", CacheDirectory = offlineFolder.FullName };
    await online.Day(today);
    var work = new WickCentralApi(new HttpClient(new StubHandler(_ => Response("""{"data":[{"id":"t","title":"Study"}]}"""))),
        write => write()) { Token = "a", CacheDirectory = offlineFolder.FullName };
    await work.Tasks();
    var offline = Restart("a");
    void CheckSnapshot()
    {
        if (!offline.TryCachedDays(today, 1, out _, out var oldDay) || !oldDay ||
            !offline.TryCachedTasks(out var tasks, out var oldTasks) || !oldTasks || tasks.Single().Title != "Study")
            throw new Exception("Offline refresh lost saved schedule or tasks");
    }
    CheckSnapshot();
    var other = Restart("b");
    var leaked = other.TryCachedTasks(out _, out _) || other.TryCachedDays(today, 1, out _, out _);
    offline.InvalidateAll();
    try { await offline.Tasks(); throw new Exception("Offline request succeeded"); }
    catch (HttpRequestException) { }
    CheckSnapshot();
    if (leaked) throw new Exception("Cache crossed accounts");
    offline.ClearTokens();
    if (Restart("a").TryCachedTasks(out _, out _) || offline.TryCachedDays(today, 1, out _, out _))
        throw new Exception("Logout retained private data");
}
finally { offlineFolder.Delete(true); }

var writes = new Queue<Action>();
var directory = Directory.CreateTempSubdirectory("nb-work-");
try
{
    var delayedDisk = new WickCentralApi(new HttpClient(new StubHandler(_ =>
        Response("""{"data":[{"id":"old","title":"Private","notes":"A"}]}"""))), writes.Enqueue)
        { Token = "account-a", CacheDirectory = directory.FullName };
    await delayedDisk.Tasks();
    if (writes.Count != 1) throw new Exception("Expected one deferred write");
    delayedDisk.ClearTokens();
    delayedDisk.Token = "account-b";
    writes.Dequeue()();
    if (directory.GetFiles().Length != 0 || delayedDisk.TryCachedTasks(out _, out _))
        throw new Exception("A deferred cache write survived sign-out");
}
finally { directory.Delete(true); }

var rotation = new WickCentralApi(new HttpClient(new StubHandler(req =>
    Response(req.RequestUri!.AbsolutePath == "/oauth/token"
        ? """{"access_token":"new","refresh_token":"rotated","expires_in":900,"token_type":"Bearer"}"""
        : """{"data":[]}"""))));
rotation.SetOAuthTokens(new OAuthTokens("old", "refresh", 0, "Bearer"));
var generation = rotation.SessionEnded;
await rotation.Tasks();
if (generation != rotation.SessionEnded || rotation.Token != "new" || !rotation.TryCachedTasks(out _, out _))
    throw new Exception("Token rotation ended the signed-in session");

var rotationFolder = Directory.CreateTempSubdirectory("nb-rotation-");
try
{
    var prefetchReads = 0;
    var client = new WickCentralApi(new HttpClient(new StubHandler(req =>
    {
        Interlocked.Increment(ref prefetchReads);
        return Response(req.RequestUri!.AbsolutePath switch
        {
            "/oauth/token" => """{"access_token":"new","refresh_token":"rotated","expires_in":900,"token_type":"Bearer"}""",
            "/api/v1/notifications" => """{"data":{}}""",
            _ => """{"data":[]}"""
        });
    })), write => write()) { CacheDirectory = rotationFolder.FullName };
    client.SetOAuthTokens(new OAuthTokens("old", "refresh", 900, "Bearer"));
    await client.PrefetchWork();
    await client.PrefetchWork();
    if (prefetchReads != 3 || !client.TryCachedNotifications(out _, out _))
        throw new Exception($"Expected three reads across two prefetches, got {prefetchReads}");
    var restored = new WickCentralApi(new HttpClient(new StubHandler(req =>
        req.RequestUri!.AbsolutePath == "/oauth/token"
            ? Response("""{"access_token":"new","refresh_token":"rotated","expires_in":900,"token_type":"Bearer"}""")
            : throw new HttpRequestException("Offline"))))
        { CacheDirectory = rotationFolder.FullName };
    restored.SetOAuthTokens(new OAuthTokens("old", "refresh", 0, "Bearer"));
    restored.HydrateDiskCache();
    try { await restored.Profile(); } catch (HttpRequestException) { }
    var restarted = new WickCentralApi(new HttpClient()) { CacheDirectory = rotationFolder.FullName };
    restarted.SetOAuthTokens(new OAuthTokens("new", "rotated", 900, "Bearer"));
    if (!restarted.TryCachedTasks(out _, out var stale) || !stale)
        throw new Exception("OAuth rotation lost saved tasks");
}
finally { rotationFolder.Delete(true); }

var disposition = "visible";
var visibilityApi = new WickCentralApi(new HttpClient(new StubHandler(req =>
{
    if (req.Method == HttpMethod.Patch)
    {
        using var payload = JsonDocument.Parse(req.Content!.ReadAsStringAsync().GetAwaiter().GetResult());
        disposition = payload.RootElement.GetProperty("disposition")!.GetString()!;
        return Response("""{"data":{}}""");
    }
    var last = req.RequestUri!.Query.Contains("offset=1");
    return Response(JsonSerializer.Serialize(new {
        data = new[] { new { id = last ? "second" : "first", course_id = last ? "math" : "art",
            course_visibility = last ? disposition : "visible" } }, meta = new { count = 2 }
    }));
}))) { Token = "test" };
foreach (var state in new[] { "visible", "hidden", "visible", "removed" })
{
    await visibilityApi.SetCourseVisibility("math", state);
    foreach (var status in new[] { "all", "upcoming" })
    {
        if (visibilityApi.TryCachedAssignments(status, out _, out _)) throw new Exception("Stale assignment cache");
        var visible = await visibilityApi.Assignments(status);
        if (visible.Count != (state == "visible" ? 2 : 1) || !visible.All(item => item.Visible))
            throw new Exception("Wrong visibility on the second page");
    }
}
var editsFolder = Directory.CreateTempSubdirectory("nb-task-edits-");
try
{
    var online = false;
    var conflict = false;
    var received = new List<string>();
    var ids = new HashSet<string>();
    using var transport = new HttpClient(new DelayedHandler(async request =>
    {
        var route = request.RequestUri!.AbsolutePath;
        if (route == "/oauth/token")
            return Response("""{"access_token":"fresh","refresh_token":"next","expires_in":900,"token_type":"Bearer"}""");
        if (route == "/api/v1/me") return Response("""{"data":{"id":"account-a"}}""");
        if (request.Method == HttpMethod.Delete)
        {
            if (!online) throw new HttpRequestException("Offline delete");
            return new HttpResponseMessage(HttpStatusCode.NotFound);
        }
        var body = JsonDocument.Parse(await request.Content!.ReadAsStringAsync()).RootElement;
        var id = route.Split('/').Last();
        if (request.Method == HttpMethod.Post)
        {
            id = body.GetProperty("client_id").GetString()!;
            ids.Add(id);
            if (!online) throw new HttpRequestException("Lost response");
            if (conflict) return new HttpResponseMessage(HttpStatusCode.Conflict) { Content = new StringContent("{}") };
        }
        received.Add(request.Method + " " + body);
        return Response(JsonSerializer.Serialize(new { data = new PersonalTask(id, "New title", null, true) }));
    }));
    WickCentralApi Client() => new(transport) { TaskDirectory = editsFolder.FullName };
    var writer = Client();
    writer.SetOAuthTokens(new("old", "first", 900, "Bearer"));
    await writer.Profile();
    await writer.SaveTaskDetails(null, "Draft", null, null, null, false);
    if (!writer.TryCachedTasks(out var draft, out _)) throw new Exception("Missing local create");
    var created = draft.Single();
    await writer.SaveTaskDetails(created, "New title", null, null, null, false, notes: "offline");
    await writer.SetTaskDone(created.Id, true);
    await writer.SyncTasks();
    if (writer.PendingTaskChanges != 3 || !ids.SetEquals([created.Id]) || created.Id[14] != '4')
        throw new Exception("Ambiguous creates must retain one UUID");
    writer.ClearTokens();
    writer.Token = "other";
    await writer.SyncTasks();
    if (writer.TryCachedTasks(out _, out _) || writer.PendingTaskChanges != 0) throw new Exception("Account leak");
    var retry = Client();
    retry.SetOAuthTokens(new("expired", "first", 0, "Bearer"));
    await retry.SyncTasks();
    if (retry.RefreshToken != "next" || !retry.TryCachedTasks(out var restored, out _) ||
        restored.Single() is not { Done: true, Title: "New title", Notes: "offline" })
        throw new Exception("Offline edits lost on rotation");
    var rotated = Client();
    rotated.SetOAuthTokens(new("fresh", "next", 900, "Bearer"));
    online = true;
    conflict = true;
    await rotated.SyncTasks();
    if (rotated.PendingTaskChanges != 3 || rotated.TaskSyncError == null || received.Count > 0)
        throw new Exception("Lost failed change or sent dependent patch");
    conflict = false;
    await Task.WhenAll(rotated.SyncTasks(), rotated.SyncTasks());
    if (rotated.PendingTaskChanges != 0 || !ids.SetEquals([created.Id]) || received.Count != 3 ||
        !received[1].Contains("offline") || !received[2].Contains("done"))
        throw new Exception("Out-of-order or duplicate replay");
    online = false;
    await rotated.DeleteTask(created.Id);
    await rotated.SyncTasks();
    if (rotated.PendingTaskChanges != 1) throw new Exception("Offline delete dropped");
    rotated.ClearTokens();
    var signedInAgain = Client();
    signedInAgain.Token = "new-login";
    await signedInAgain.Profile();
    if (signedInAgain.PendingTaskChanges != 1) throw new Exception("Pending delete lost after login");
    online = true;
    await signedInAgain.SyncTasks();
    if (!signedInAgain.TryCachedTasks(out var empty, out _) || empty.Count != 0 || signedInAgain.PendingTaskChanges != 0)
        throw new Exception("Already deleted task returned");
}
finally { editsFolder.Delete(true); }

var replayFolder = Directory.CreateTempSubdirectory("nb-task-replay-");
try
{
    var deletes = 0;
    var denied = true;
    var taskList = """{"data":[{"id":"a","title":"First","done":false},{"id":"b","title":"Second","done":false}]}""";
    using var httpReplay = new HttpClient(new StubHandler(request =>
    {
        if (request.Method == HttpMethod.Get) return Response(taskList);
        if (request.Method == HttpMethod.Delete)
        {
            Interlocked.Increment(ref deletes);
            return new HttpResponseMessage(HttpStatusCode.NoContent);
        }
        return denied ? new HttpResponseMessage(HttpStatusCode.Forbidden) { Content = new StringContent("{}") }
            : Response("""{"data":{"id":"a","title":"First","done":true}}""");
    }));
    var client = new WickCentralApi(httpReplay) { Token = "device", TaskDirectory = replayFolder.FullName };
    await client.Tasks();
    await client.SetTaskDone("a", true);
    await client.DeleteTask("b");
    await client.SyncTasks();
    if (deletes != 1 || client.PendingTaskChanges != 1 || client.TaskSyncError == null)
        throw new Exception("Forbidden edit blocked an unrelated task deletion");
    denied = false;
    await client.SyncTasks();
    taskList = """{"data":[{"id":"a","title":"First","done":true}]}""";
    var file = replayFolder.GetFiles("*.json").Single(f => Guid.TryParse(Path.GetFileNameWithoutExtension(f.Name), out _));
    file.LastWriteTimeUtc = DateTime.UtcNow.AddDays(-1);
    var before = File.GetLastWriteTimeUtc(file.FullName);
    await client.Tasks();
    if (File.GetLastWriteTimeUtc(file.FullName) != before)
        throw new Exception("Unchanged task list rewrote the offline journal");
    taskList = """{"data":[{"id":"a","title":"Updated","done":true}]}""";
    await client.Tasks();
    var restarted = new WickCentralApi(httpReplay) { Token = "device", TaskDirectory = replayFolder.FullName };
    if (!restarted.TryCachedTasks(out var rows, out _) || rows.Single().Title != "Updated")
        throw new Exception("Changed task list did not survive restart");
}
finally { replayFolder.Delete(true); }

var pendingFolder = Directory.CreateTempSubdirectory("pending-");
try
{
    var offline = false;
    var taskList = """{"data":[{"id":"a","title":"Missing"},{"id":"b","title":"Before"},{"id":"c","title":"Delete"}]}""";
    using var transport = new HttpClient(new StubHandler(request =>
    {
        if (offline) throw new HttpRequestException("offline");
        if (request.Method == HttpMethod.Get) return Response(taskList);
        return new HttpResponseMessage(request.RequestUri!.AbsolutePath.EndsWith("/a") ?
            HttpStatusCode.NotFound : HttpStatusCode.Forbidden) { Content = new StringContent("{}") };
    }));
    WickCentralApi Restart() => new(transport) { Token = "fixture", TaskDirectory = pendingFolder.FullName };
    var client = Restart();
    await client.Tasks();
    await client.SetTaskDone("a", true);
    await client.SetTaskDone("b", true);
    await client.DeleteTask("c");
    await client.SyncTasks();
    taskList = """{"data":[{"id":"b","title":"New title"},{"id":"c","title":"Delete"},{"id":"d","title":"New task"}]}""";
    var rows = await client.Tasks();
    if (!rows.Any(t => t.Id == "a" && t.Done) || !rows.Any(t => t.Id == "d") || rows.Any(t => t.Id == "c") ||
        !rows.Any(t => t.Id == "b" && t.Done && t.Title == "New title") || client.PendingTaskChanges != 3)
        throw new Exception("Pending task edits masked remote changes or a deletion came back");
    var retry = Restart();
    offline = true;
    if (!(await retry.Tasks()).SequenceEqual(rows) || retry.PendingTaskChanges != 3)
        throw new Exception("Offline restart lost merged tasks or pending edits");
    offline = false;
    await retry.Tasks();
    var rejected = retry.RejectedTasks.Single(t => t.Id == "a");
    offline = true;
    try { await retry.DiscardRejectedTask(rejected); throw new Exception("Discard without a fresh copy"); }
    catch (HttpRequestException) { }
    if (retry.PendingTaskChanges != 3) throw new Exception("Read failure dropped pending changes");
    offline = false;
    await retry.DiscardRejectedTask(rejected);
    var restored = Restart();
    if (!restored.TryCachedTasks(out var copy, out _) || restored.PendingTaskChanges != 2 ||
        copy.Any(t => t.Id is "a" or "c") || !copy.Any(t => t.Id == "b" && t.Done))
        throw new Exception("Discard affected unrelated edits");
    var stale = retry.RejectedTasks.Single(t => t.Id == "b");
    await retry.SetTaskDone("b", false);
    await retry.SyncTasks();
    try { await retry.DiscardRejectedTask(stale); throw new Exception("Stale confirmation lost newer edits"); }
    catch (InvalidOperationException) { }
    if (retry.PendingTaskChanges != 3) throw new Exception("Stale discard modified the journal");
}
finally { pendingFolder.Delete(true); }

{
    var patches = new List<JsonElement>();
    using var httpLunch = new HttpClient(new AsyncStubHandler(async (request, ct) =>
    {
        if (request.Method != HttpMethod.Patch || request.RequestUri!.AbsolutePath != "/api/v1/settings")
            throw new Exception("Unexpected lunch request");
        patches.Add(JsonSerializer.Deserialize<JsonElement>(await request.Content!.ReadAsStringAsync(ct)));
        return Response("""{"data":{"lunchOrderDays":{"2026-09-10":"eat_then_meet"}}}""");
    }));
    var client = new WickCentralApi(httpLunch) { Token = "lunch" };
    var date = new DateOnly(2026,9,9);
    await client.SetLunchOrder(date, "meet_then_eat");
    await client.SetLunchOrder(date, null);
    if (patches.Any(p => p.EnumerateObject().Count() != 1 ||
            p.GetProperty("lunchOrderEdit").GetProperty("date").GetString() != "2026-09-09") ||
        patches[0].GetProperty("lunchOrderEdit").GetProperty("order").GetString() != "meet_then_eat" ||
        patches[1].GetProperty("lunchOrderEdit").GetProperty("order").ValueKind != JsonValueKind.Null ||
        !client.TryCachedScheduleSettings(out var saved, out _) || saved.LunchOrderDays?["2026-09-10"] != "eat_then_meet")
        throw new Exception("Lunch edits must only change the selected date");
    var fixedDay = JsonSerializer.Deserialize<SchoolDay>("""{"date":"2027-01-19","fixedLunchOrder":true,"slots":[]}""");
    if (fixedDay?.FixedLunchOrder != true) throw new Exception("Fixed lunch order was ignored");
}

Console.WriteLine("Native API client protocol checks passed.");

sealed class TestSecrets : ISecretStore
{
    private readonly Dictionary<string,string> values = new();
    public Task<string?> GetAsync(string key) => Task.FromResult(values.GetValueOrDefault(key));
    public Task SetAsync(string key, string value) { values[key] = value; return Task.CompletedTask; }
    public void Remove(string key) => values.Remove(key);
}

sealed class DelayedHandler(Func<HttpRequestMessage, Task<HttpResponseMessage>> respond) : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => respond(request);
}

sealed class StubHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => Task.FromResult(respond(request));
}

sealed class AsyncStubHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> respond) : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
        respond(request, cancellationToken);
}
