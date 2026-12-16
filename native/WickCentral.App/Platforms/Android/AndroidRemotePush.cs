#if WICKCENTRAL_FCM
using Android.App;
using Android.Content;
using Firebase.Messaging;
using Android.Gms.Tasks;
using Microsoft.Maui.ApplicationModel;

namespace WickCentral.App;

[Service(Exported = false)]
[IntentFilter(new[] { "com.google.firebase.MESSAGING_EVENT" })]
public sealed class AndroidRemotePush : FirebaseMessagingService
{
    public static void RequestToken()
    {
        var manager = (NotificationManager?)Platform.AppContext.GetSystemService(Context.NotificationService);
        if (OperatingSystem.IsAndroidVersionAtLeast(26))
            manager?.CreateNotificationChannel(new NotificationChannel("school_alerts", "School alerts", NotificationImportance.Default));
        FirebaseMessaging.Instance.GetToken().AddOnCompleteListener(new TokenListener());
    }
    private sealed class TokenListener : Java.Lang.Object, IOnCompleteListener
    {
        public void OnComplete(Android.Gms.Tasks.Task task)
        {
            if (task.IsSuccessful && task.Result is not null)
                _ = NativePushRegistration.SetToken("fcm", task.Result.ToString()!);
        }
    }
    public override void OnNewToken(string token) => _ = NativePushRegistration.SetToken("fcm", token);
    public override void OnMessageReceived(RemoteMessage message)
    {
        if (!Preferences.Default.Get("wickcentral.deviceAlerts", false)) return;
        if (!message.Data.TryGetValue("eventId", out var tag)) return;
        var manager = (NotificationManager?)GetSystemService(NotificationService);
        if (manager?.AreNotificationsEnabled() != true) return;
        var open = new Intent(this, typeof(MainActivity));
        open.PutExtra("eventId", tag);
        open.AddFlags(ActivityFlags.ClearTop | ActivityFlags.SingleTop);
        var content = PendingIntent.GetActivity(this, 33, open, PendingIntentFlags.UpdateCurrent | PendingIntentFlags.Immutable);
        var builder = OperatingSystem.IsAndroidVersionAtLeast(26) ? new Notification.Builder(this, "school_alerts") : new Notification.Builder(this);
        manager.Notify(tag, 0, builder.SetContentTitle("Next Block").SetContentText("A school alert is available. Open Next Block to view it.")
            .SetSmallIcon(Android.Resource.Drawable.IcDialogInfo).SetContentIntent(content).SetAutoCancel(true).Build());
    }
}
#endif
