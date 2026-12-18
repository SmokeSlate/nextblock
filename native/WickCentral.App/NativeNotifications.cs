using System.Security.Cryptography;
using System.Text;
#if !ANDROID
using Plugin.LocalNotification;
#endif
#if NET10_0_OR_GREATER && !ANDROID
using Plugin.LocalNotification.Core.Models;
#endif
using WickCentral.Core;

namespace WickCentral.App;

public sealed record SchoolNotification(string Key, string Kind, string Title, string Body, DateTimeOffset When, DateTimeOffset? AlertAt);

public sealed class NativeNotifications(WickCentralApi api)
{
    private const string EnabledKey = "wickcentral.deviceAlerts";
    private readonly SemaphoreSlim gate = new(1, 1);

    public bool DeviceAlertsEnabled => Preferences.Default.Get(EnabledKey, false);

    public async Task<bool> EnableDeviceAlerts()
    {
#if ANDROID
        if (!await AndroidAlerts.RequestPermission()) return false;
#else
        if (!await LocalNotificationCenter.Current.AreNotificationsEnabled() &&
            !await LocalNotificationCenter.Current.RequestNotificationPermission()) return false;
#endif
        Preferences.Default.Set(EnabledKey, true);
        await Sync();
        return true;
    }

    public async Task DisableDeviceAlerts()
    {
        var session = api.SessionEnded;
        Preferences.Default.Set(EnabledKey, false);
        await gate.WaitAsync();
        try { await CancelPending(); await NativePushRegistration.Sync(api, false, session); }
        finally { gate.Release(); }
    }

    public async Task<List<SchoolNotification>> Inbox()
    {
        var now = DateTimeOffset.Now;
        var today = SchoolClock.Today();
        var assignments = api.Assignments();
        var announcements = api.Announcements(today);
        var lunch = api.Lunch(today);
        var settings = api.Notifications();
        await Task.WhenAll(assignments, announcements, lunch, settings);
        var preferences = await settings;
        var items = new List<SchoolNotification>();
        if (preferences.Assignments)
        {
            foreach (var assignment in await assignments)
            {
                if (!DateTimeOffset.TryParse(assignment.DueAt, out var due) || due <= now || due > now.AddDays(7)) continue;
                var alert = due.AddDays(-1);
                items.Add(new SchoolNotification($"assignment:{assignment.CourseId}:{assignment.Id}:{assignment.DueAt}", "Assignment",
                    assignment.Title, $"{assignment.CourseName} \u00B7 Due {due.ToLocalTime():ddd, MMM d 'at' h:mm tt}", due,
                    alert > now ? alert : null));
            }
        }
        if (preferences.Announcements)
        {
            foreach (var notice in await announcements)
                items.Add(new SchoolNotification($"announcement:{notice.Title}:{notice.Body}", "School notice", notice.Title,
                    notice.Body, now, null));
        }
        if (preferences.Lunch)
        {
            foreach (var menu in await lunch)
            {
                if (!SchoolClock.TryParseDate(menu.Date, out var day)) continue;
                var localTen = day.ToDateTime(new TimeOnly(10, 0));
                var zone = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
                var alert = new DateTimeOffset(localTen, zone.GetUtcOffset(localTen));
                if (alert <= now || alert > now.AddDays(7)) continue;
                items.Add(new SchoolNotification($"lunch:{menu.Date}:{menu.School}", "Lunch", $"Lunch at {menu.School}",
                    menu.Summary, alert, alert));
            }
        }
        return items.OrderBy(item => item.When).ToList();
    }

    public async Task RefreshAfterVisibilityChange()
    {
        var session = api.SessionEnded;
        var version = api.VisibilityVersion;
        // Cancel first so a failed refresh cannot leave a hidden course queued.
        await gate.WaitAsync(session);
        try
        {
            if (version != api.VisibilityVersion) return;
            await CancelPending();
        }
        finally { gate.Release(); }
        try { await Sync(); }
        catch (OperationCanceledException) when (session.IsCancellationRequested || version != api.VisibilityVersion)
        {
            // Sign-out or a newer visibility change has taken over the alert queue.
        }
    }

    public async Task Sync()
    {
        if (DeviceAlertsEnabled) await SyncedInbox();
        else await NativePushRegistration.RetryDisable(api);
    }

    public async Task<List<SchoolNotification>> SyncedInbox()
    {
        var session = api.SessionEnded;
        var version = api.VisibilityVersion;
        var items = await Inbox();
        await gate.WaitAsync(session);
        try
        {
            if (version != api.VisibilityVersion) throw new OperationCanceledException();
            if (DeviceAlertsEnabled) await Schedule(items, session, version);
            return items;
        }
        finally { gate.Release(); }
    }

    private async Task Schedule(List<SchoolNotification> items, CancellationToken session, int version)
    {
        await CancelPending();
#if ANDROID
        if (!AndroidAlerts.AreEnabled()) { await NativePushRegistration.Sync(api, false, session); return; }
#else
        if (!await LocalNotificationCenter.Current.AreNotificationsEnabled()) { await NativePushRegistration.Sync(api, false, session); return; }
#endif
        // WNS channel creation can retry for minutes. Keep local reminders independent.
        if (DeviceAlertsEnabled && !session.IsCancellationRequested)
            _ = NativePushRegistration.Sync(api, true, session);
        foreach (var item in items.Where(item => item.AlertAt is not null).OrderBy(item => item.AlertAt).Take(50))
        {
            if (session.IsCancellationRequested || version != api.VisibilityVersion || !DeviceAlertsEnabled) return;
            var hash = SHA256.HashData(Encoding.UTF8.GetBytes(item.Key));
            var id = BitConverter.ToInt32(hash, 0) & int.MaxValue;
#if ANDROID
            AndroidAlerts.Schedule(id, item.Title, item.Body, item.AlertAt!.Value);
#else
            var request = new NotificationRequest
            {
                NotificationId = id,
                Title = item.Title,
                Description = item.Body,
                ReturningData = item.Kind,
#if NET10_0_OR_GREATER
                Schedule = new NotificationRequestSchedule { NotifyTime = item.AlertAt }
#else
                Schedule = new NotificationRequestSchedule { NotifyTime = item.AlertAt?.LocalDateTime }
#endif
            };
            await LocalNotificationCenter.Current.Show(request);
#endif
        }
    }

    private static async Task CancelPending()
    {
#if ANDROID
        AndroidAlerts.CancelPending();
        await Task.CompletedTask;
#else
        var pending = await LocalNotificationCenter.Current.GetPendingNotificationList();
        foreach (var item in pending) LocalNotificationCenter.Current.Cancel(item.NotificationId);
#endif
    }
}
