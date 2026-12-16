using WickCentral.Core;

namespace WickCentral.App;

internal static class NativePushRegistration
{
    private const string InstallationKey = "wickcentral.push.installation";
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static WickCentralApi? api;
    private static string? provider, token;
    private const string PendingDisable = "nextblock.push.pendingDisable";
    private static bool enabled;
    private static int requesting;

    public static Task RetryDisable(WickCentralApi client) =>
        Preferences.Default.Get(PendingDisable, false)
            ? Sync(client, false, client.SessionEnded)
            : Task.CompletedTask;

    private static CancellationToken owner;
    private static string Installation()
    {
        var id = Preferences.Default.Get(InstallationKey, "");
        if (Guid.TryParse(id, out _)) return id;
        id = Guid.NewGuid().ToString();
        Preferences.Default.Set(InstallationKey, id);
        return id;
    }
    public static async Task SetToken(string name, string value)
    {
        await Gate.WaitAsync();
        try { provider = name; token = value; await Register(); }
        finally { Gate.Release(); }
    }
    public static async Task Sync(WickCentralApi client, bool allow, CancellationToken session)
    {
        await Gate.WaitAsync();
        try
        {
            if (session.IsCancellationRequested) return;
            owner = session; api = client; enabled = allow;
            if (allow)
            {
                Preferences.Default.Remove(PendingDisable);
                await Register();
            }
            else if (client.RefreshToken is not null && Preferences.Default.ContainsKey(InstallationKey))
            {
                Preferences.Default.Set(PendingDisable, true);
                try
                {
                    await client.UnregisterNativePush(Installation(), session);
                    Preferences.Default.Remove(PendingDisable);
                }
                catch (HttpRequestException) { }
                catch (OperationCanceledException) { }
                catch (WickCentralApiException) { }
            }
        }
        finally { Gate.Release(); }
        if (!allow || client.RefreshToken is null || session.IsCancellationRequested) return;
        if (Interlocked.Exchange(ref requesting, 1) != 0) return;
        try
        {
#if WICKCENTRAL_FCM && ANDROID
            AndroidRemotePush.RequestToken();
#elif WICKCENTRAL_WNS && WINDOWS
            await WindowsRemotePush.RequestChannel();
#endif
        }
        catch (Exception ex)
        {
            // Local reminders still work when the push provider is unavailable.
            System.Diagnostics.Debug.WriteLine($"School alerts unavailable ({ex.GetType().Name}).");
        }
        finally { Interlocked.Exchange(ref requesting, 0); }
    }
    private static async Task Register()
    {
        if (!enabled || owner.IsCancellationRequested || api?.RefreshToken is null || provider is null || token is null) return;
        try { await api.RegisterNativePush(Installation(), provider, token, owner); }
        catch (HttpRequestException) { }
        catch (OperationCanceledException) { }
        catch (WickCentralApiException) { }
    }
}
