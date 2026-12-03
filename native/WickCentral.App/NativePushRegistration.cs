using WickCentral.Core;

namespace WickCentral.App;

internal static class NativePushRegistration
{
    private const string InstallationKey = "wickcentral.push.installation";
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static WickCentralApi? api;
    private static string? provider, token;
    private static bool enabled;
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
    public static async Task Sync(WickCentralApi client, bool allow)
    {
        await Gate.WaitAsync();
        try
        {
            api = client; enabled = allow;
            if (allow) await Register();
            else if (client.RefreshToken is not null && Preferences.Default.ContainsKey(InstallationKey))
            {
                try { await client.UnregisterNativePush(Installation()); }
                catch (HttpRequestException) { }
                catch (TaskCanceledException) { }
                catch (WickCentralApiException) { }
            }
        }
        finally { Gate.Release(); }
        if (!allow || client.RefreshToken is null) return;
#if WICKCENTRAL_APNS && (IOS || MACCATALYST)
        await MainThread.InvokeOnMainThreadAsync(() => UIKit.UIApplication.SharedApplication.RegisterForRemoteNotifications());
#elif WICKCENTRAL_FCM && ANDROID
        AndroidRemotePush.RequestToken();
#elif WICKCENTRAL_WNS && WINDOWS
        await WindowsRemotePush.RequestChannel();
#endif
    }
    private static async Task Register()
    {
        if (!enabled || api?.RefreshToken is null || provider is null || token is null) return;
        try { await api.RegisterNativePush(Installation(), provider, token); }
        catch (HttpRequestException) { }
        catch (TaskCanceledException) { }
        catch (WickCentralApiException) { }
    }
}
