using Android.App;
using Android.Content;
using Android.OS;
using Microsoft.Maui.ApplicationModel;
using Microsoft.Maui.Storage;

namespace WickCentral.App;

internal static class AndroidAlerts
{
    private const string Channel = "school_reminders";
    private const string PendingKey = "wickcentral.pendingAlertIds";

    public static async Task<bool> RequestPermission() =>
        Build.VERSION.SdkInt < BuildVersionCodes.Tiramisu ||
        await Permissions.RequestAsync<Permissions.PostNotifications>() == PermissionStatus.Granted;

    public static bool AreEnabled()
    {
        var manager = (NotificationManager?)Platform.AppContext.GetSystemService(Context.NotificationService);
        return manager?.AreNotificationsEnabled() == true;
    }

    public static void Schedule(int id, string title, string body, DateTimeOffset when)
    {
        var context = Platform.AppContext;
        var manager = (NotificationManager?)context.GetSystemService(Context.NotificationService);
        if (OperatingSystem.IsAndroidVersionAtLeast(26))
            manager?.CreateNotificationChannel(new NotificationChannel(Channel, "School reminders", NotificationImportance.Default));
        var intent = new Intent(context, typeof(SchoolAlertReceiver));
        intent.PutExtra("id", id);
        intent.PutExtra("title", title);
        intent.PutExtra("body", body);
        var pending = PendingIntent.GetBroadcast(context, id, intent, PendingIntentFlags.UpdateCurrent | PendingIntentFlags.Immutable);
        var alarm = (AlarmManager?)context.GetSystemService(Context.AlarmService);
        if (pending is null) return;
        alarm?.SetAndAllowWhileIdle(AlarmType.RtcWakeup, when.ToUnixTimeMilliseconds(), pending);
        var ids = Preferences.Default.Get(PendingKey, "");
        Preferences.Default.Set(PendingKey, ids + id + ",");
    }

    public static void CancelPending()
    {
        var context = Platform.AppContext;
        var alarm = (AlarmManager?)context.GetSystemService(Context.AlarmService);
        foreach (var value in Preferences.Default.Get(PendingKey, "").Split(',', StringSplitOptions.RemoveEmptyEntries))
        {
            if (!int.TryParse(value, out var id)) continue;
            var intent = new Intent(context, typeof(SchoolAlertReceiver));
            var pending = PendingIntent.GetBroadcast(context, id, intent, PendingIntentFlags.NoCreate | PendingIntentFlags.Immutable);
            if (pending is null) continue;
            alarm?.Cancel(pending);
            pending.Cancel();
        }
        Preferences.Default.Remove(PendingKey);
    }
}

[BroadcastReceiver(Enabled = true, Exported = false)]
public sealed class SchoolAlertReceiver : BroadcastReceiver
{
    public override void OnReceive(Context? context, Intent? intent)
    {
        if (context is null || intent is null) return;
        var id = intent.GetIntExtra("id", 0);
        var manager = (NotificationManager?)context.GetSystemService(Context.NotificationService);
        if (manager is null || !manager.AreNotificationsEnabled()) return;
        var open = new Intent(context, typeof(MainActivity));
        open.SetFlags(ActivityFlags.ClearTop | ActivityFlags.SingleTop);
        var content = PendingIntent.GetActivity(context, id, open, PendingIntentFlags.UpdateCurrent | PendingIntentFlags.Immutable);
        var builder = OperatingSystem.IsAndroidVersionAtLeast(26)
            ? new Notification.Builder(context, "school_reminders")
            : new Notification.Builder(context);
        var notification = builder
            .SetContentTitle(intent.GetStringExtra("title"))
            .SetContentText(intent.GetStringExtra("body"))
            .SetSmallIcon(Android.Resource.Drawable.IcDialogInfo)
            .SetContentIntent(content)
            .SetAutoCancel(true)
            .Build();
        manager.Notify(id, notification);
    }
}
