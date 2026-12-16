using WickCentral.Core;

namespace WickCentral.App;

public sealed class App : Application
{
    private readonly WickCentralApi api;
    private readonly NativeOAuth oauth;
    private readonly NativeSignIn signIn;
    private readonly NativeNotifications notifications;
    private readonly NativeUpdater updater;
    private readonly CredentialStore secrets;
    private readonly SemaphoreSlim credentialWrites = new(1, 1);
    private Window? window;
    private bool connected;
    private bool sessionResolved;

#if WICKCENTRAL_FCM || WICKCENTRAL_WNS
    private static bool pendingAlerts;

    internal static void OpenSchoolAlerts()
    {
        MainThread.BeginInvokeOnMainThread(() =>
        {
            pendingAlerts = true;
            (Current as App)?.ShowPendingAlerts();
        });
    }

    private async void ShowPendingAlerts()
    {
        if (!pendingAlerts || !connected || window?.Page is not HomeShell home || home.Handler is null) return;
        pendingAlerts = false;
        if (home.Navigation.ModalStack.LastOrDefault() is AlertsPage) return;
        try { await home.Navigation.PushModalAsync(new AlertsPage(api, notifications, modal: true)); }
        catch (InvalidOperationException) { pendingAlerts = connected; }
    }
#endif

    public App(WickCentralApi api, NativeOAuth oauth, NativeNotifications notifications, NativeUpdater updater, CredentialStore secrets)
    {
        this.api = api;
        this.oauth = oauth;
        signIn = new NativeSignIn(api, secrets);
        this.notifications = notifications;
        this.updater = updater;
        this.secrets = secrets;
        api.OnTokensChanged = SaveOAuthTokens;
        Theme.Initialize(this);
        Theme.Changed += () => LiveActivityService.SyncFromCache(api, force: true);
        _ = RestoreSession();
    }

    protected override Window CreateWindow(IActivationState? activationState)
    {
        Page initial = connected
            ? new HomeShell(api, notifications, updater, secrets, SignOut)
            : sessionResolved
                ? new NavigationPage(new ConnectPage(signIn, oauth, ShowHome))
                : new SplashPage();
        window = new Window(initial);
#if WICKCENTRAL_FCM || WICKCENTRAL_WNS
        window.Activated += (_, _) => ShowPendingAlerts();
#endif
        window.Resumed += (_, _) =>
        {
            _ = RefreshNotifications();
            LiveActivityService.SyncFromCache(api, force: true);
        };
        _ = CheckForUpdateOnLaunch();
        return window;
    }

    private async Task RestoreSession()
    {
        try
        {
            var refresh = await secrets.GetAsync("wickcentral.oauthRefresh");
            if (!string.IsNullOrWhiteSpace(refresh))
            {
                var access = await secrets.GetAsync("wickcentral.oauthAccess") ?? "";
                var expiry = await secrets.GetAsync("wickcentral.oauthExpiresAt");
                var seconds = long.TryParse(expiry, out var unix) ? (int)Math.Clamp(unix - DateTimeOffset.UtcNow.ToUnixTimeSeconds(), 0, 900) : 0;
                api.SetOAuthTokens(new OAuthTokens(access, refresh, seconds, "Bearer"));
                api.HydrateDiskCache();
                connected = true;
                sessionResolved = true;
                MainThread.BeginInvokeOnMainThread(ShowHome);
                try { await api.Profile(); api.PrefetchAll(); return; }
                catch (HttpRequestException) { return; }
                catch (OperationCanceledException) { return; }
                catch (WickCentralApiException error) when (error.StatusCode != 401) { return; }
                catch
                {
                    ClearOAuthStorage();
                    api.ClearTokens();
                    MainThread.BeginInvokeOnMainThread(ShowConnect);
                    return;
                }
            }
            var token = await secrets.GetAsync("wickcentral.apiToken");
            if (string.IsNullOrWhiteSpace(token))
            {
                api.ClearTokens();
                sessionResolved = true;
                MainThread.BeginInvokeOnMainThread(ShowConnect);
                return;
            }
            api.Token = token;
            api.HydrateDiskCache();
            connected = true;
            sessionResolved = true;
            MainThread.BeginInvokeOnMainThread(ShowHome);
            try { await api.Profile(); api.PrefetchAll(); }
            catch (WickCentralApiException error) when (error.StatusCode == 401)
            {
                api.ClearTokens();
                secrets.Remove("wickcentral.apiToken");
                MainThread.BeginInvokeOnMainThread(ShowConnect);
            }
            catch (HttpRequestException) { }
            catch (OperationCanceledException) { }
        }
        catch
        {
            api.ClearTokens();
            sessionResolved = true;
            MainThread.BeginInvokeOnMainThread(ShowConnect);
        }
    }

    private void ShowConnect()
    {
        connected = false;
        sessionResolved = true;
        if (window is not null && window.Page is not NavigationPage)
            window.Page = new NavigationPage(new ConnectPage(signIn, oauth, ShowHome));
    }

    private async Task SaveOAuthTokens(OAuthTokens tokens)
    {
        await credentialWrites.WaitAsync();
        try
        {
            if (api.RefreshToken != tokens.RefreshToken) throw new OperationCanceledException();
            await secrets.SetAsync("wickcentral.oauthRefresh", tokens.RefreshToken);
            await secrets.SetAsync("wickcentral.oauthAccess", tokens.AccessToken);
            await secrets.SetAsync("wickcentral.oauthExpiresAt", DateTimeOffset.UtcNow.AddSeconds(tokens.ExpiresIn).ToUnixTimeSeconds().ToString());
            secrets.Remove("wickcentral.apiToken");
        }
        finally { credentialWrites.Release(); }
    }

    private void ClearOAuthStorage()
    {
        secrets.Remove("wickcentral.oauthAccess");
        secrets.Remove("wickcentral.oauthRefresh");
        secrets.Remove("wickcentral.oauthExpiresAt");
    }

    public void ShowHome()
    {
        connected = true;
        sessionResolved = true;
        if (api.RefreshToken is null) ClearOAuthStorage();
        if (window is not null && window.Page is not HomeShell)
        {
            var home = new HomeShell(api, notifications, updater, secrets, SignOut);
#if WICKCENTRAL_FCM || WICKCENTRAL_WNS
            home.Loaded += (_, _) => ShowPendingAlerts();
#endif
            window.Page = home;
        }
        _ = RefreshNotifications();
        LiveActivityService.SyncFromCache(api, force: true);
    }

    private async void SignOut()
    {
        if (!connected) return;
        connected = false;
#if WICKCENTRAL_FCM || WICKCENTRAL_WNS
        pendingAlerts = false;
#endif
        _ = notifications.DisableDeviceAlerts();
        LiveActivityService.ClearAllOnSignOut();
        var refresh = api.RefreshToken;
        api.ClearTokens();
        // A refresh may already be writing credentials when sign-out is tapped.
        await credentialWrites.WaitAsync();
        try
        {
            secrets.Remove("wickcentral.apiToken");
            ClearOAuthStorage();
        }
        finally { credentialWrites.Release(); }
        if (window is not null) window.Page = new NavigationPage(new ConnectPage(signIn, oauth, ShowHome));
        if (refresh is not null) _ = Revoke(refresh);
    }

    private async Task RefreshNotifications()
    {
        try { await notifications.Sync(); }
        catch { /* The inbox can be refreshed when the connection returns. */ }
    }

    private async Task CheckForUpdateOnLaunch()
    {
        try
        {
            await Task.Delay(2500);
            if (Preferences.Default.Get("wickcentral.lastUpdateCheck", 0L) > DateTimeOffset.UtcNow.AddHours(-12).ToUnixTimeSeconds()) return;
            var release = await updater.Check();
            Preferences.Default.Set("wickcentral.lastUpdateCheck", DateTimeOffset.UtcNow.ToUnixTimeSeconds());
            if (release is null || window?.Page is null) return;
            await MainThread.InvokeOnMainThreadAsync(async () =>
            {
                if (window?.Page is null) return;
#if NET10_0_OR_GREATER
                var install = await window.Page.DisplayAlertAsync("Next Block update", $"Version {release.Version} is ready.\n\n{release.Notes}", "View update", "Later");
#else
                var install = await window.Page.DisplayAlert("Next Block update", $"Version {release.Version} is ready.\n\n{release.Notes}", "View update", "Later");
#endif
                if (install) await window.Page.Navigation.PushModalAsync(new UpdatePage(updater, release));
            });
        }
        catch { /* Manual check in Settings shows any network or feed error. */ }
    }

    private async Task Revoke(string refresh)
    {
        try { await OAuthFlow.Revoke(new HttpClient(), refresh); }
        catch { /* The user can revoke the app from Next Block Settings if offline. */ }
    }
}
