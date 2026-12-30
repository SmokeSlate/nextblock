using System.Net;
using System.Text.Json;
using WickCentral.Core;

// Opt in while these expectations still fail. Exercise the shipping client without MAUI or a network.
internal static class ParityChecks
{
    public static async Task<int> Run()
    {
        var failures = 0;
        void Check(bool passed, string name)
        {
            Console.WriteLine($"{(passed ? "PASS" : "FAIL")} {name}");
            if (!passed) failures++;
        }

        var folder = Directory.CreateTempSubdirectory("nb-parity-");
        try
        {
            var reads = 0;
            const int noticeCount = 501;
            var requests = new List<(int Offset, int Limit)>();
            using var http = new HttpClient(new StubHandler(request =>
            {
                var path = request.RequestUri!.AbsolutePath;
                if (request.Method == HttpMethod.Patch && path == "/api/v1/tasks/a")
                    return new HttpResponseMessage(HttpStatusCode.NotFound) { Content = new StringContent("{}") };
                if (request.Method != HttpMethod.Get) throw new InvalidOperationException(path);
                if (path == "/api/v1/tasks")
                    return ++reads == 1
                        ? Page([new { id = "a", title = "Deleted elsewhere" }], 1)
                        : Page([new { id = "b", title = "Added elsewhere" }], 1);
                if (path == "/api/v1/announcements")
                {
                    var page = System.Web.HttpUtility.ParseQueryString(request.RequestUri.Query);
                    var offset = int.Parse(page["offset"] ?? "0");
                    var limit = int.Parse(page["limit"] ?? "100");
                    if (limit is < 1 or > 500 || offset < 0 || requests.Count >= noticeCount)
                        throw new InvalidOperationException("Invalid announcement pagination");
                    requests.Add((offset, limit));
                    return Page(Enumerable.Range(1, noticeCount).Skip(offset).Take(limit)
                        .Select(i => new { title = $"Notice {i}", body = "Test" }), noticeCount);
                }
                throw new InvalidOperationException(path);
            }));
            var api = new WickCentralApi(http) { Token = "fixture", TaskDirectory = folder.FullName };
            await api.Tasks();
            await api.SetTaskDone("a", true);
            var refreshed = await api.Tasks();
            Check(api.PendingTaskChanges == 1 && api.TaskSyncError != null && refreshed.Any(t => t.Id == "a" && t.Done),
                "A rejected edit remains available for review");
            Check(refreshed.Any(t => t.Id == "b"), "Refresh still discovers unrelated remote tasks after a 404");
            var notices = await api.Announcements(new DateOnly(2026, 9, 14));
            Check(requests.Count >= 2 && requests[0].Offset == 0 && requests[1].Offset == requests[0].Limit &&
                notices.Count == noticeCount && notices.Select(n => n.Title).Distinct().Count() == noticeCount,
                $"All {noticeCount} notices survive pagination with the correct second offset (received {notices.Count})");
        }
        finally { folder.Delete(true); }
        return failures == 0 ? 0 : 1;
    }

    private static HttpResponseMessage Page(IEnumerable<object> data, int count) =>
        new(HttpStatusCode.OK) { Content = new StringContent(JsonSerializer.Serialize(new { data, meta = new { count } })) };
}
