#if WICKCENTRAL_WNS
using Microsoft.Windows.PushNotifications;
using System.Reflection;
using Microsoft.Windows.AppLifecycle;
using Microsoft.Windows.AppNotifications;

namespace WickCentral.App;

internal static class WindowsRemotePush
{
    private static bool registered;

    public static void Initialize()
    {
        if (!PushNotificationManager.IsSupported()) return;
        try
        {
            // The SDK requires this subscription before Register. School alerts use
            // WNS toasts, so a raw foreground message must not open a second alert.
            PushNotificationManager.Default.PushReceived += (_, _) =>
                System.Diagnostics.Debug.WriteLine("Ignoring a raw push. School alerts use WNS toasts.");
            PushNotificationManager.Default.Register();
            AppNotificationManager.Default.NotificationInvoked += (_, args) => Activate(args);
            AppNotificationManager.Default.Register();
            registered = true;
            var launch = AppInstance.GetCurrent().GetActivatedEventArgs();
            if (launch.Data is AppNotificationActivatedEventArgs args) Activate(args);
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"School alerts unavailable ({ex.GetType().Name}).");
        }
    }

    private static void Activate(AppNotificationActivatedEventArgs args)
    {
        if (args.Argument == "school-alerts") App.OpenSchoolAlerts();
    }

    public static async Task RequestChannel()
    {
        var raw = typeof(WindowsRemotePush).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
            .FirstOrDefault(value => value.Key == "NextBlock.WnsObjectId")?.Value;
        if (!registered || !Guid.TryParse(raw, out var objectId)) return;
        var result = await PushNotificationManager.Default.CreateChannelAsync(objectId);
        if (result.Status == PushNotificationChannelStatus.CompletedSuccess)
            await NativePushRegistration.SetToken("wns", result.Channel.Uri.ToString());
    }
}
#endif
