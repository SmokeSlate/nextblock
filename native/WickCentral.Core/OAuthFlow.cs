using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace WickCentral.Core;

public sealed record OAuthTokens(
    [property: JsonPropertyName("access_token")] string AccessToken,
    [property: JsonPropertyName("refresh_token")] string RefreshToken,
    [property: JsonPropertyName("expires_in")] int ExpiresIn,
    [property: JsonPropertyName("token_type")] string TokenType);

public sealed record OAuthAuthorization(Uri Url, string RedirectUri, string State, string Verifier, string Challenge);

public static class OAuthFlow
{
    public const string ClientId = "wickcentral-native";
    public const string MobileRedirect = "gg.smke.wickcentral:/oauth2redirect";
    public static OAuthAuthorization Begin(string redirectUri)
    {
        var verifier = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var challenge = Convert.ToBase64String(SHA256.HashData(Encoding.ASCII.GetBytes(verifier))).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var state = Convert.ToBase64String(RandomNumberGenerator.GetBytes(24)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var query = new Dictionary<string, string> { ["client_id"] = ClientId, ["redirect_uri"] = redirectUri, ["response_type"] = "code", ["scope"] = "api", ["code_challenge"] = challenge, ["code_challenge_method"] = "S256", ["state"] = state };
        var url = new Uri(WickCentralApi.ProductionOrigin, "oauth/authorize?" + string.Join("&", query.Select(item => Uri.EscapeDataString(item.Key) + "=" + Uri.EscapeDataString(item.Value))));
        return new OAuthAuthorization(url, redirectUri, state, verifier, challenge);
    }

    public static async Task<OAuthTokens> Exchange(HttpClient http, OAuthAuthorization authorization, string code, string returnedState, CancellationToken ct = default)
    {
        if (!CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(authorization.State), Encoding.UTF8.GetBytes(returnedState)))
            throw new InvalidOperationException("OAuth state did not match.");
        return await TokenRequest(http, new Dictionary<string, string> { ["grant_type"] = "authorization_code", ["client_id"] = ClientId, ["redirect_uri"] = authorization.RedirectUri, ["code"] = code, ["code_verifier"] = authorization.Verifier }, ct);
    }

    public static Task<OAuthTokens> Refresh(HttpClient http, string refreshToken, CancellationToken ct = default) =>
        TokenRequest(http, new Dictionary<string, string> { ["grant_type"] = "refresh_token", ["client_id"] = ClientId, ["refresh_token"] = refreshToken }, ct);

    public static async Task Revoke(HttpClient http, string refreshToken, CancellationToken ct = default)
    {
        using var response = await http.PostAsync(new Uri(WickCentralApi.ProductionOrigin, "oauth/revoke"), new FormUrlEncodedContent(new Dictionary<string, string> { ["client_id"] = ClientId, ["token"] = refreshToken }), ct);
        response.EnsureSuccessStatusCode();
    }

    private static async Task<OAuthTokens> TokenRequest(HttpClient http, Dictionary<string, string> values, CancellationToken ct)
    {
        using var response = await http.PostAsync(new Uri(WickCentralApi.ProductionOrigin, "oauth/token"), new FormUrlEncodedContent(values), ct);
        if (!response.IsSuccessStatusCode)
        {
            var payload = await response.Content.ReadAsStringAsync(ct);
            if ((int)response.StatusCode is 400 or 401 && payload.Contains("invalid_grant", StringComparison.Ordinal))
                throw new WickCentralApiException(401, "Your Next Block connection expired. Sign in again.");
            throw new WickCentralApiException((int)response.StatusCode, "Next Block could not complete sign in.");
        }
        var tokens = await response.Content.ReadFromJsonAsync<OAuthTokens>(cancellationToken: ct);
        if (tokens is null || tokens.TokenType != "Bearer" || tokens.ExpiresIn < 1 || string.IsNullOrWhiteSpace(tokens.AccessToken) || string.IsNullOrWhiteSpace(tokens.RefreshToken))
            throw new JsonException("Next Block returned an invalid OAuth token response.");
        return tokens;
    }
}
