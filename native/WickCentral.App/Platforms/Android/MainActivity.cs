using Android.App;
using Android.Content.PM;
using Android.OS;

namespace WickCentral.App;

[Activity(Theme = "@style/Maui.SplashTheme", MainLauncher = true, ConfigurationChanges = ConfigChanges.ScreenSize | ConfigChanges.Orientation | ConfigChanges.UiMode | ConfigChanges.ScreenLayout | ConfigChanges.SmallestScreenSize | ConfigChanges.Density)]
public class MainActivity : MauiAppCompatActivity
{
#if WICKCENTRAL_FCM
    protected override void OnCreate(Bundle? savedInstanceState)
    {
        base.OnCreate(savedInstanceState);
        if (savedInstanceState is null) HandleAlert(Intent);
    }

    protected override void OnNewIntent(Android.Content.Intent? intent)
    {
        base.OnNewIntent(intent);
        HandleAlert(intent);
    }

    private static void HandleAlert(Android.Content.Intent? intent)
    {
        if (intent?.GetStringExtra("eventId") is not { Length: 16 }) return;
        intent.RemoveExtra("eventId");
        App.OpenSchoolAlerts();
    }
#endif
}
