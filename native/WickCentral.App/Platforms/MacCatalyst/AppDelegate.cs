using Foundation;

namespace WickCentral.App;

[Register("AppDelegate")]
public class AppDelegate : MauiUIApplicationDelegate
{
    protected override MauiApp CreateMauiApp() => MauiProgram.CreateMauiApp();
#if WICKCENTRAL_APNS
    [Export("application:didRegisterForRemoteNotificationsWithDeviceToken:")]
    public void RegisteredForRemoteNotifications(UIKit.UIApplication application, NSData deviceToken)
    {
#if WICKCENTRAL_APNS_SANDBOX
        const string provider = "apns-sandbox";
#else
        const string provider = "apns";
#endif
        _ = NativePushRegistration.SetToken(provider, Convert.ToHexString(deviceToken.ToArray()).ToLowerInvariant());
    }
#endif
}
