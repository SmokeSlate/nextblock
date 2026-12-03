#if WICKCENTRAL_WNS
using Microsoft.Windows.PushNotifications;

namespace WickCentral.App;

internal static class WindowsRemotePush
{
    public static async Task RequestChannel()
    {
        var raw = Preferences.Default.Get("wickcentral.wns.objectId", "");
        if (!Guid.TryParse(raw, out var objectId) || !PushNotificationManager.IsSupported()) return;
        var result = await PushNotificationManager.Default.CreateChannelAsync(objectId);
        if (result.Status == PushNotificationChannelStatus.CompletedSuccess)
            await NativePushRegistration.SetToken("wns", result.Channel.Uri.ToString());
    }
}
#endif
