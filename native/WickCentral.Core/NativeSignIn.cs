namespace WickCentral.Core;

// Both Connect controls share this attempt, including the credential write.
public sealed class NativeSignIn(WickCentralApi api, CredentialStore secrets)
{
    private CancellationTokenSource? pending;
    public bool Busy => pending is not null;
    public void Cancel() => pending?.Cancel();

    public Task<bool> WithToken(string token) => Connect(token, null);
    public Task<bool> WithSchool(Func<CancellationToken, Task<OAuthTokens>> authorize) =>
        Connect(null, authorize);

    private async Task<bool> Connect(string? token, Func<CancellationToken, Task<OAuthTokens>>? authorize)
    {
        var owner = api.SessionEnded;
        using var attempt = CancellationTokenSource.CreateLinkedTokenSource(owner);
        if (Interlocked.CompareExchange(ref pending, attempt, null) is not null) return false;
        var installed = false;
        var saving = false;
        try
        {
            if (api.Token is not null || api.RefreshToken is not null) return false;
            var school = authorize is null ? null : await authorize(attempt.Token);
            attempt.Token.ThrowIfCancellationRequested();
            if (owner.IsCancellationRequested || api.Token is not null || api.RefreshToken is not null) return false;
            if (school is not null) api.SetOAuthTokens(school);
            else api.Token = token;
            installed = true;
            await api.Profile(attempt.Token);
            owner.ThrowIfCancellationRequested();
            attempt.Token.ThrowIfCancellationRequested();
            saving = true;
            if (school is null) await secrets.SetAsync("wickcentral.apiToken", token!);
            else if (api.OnTokensChanged is not null) await api.OnTokensChanged(school);
            owner.ThrowIfCancellationRequested();
            attempt.Token.ThrowIfCancellationRequested();
            return true;
        }
        catch
        {
            var cancelled = attempt.IsCancellationRequested || owner.IsCancellationRequested;
            if (installed && owner == api.SessionEnded)
            {
                api.ClearTokens();
                if (saving)
                {
                    if (authorize is null) secrets.Remove("wickcentral.apiToken");
                    else
                    {
                        secrets.Remove("wickcentral.oauthAccess");
                        secrets.Remove("wickcentral.oauthRefresh");
                        secrets.Remove("wickcentral.oauthExpiresAt");
                    }
                }
            }
            if (cancelled) return false;
            throw;
        }
        finally { Interlocked.CompareExchange(ref pending, null, attempt); }
    }
}
