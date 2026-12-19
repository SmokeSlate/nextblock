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
        builder.UseMauiApp<App>().ConfigureFonts(fonts =>
        {
            fonts.AddFont("NextBlockDisplay-Regular.ttf", "NextBlockDisplay");
            fonts.AddFont("Inter-Variable.ttf", "Inter");
        });
#if !ANDROID
        builder.UseLocalNotification();
#endif
        builder.Services.AddSingleton(new HttpClient { Timeout = TimeSpan.FromSeconds(20) });
        builder.Services.AddSingleton(provider => new WickCentralApi(provider.GetRequiredService<HttpClient>())
        {
            CacheDirectory = FileSystem.CacheDirectory,
            TaskDirectory = Path.Combine(FileSystem.AppDataDirectory, "personal-tasks")
        });
        builder.Services.AddSingleton<NativeOAuth>();
        builder.Services.AddSingleton<NativeNotifications>();
        builder.Services.AddSingleton<NativeUpdater>();
        builder.Services.AddSingleton<ISecretStore, MauiSecretStore>();
        builder.Services.AddSingleton(provider => new CredentialStore(provider.GetRequiredService<ISecretStore>()));
        return builder.Build();
    }
}
