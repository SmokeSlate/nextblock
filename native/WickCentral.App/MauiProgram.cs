using WickCentral.Core;
#if !ANDROID
using Plugin.LocalNotification;
#endif

namespace WickCentral.App;

public static class MauiProgram
{
    public static MauiApp CreateMauiApp()
    {
        var builder = MauiApp.CreateBuilder();
        builder.UseMauiApp<App>();
#if IOS || MACCATALYST
        builder.ConfigureMauiHandlers(ApplePlatformUi.Configure);
#endif
#if !ANDROID
        builder.UseLocalNotification();
#endif
        builder.Services.AddSingleton(new HttpClient { Timeout = TimeSpan.FromSeconds(20) });
        builder.Services.AddSingleton(provider => new WickCentralApi(provider.GetRequiredService<HttpClient>())
        {
            CacheDirectory = FileSystem.CacheDirectory
        });
        builder.Services.AddSingleton<NativeOAuth>();
        builder.Services.AddSingleton<NativeNotifications>();
        builder.Services.AddSingleton<NativeUpdater>();
#if MACCATALYST && WICKCENTRAL_UNSIGNED_MAC
        builder.Services.AddSingleton<ISecretStore, MacLocalSecretStore>();
#else
        builder.Services.AddSingleton<ISecretStore, MauiSecretStore>();
#endif
        builder.Services.AddSingleton(provider => new CredentialStore(provider.GetRequiredService<ISecretStore>()));
        return builder.Build();
    }
}
