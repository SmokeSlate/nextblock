using System.Net.Http.Json;
using System.Text.Json.Serialization;
using WickCentral.Core;

namespace WickCentral.App;

public sealed class NativeOAuth(HttpClient http)
{
    public sealed record Providers(
        [property: JsonPropertyName("google")] bool Google,
        [property: JsonPropertyName("canvas")] bool Canvas);

    private sealed record PublicConfig(
        [property: JsonPropertyName("appsScriptReady")] bool AppsScriptReady,
        [property: JsonPropertyName("providers")] Providers? SignInProviders);

    private sealed record StartResponse(
        [property: JsonPropertyName("id")] string Id,
        [property: JsonPropertyName("poll_token")] string PollToken,
        [property: JsonPropertyName("browser_url")] string BrowserUrl,
        [property: JsonPropertyName("display_code")] string DisplayCode);

    private sealed record PollResponse(
        [property: JsonPropertyName("status")] string Status,
        [property: JsonPropertyName("code")] string? Code,
        [property: JsonPropertyName("state")] string? State);

    public async Task<IReadOnlyList<(string Provider, string Label)>> SignInChoices(CancellationToken cancellationToken = default)
    {
        var config = await http.GetFromJsonAsync<PublicConfig>(new Uri(WickCentralApi.ProductionOrigin, "api/public/config"), cancellationToken);
        var choices = new List<(string, string)>();
        if (config?.SignInProviders?.Google == true) choices.Add(("google", "Continue with Google"));
        if (config?.SignInProviders?.Canvas == true) choices.Add(("canvas", "Continue with Canvas"));
        if (config?.AppsScriptReady == true)
            choices.Add(("", "Continue through Apps Script"));
        else if (choices.Count == 0)
            choices.Add(("", "Continue with your school account"));
        return choices;
    }

    public async Task<OAuthTokens> SignIn(string provider, Action<string>? updateStatus = null, CancellationToken cancellationToken = default)
    {
        var authorization = OAuthFlow.Begin(OAuthFlow.MobileRedirect);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromMinutes(10));

        using var startRequest = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["code_challenge"] = authorization.Challenge,
            ["state"] = authorization.State,
            ["provider"] = provider
        });
        using var startResponse = await http.PostAsync(new Uri(WickCentralApi.ProductionOrigin, "oauth/native/start"), startRequest, timeout.Token);
        startResponse.EnsureSuccessStatusCode();
        var start = await startResponse.Content.ReadFromJsonAsync<StartResponse>(cancellationToken: timeout.Token)
            ?? throw new InvalidOperationException("Next Block could not start sign-in.");
        if (!Uri.TryCreate(start.BrowserUrl, UriKind.Absolute, out var browserUrl) ||
            browserUrl.Scheme != Uri.UriSchemeHttps ||
            browserUrl.Host != WickCentralApi.ProductionOrigin.Host ||
            !string.IsNullOrEmpty(browserUrl.UserInfo) ||
            !browserUrl.IsDefaultPort ||
            browserUrl.AbsolutePath != "/oauth/native/connect")
            throw new InvalidOperationException("Next Block returned an invalid sign-in page.");

        updateStatus?.Invoke($"Check code {start.DisplayCode} in your browser, then allow access.");
        if (!await Browser.Default.OpenAsync(browserUrl, BrowserLaunchMode.External))
            throw new InvalidOperationException("Your browser could not open. Try signing in again.");
        while (true)
        {
            await Task.Delay(TimeSpan.FromSeconds(1), timeout.Token);
            using var pollRequest = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["id"] = start.Id,
                ["poll_token"] = start.PollToken
            });
            using var pollResponse = await http.PostAsync(new Uri(WickCentralApi.ProductionOrigin, "oauth/native/poll"), pollRequest, timeout.Token);
            pollResponse.EnsureSuccessStatusCode();
            var result = await pollResponse.Content.ReadFromJsonAsync<PollResponse>(cancellationToken: timeout.Token)
                ?? throw new InvalidOperationException("Next Block returned an invalid sign-in response.");
            if (result.Status == "pending") continue;
            if (result.Status == "denied") throw new InvalidOperationException("Sign-in was cancelled in the browser.");
            if (result.Status == "approved" && !string.IsNullOrWhiteSpace(result.Code) && result.State is not null)
                return await OAuthFlow.Exchange(http, authorization, result.Code, result.State, timeout.Token);
            throw new InvalidOperationException("Next Block returned an invalid sign-in response.");
        }
    }
}
